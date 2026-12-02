/* Trend maths for the RYSE gold trend chart. Pure functions, ported from the
   approved design (docs/superpowers/specs/2026-12-02-ryse-trend-chart/Main.dc.html).
   All of it reads past prices only: these are lagging indicators, not predictions. */

export interface Candle {
  /** unix seconds, candle open (UTC) */
  time: number
  o: number
  h: number
  l: number
  c: number
}

export type Verdict = 'up' | 'down' | 'side'

export interface Level { key: string; price: number }

export interface Pivots {
  P: number; R1: number; R2: number; S1: number; S2: number
  /** previous day's high, low, close */
  H: number; L: number; C: number
  /** unix seconds: start of the UTC day the pivots apply to */
  dayStart: number
}

export const FAST = 8
export const SLOW = 21
const DAY = 86_400

export function ema(v: number[], n: number): number[] {
  const k = 2 / (n + 1), out: number[] = []
  let e = v[0]
  for (let i = 0; i < v.length; i++) { e = i === 0 ? v[0] : v[i] * k + e * (1 - k); out.push(e) }
  return out
}

/** EMA 8 vs EMA 21: up when the close is above both and the fast one leads by a clear margin
    (0.15 × average candle range, so a flat, choppy market reads as sideways); down mirrored. */
export function verdictOf(c: Candle[]): Verdict {
  if (c.length < SLOW + 1) return 'side'
  const cl = c.map(k => k.c), f = ema(cl, FAST), s = ema(cl, SLOW), i = cl.length - 1
  const margin = volatility(c) * 0.15
  if (cl[i] > Math.max(f[i], s[i]) && f[i] - s[i] > margin) return 'up'
  if (cl[i] < Math.min(f[i], s[i]) && s[i] - f[i] > margin) return 'down'
  return 'side'
}

export function regress(v: number[]): { b: number; sd: number } {
  const n = v.length
  if (n < 2) return { b: 0, sd: 0 }
  const mx = (n - 1) / 2, my = v.reduce((a, x) => a + x, 0) / n
  let sxy = 0, sxx = 0
  for (let i = 0; i < n; i++) { sxy += (i - mx) * (v[i] - my); sxx += (i - mx) * (i - mx) }
  const b = sxy / sxx, a = my - b * mx
  let ss = 0
  for (let i = 0; i < n; i++) { const e = v[i] - (a + b * i); ss += e * e }
  return { b, sd: Math.sqrt(ss / n) }
}

/** Average candle range (high − low) over the last `n` candles. */
export function volatility(c: Candle[], n = 20): number {
  const s = c.slice(-n)
  if (!s.length) return 1
  return Math.max(1e-6, s.reduce((a, k) => a + (k.h - k.l), 0) / s.length)
}

/** 0–100 from the slope of the last 20 closes against volatility; sideways is capped at 24. */
export function strength(c: Candle[], verdict: Verdict): number {
  const rg = regress(c.slice(-20).map(k => k.c))
  const s = Math.round(100 * Math.tanh(Math.abs(rg.b / volatility(c)) * 2.4))
  return verdict === 'side' ? Math.min(s, 24) : s
}

/** A trading day needs at least this many hourly candles to set pivots (Sunday's reopening hour doesn't). */
const MIN_DAY_CANDLES = 6

/** Classic floor pivots from the last completed UTC trading day before the day containing `nowMs`. */
export function dailyPivots(c1h: Candle[], nowMs: number): Pivots | null {
  const today = Math.floor(nowMs / 1000 / DAY) * DAY
  let before = c1h.filter(k => k.time < today)
  let d: Candle[] = []
  while (before.length) {
    const day = Math.floor(before[before.length - 1].time / DAY) * DAY
    d = before.filter(k => k.time >= day)
    if (d.length >= MIN_DAY_CANDLES) break
    before = before.filter(k => k.time < day)
    d = []
  }
  if (!d.length) return null
  const H = Math.max(...d.map(k => k.h)), L = Math.min(...d.map(k => k.l)), C = d[d.length - 1].c
  const P = (H + L + C) / 3
  return { P, R1: 2 * P - L, S1: 2 * P - H, R2: P + (H - L), S2: P - (H - L), H, L, C, dayStart: today }
}

/** Swing highs/lows: higher (lower) than the 3 candles on each side. */
export function swings(c: Candle[]): { highs: number[]; lows: number[]; hi: number[]; lo: number[] } {
  const highs: number[] = [], lows: number[] = [], hi: number[] = [], lo: number[] = []
  for (let j = 3; j < c.length - 3; j++) {
    let isH = true, isL = true
    for (let q = 1; q <= 3; q++) {
      if (c[j].h <= c[j - q].h || c[j].h <= c[j + q].h) isH = false
      if (c[j].l >= c[j - q].l || c[j].l >= c[j + q].l) isL = false
    }
    if (isH) { highs.push(c[j].h); hi.push(j) }
    if (isL) { lows.push(c[j].l); lo.push(j) }
  }
  return { highs, lows, hi, lo }
}

/** Nearest swing ceiling above / floor below the price, and how many swing points sit there. */
export function zones(c: Candle[], price: number): { res: number | null; sup: number | null; resN: number; supN: number; band: number } {
  const band = volatility(c) * 0.9
  const { highs, lows } = swings(c)
  const above = highs.filter(x => x > price + band), below = lows.filter(x => x < price - band)
  const res = above.length ? Math.min(...above) : null
  const sup = below.length ? Math.max(...below) : null
  const near = (xs: number[], lv: number | null) => (lv == null ? 0 : xs.filter(x => Math.abs(x - lv) <= band * 1.2).length)
  return { res, sup, resN: near(highs, res), supN: near(lows, sup), band }
}

