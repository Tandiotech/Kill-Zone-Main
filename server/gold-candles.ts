/* Gold OHLC candles and the live spot for the RYSE trend chart.
   Candles: Yahoo GC=F (futures), shifted to spot by the live basis so they line
   up with the XAU/USD spot price the cockpit shows. Kept apart from live-data.ts
   so the signal/score maths never changes because of this chart. */

import { getCachedLiveScore } from "./live-data.js";

export type Tf = "15m" | "1h" | "4h";

export interface Ohlc {
  /** unix seconds, candle open */
  time: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
const DAY = 24 * 3600;
const CANDLE_TTL_MS = 60_000;
const SPOT_TTL_MS = 10_000;
/** a hung upstream must not block the endpoint for minutes */
const FETCH_TIMEOUT_MS = 8_000;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Yahoo chart JSON → candles; rows with any missing price are dropped. */
export function parseYahooChart(json: unknown): Ohlc[] {
  const result = (json as { chart?: { result?: unknown[] } } | null)?.chart?.result?.[0] as
    | { timestamp?: number[]; indicators?: { quote?: { open?: unknown[]; high?: unknown[]; low?: unknown[]; close?: unknown[] }[] } }
    | undefined;
  const ts = result?.timestamp;
  const q = result?.indicators?.quote?.[0];
  if (!ts || !q) return [];
  const out: Ohlc[] = [];
  ts.forEach((time, i) => {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if (isNum(time) && isNum(o) && isNum(h) && isNum(l) && isNum(c)) out.push({ time, o, h, l, c });
  });
  return out;
}

/** Merge hourly candles into `hours`-hour candles aligned to UTC boundaries. */
export function aggregateHours(c1h: Ohlc[], hours: number): Ohlc[] {
  const span = hours * 3600;
  const out: Ohlc[] = [];
  for (const k of c1h) {
    const start = Math.floor(k.time / span) * span;
    const last = out[out.length - 1];
    if (last && last.time === start) {
      last.h = Math.max(last.h, k.h);
      last.l = Math.min(last.l, k.l);
      last.c = k.c;
    } else {
      out.push({ time: start, o: k.o, h: k.h, l: k.l, c: k.c });
    }
  }
  return out;
}

/** Yahoo appends the latest tick as a fake candle stamped at the current second; drop it. */
export function dropLiveTick(c: Ohlc[], intervalSec: number): Ohlc[] {
  const last = c[c.length - 1];
  return last && last.time % intervalSec !== 0 ? c.slice(0, -1) : c;
}

export function shiftCandles(c: Ohlc[], by: number): Ohlc[] {
  return c.map((k) => ({ time: k.time, o: k.o - by, h: k.h - by, l: k.l - by, c: k.c - by }));
}

async function fetchYahoo(interval: "15m" | "1h", days: number): Promise<Ohlc[]> {
  const now = Math.floor(Date.now() / 1000);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/GC=F?period1=${now - days * DAY}&period2=${now}&interval=${interval}`;
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Yahoo ${interval} ${res.status}`);
  const candles = dropLiveTick(parseYahooChart(await res.json()), interval === "15m" ? 900 : 3600);
  if (!candles.length) throw new Error(`Yahoo ${interval}: no candles`);
  return candles;
}

const liveBasis = (): number => getCachedLiveScore()?.basisData?.basis ?? 0;

type CandleSet = { tf: Tf; candles: Ohlc[]; basis: number; lastFetched: string };
const candleCache = new Map<Tf, { at: number; data: CandleSet }>();
const inflight = new Map<Tf, Promise<CandleSet>>();

async function loadCandles(tf: Tf): Promise<CandleSet> {
  const raw =
    tf === "15m" ? await fetchYahoo("15m", 5)
    : tf === "1h" ? await fetchYahoo("1h", 20)
    : aggregateHours(await fetchYahoo("1h", 30), 4);
  const basis = liveBasis();
  return { tf, candles: shiftCandles(raw, basis), basis, lastFetched: new Date().toISOString() };
}

/** Cached 60 s per timeframe; on a failed refresh the last good set is served. */
export async function getGoldCandles(tf: Tf): Promise<CandleSet> {
  const hit = candleCache.get(tf);
  if (hit && Date.now() - hit.at < CANDLE_TTL_MS) return hit.data;
  let p = inflight.get(tf);
  if (!p) {
    p = loadCandles(tf).finally(() => inflight.delete(tf));
    inflight.set(tf, p);
  }
  try {
    const data = await p;
    candleCache.set(tf, { at: Date.now(), data });
    return data;
  } catch (err) {
    if (hit) return hit.data;
    throw err;
  }
}

let spotCache: { at: number; data: { price: number; at: string; source: string } } | null = null;

/** Live XAU/USD spot from gold-api.com, cached 10 s; falls back to the cockpit's cached spot. */
export async function getGoldSpot(): Promise<{ price: number; at: string; source: string }> {
  if (spotCache && Date.now() - spotCache.at < SPOT_TTL_MS) return spotCache.data;
  try {
    const res = await fetch("https://api.gold-api.com/price/XAU", { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    const json = (await res.json()) as { price?: unknown };
    if (!res.ok || !isNum(json.price) || json.price <= 0) throw new Error("gold-api.com: no price");
    spotCache = { at: Date.now(), data: { price: json.price, at: new Date().toISOString(), source: "gold-api.com" } };
    return spotCache.data;
  } catch (err) {
    if (spotCache) return spotCache.data;
    // The cockpit's cached spot, stamped with when the cockpit fetched it (so the client can tell it is old).
    const live = getCachedLiveScore();
    const cached = live?.basisData?.spot;
    if (isNum(cached) && cached > 0) return { price: cached, at: live?.lastFetched ?? new Date(0).toISOString(), source: "cockpit cache" };
    throw err;
  }
}
