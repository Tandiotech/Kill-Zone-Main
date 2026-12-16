/**
 * FRED series via the public CSV endpoint (no API key).
 *
 * FRED leaves requests from Node's fetch hanging but answers curl, so we run
 * the real curl binary (present in the Docker image). The series update at most
 * daily, so each is refreshed hourly and the last good copy is kept in memory
 * and on disk: once a series has loaded, FRED can be slow or down without
 * blocking a request.
 */
import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";

export interface FredObs {
  date: string;
  value: number;
}

interface CachedSeries {
  fetchedAt: number;
  rows: FredObs[];
}

const REFRESH_MS = 60 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const STALE_MS = 24 * 60 * 60 * 1000;
const CURL_TIMEOUT_S = 25;
const CACHE_FILE = path.join(process.cwd(), "server", "data", "fred_cache.json");

let cache: Record<string, CachedSeries> | null = null;
const inFlight = new Map<string, Promise<FredObs[]>>();
const lastFailure = new Map<string, number>();

function getCache(): Record<string, CachedSeries> {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(CACHE_FILE, "utf-8")) as Record<string, CachedSeries>;
  } catch {
    cache = {};
  }
  return cache;
}

function saveCache(): void {
  try {
    const tmp = `${CACHE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(getCache()));
    fs.renameSync(tmp, CACHE_FILE);
  } catch (err) {
    console.warn("[FRED] Could not save cache:", err);
  }
}

export function parseFredCsv(text: string): FredObs[] {
  const lines = text.trim().split("\n");
  if (!/^"?(observation_)?date"?,/i.test(lines[0] ?? "")) {
    throw new Error("response is not a FRED CSV");
  }
  const rows = lines
    .slice(1)
    .map((line) => {
      const [date = "", val = ""] = line.split(",");
      return { date: date.trim(), value: parseFloat(val) };
    })
    .filter((obs) => !isNaN(obs.value));
  if (rows.length === 0) throw new Error("FRED CSV has no observations");
  return rows;
}

function curl(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "curl",
      ["--silent", "--show-error", "--fail", "--max-time", String(CURL_TIMEOUT_S), url],
      { maxBuffer: 5 * 1024 * 1024 },
      (err, stdout, stderr) => (err ? reject(new Error(stderr.trim() || err.message)) : resolve(stdout)),
    );
  });
}

function refresh(seriesId: string, lookbackMonths: number): Promise<FredObs[]> {
  const running = inFlight.get(seriesId);
  if (running) return running;

  const start = new Date();
  start.setMonth(start.getMonth() - lookbackMonths);
  const cosd = start.toISOString().split("T")[0];
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${seriesId}&cosd=${cosd}`;

  const job = curl(url)
    .then((text) => {
      const rows = parseFredCsv(text);
      getCache()[seriesId] = { fetchedAt: Date.now(), rows };
      lastFailure.delete(seriesId);
      saveCache();
      console.log(`[FRED] ${seriesId}: ${rows.length} rows, latest ${rows.at(-1)!.date}`);
      return rows;
    })
    .catch((err: Error) => {
      lastFailure.set(seriesId, Date.now());
      console.warn(`[FRED] ${seriesId} refresh failed: ${err.message}`);
      throw err;
    })
    .finally(() => inFlight.delete(seriesId));
  inFlight.set(seriesId, job);
  return job;
}

/** Saved data returns immediately (refreshing in the background when due); only a first-ever load waits. */
export async function fetchFredSeries(seriesId: string, lookbackMonths = 24): Promise<FredObs[]> {
  const saved = getCache()[seriesId];
  const coolingDown = Date.now() - (lastFailure.get(seriesId) ?? 0) < RETRY_MS;

  if (saved) {
    if (Date.now() - saved.fetchedAt > REFRESH_MS && !coolingDown) {
      refresh(seriesId, lookbackMonths).catch(() => {}); // logged in refresh()
    }
    return saved.rows;
  }
  if (coolingDown) throw new Error(`FRED ${seriesId} unavailable, retrying shortly`);
  return refresh(seriesId, lookbackMonths);
}

/** True when a series has not refreshed for a day, so the UI can show it as stale. */
export function isFredStale(seriesIds: string[]): boolean {
  return seriesIds.some((id) => Date.now() - (getCache()[id]?.fetchedAt ?? 0) > STALE_MS);
}