/** Nearest level above and below the price, ignoring any within `gap` of it. */
export function nextLevels(levels: Level[], price: number, gap: number): { up?: Level; dn?: Level } {
  const up = levels.filter(l => l.price > price + gap).sort((a, b) => a.price - b.price)[0]
  const dn = levels.filter(l => l.price < price - gap).sort((a, b) => b.price - a.price)[0]
  return { up, dn }
}

/** Index where EMA 8 last crossed EMA 21 (0 if it never did). */
export function lastCross(c: Candle[]): number {
  const cl = c.map(k => k.c), f = ema(cl, FAST), s = ema(cl, SLOW)
  for (let j = c.length - 1; j > 0; j--) if ((f[j] >= s[j]) !== (f[j - 1] >= s[j - 1])) return j
  return 0
}

/** Runs of consecutive candles whose open falls inside a killzone (UTC hours). */
export function killzoneRuns(
  c: Candle[],
  zonesUtc: readonly { name: string; from: number; to: number }[],
): { a: number; b: number; name: string }[] {
  const runs: { a: number; b: number; name: string }[] = []
  c.forEach((k, j) => {
    const d = new Date(k.time * 1000), h = d.getUTCHours() + d.getUTCMinutes() / 60
    const z = zonesUtc.find(x => h >= x.from && h < x.to)
    const last = runs[runs.length - 1]
    if (z && last && last.name === z.name && last.b === j - 1) last.b = j
    else if (z) runs.push({ a: j, b: j, name: z.name })
  })
  return runs
}

export interface PivotSegment {
  /** unix seconds: the period these pivots apply to, [from, to) */
  from: number
  to: number
  P: number; R1: number; R2: number; S1: number; S2: number
  /** the source (previous) period's high, low and close */
  H: number; L: number; C: number
}

const HOUR = 3600
const WEEK = 7 * DAY
/** Gold's week opens Sunday 22:00 UTC; epoch day 4 (5 Jan 1970) is a Monday. */
const weekKey = (t: number) => Math.floor((t + 2 * HOUR - 4 * DAY) / WEEK) * WEEK + 4 * DAY - 2 * HOUR
const dayKey = (t: number) => Math.floor(t / DAY) * DAY

/**
 * Classic floor pivots for every day (or week) in the hourly data, each from the previous
 * trading day (week) — the way TradingView's "Pivot Points Standard" draws them as steps.
 * Near-empty periods (Sunday's reopening hours) are never used as a source.
 */
export function pivotSegments(c1h: Candle[], period: 'day' | 'week'): PivotSegment[] {
  const key = period === 'day' ? dayKey : weekKey
  const span = period === 'day' ? DAY : WEEK
  const minCandles = period === 'day' ? MIN_DAY_CANDLES : 20
  const groups: { key: number; c: Candle[] }[] = []
  for (const k of c1h) {
    const g = key(k.time), last = groups[groups.length - 1]
    if (last && last.key === g) last.c.push(k)
    else groups.push({ key: g, c: [k] })
  }
  const out: PivotSegment[] = []
  let source: Candle[] | null = null
  groups.forEach((g, i) => {
    if (source) {
      const H = Math.max(...source.map(k => k.h)), L = Math.min(...source.map(k => k.l)), C = source[source.length - 1].c
      const P = (H + L + C) / 3
      out.push({ from: g.key, to: groups[i + 1]?.key ?? g.key + span, P, R1: 2 * P - L, S1: 2 * P - H, R2: P + (H - L), S2: P - (H - L), H, L, C })
    }
    if (g.c.length >= minCandles) source = g.c
  })
  return out
}

export type PlanReason = 'ok' | 'side' | 'neutral' | 'disagree' | 'stale'

/**
 * Killzone's signal always publishes long levels (TP above, SL below its price). The plan
 * follows Killzone's bias: BULLISH uses them as they are, BEARISH mirrors the same distances
 * (TP below, SL above), NEUTRAL has no plan. It shows only when the chart trend agrees and the
 * price still sits between SL and TP.
 */
export function planFor(
  signal: { bias: string; gold: number; tp: number; sl: number },
  verdict: Verdict,
  price: number,
): { plan: { tp: number; sl: number } | null; reason: PlanReason; dir: Verdict } {
  const bias = signal.bias.toUpperCase()
  if (bias !== 'BULLISH' && bias !== 'BEARISH') return { plan: null, reason: 'neutral', dir: 'side' }
  const dir: Verdict = bias === 'BULLISH' ? 'up' : 'down'
  if (verdict === 'side') return { plan: null, reason: 'side', dir }
  if (verdict !== dir) return { plan: null, reason: 'disagree', dir }
  const plan = dir === 'up'
    ? { tp: signal.tp, sl: signal.sl }
    : { tp: signal.gold - (signal.tp - signal.gold), sl: signal.gold + (signal.gold - signal.sl) }
  const between = dir === 'up' ? plan.sl < price && price < plan.tp : plan.tp < price && price < plan.sl
  return between ? { plan, reason: 'ok', dir } : { plan: null, reason: 'stale', dir }
}

/** The live price counts as live only while it is less than a minute old. */
export function isSpotFresh(atMs: number, nowMs: number, maxAgeMs = 60_000): boolean {
  return nowMs - atMs <= maxAgeMs
}

/** Gold (CME/OTC) weekend break: Friday 22:00 UTC to Sunday 22:00 UTC. */
export function marketClosed(now: Date): boolean {
  const d = now.getUTCDay(), h = now.getUTCHours() + now.getUTCMinutes() / 60
  return (d === 5 && h >= 22) || d === 6 || (d === 0 && h < 22)
}
