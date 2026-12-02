import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dailyPivots,
  killzoneRuns,
  lastCross,
  marketClosed,
  nextLevels,
  verdictOf,
  zones,
  type Candle,
} from "./math.js";

const H = 3600;
const T0 = Date.UTC(2026, 11, 1) / 1000; // Tue 1 Dec 2026 00:00 UTC

/** candles from a list of closes; each candle opens at the previous close, range ±0.5 */
function fromCloses(closes: number[], start = T0, step = H): Candle[] {
  return closes.map((c, i) => {
    const o = i ? closes[i - 1] : c;
    return { time: start + i * step, o, h: Math.max(o, c) + 0.5, l: Math.min(o, c) - 0.5, c };
  });
}

test("verdictOf: rising series is up", () => {
  assert.equal(verdictOf(fromCloses(Array.from({ length: 60 }, (_, i) => 100 + i))), "up");
});

test("verdictOf: falling series is down", () => {
  assert.equal(verdictOf(fromCloses(Array.from({ length: 60 }, (_, i) => 200 - i))), "down");
});

test("verdictOf: flat zig-zag is sideways", () => {
  assert.equal(verdictOf(fromCloses(Array.from({ length: 60 }, (_, i) => (i % 2 ? 101 : 99)))), "side");
});

test("verdictOf: fewer than 22 candles is sideways", () => {
  assert.equal(verdictOf(fromCloses(Array.from({ length: 10 }, (_, i) => 100 + i))), "side");
});

test("dailyPivots: classic formula from the previous completed UTC day", () => {
  // previous day (Tue): H 110, L 90, last close 100; today (Wed) has candles too
  const prev: Candle[] = [
    { time: T0, o: 95, h: 110, l: 94, c: 105 },
    { time: T0 + 12 * H, o: 105, h: 106, l: 90, c: 100 },
  ];
  const today: Candle[] = [{ time: T0 + 24 * H, o: 100, h: 130, l: 70, c: 120 }];
  const p = dailyPivots([...prev, ...today], (T0 + 30 * H) * 1000);
  assert.ok(p);
  assert.equal(p.P, 100);
  assert.equal(p.R1, 110);
  assert.equal(p.S1, 90);
  assert.equal(p.R2, 120);
  assert.equal(p.S2, 80);
  assert.equal(p.dayStart, T0 + 24 * H);
});

test("dailyPivots: skips an empty day (weekend) back to the last day with candles", () => {
  const fri: Candle[] = [{ time: T0, o: 100, h: 110, l: 90, c: 100 }];
  const p = dailyPivots(fri, (T0 + 3 * 24 * H) * 1000); // two days later, nothing in between
  assert.ok(p);
  assert.equal(p.P, 100);
});

test("zones: counts swing points at a level, not candles passing through", () => {
  // two dips to ~100 (swing lows), then a climb that passes 100 many times on the way
  const closes = [110, 106, 102, 100, 103, 107, 104, 101, 100.2, 104, 108, 112, 116, 120, 124, 128, 132];
  const c = closes.map((x, i) => ({ time: T0 + i * H, o: x, h: x + 0.5, l: x - 0.5, c: x }));
  const z = zones(c, 132);
  assert.ok(z.sup !== null);
  assert.ok(Math.abs(z.sup - 100) < 1.5, `sup ${z.sup}`);
  assert.equal(z.supN, 2);
});

test("nextLevels ignores levels within the gap and on the wrong side", () => {
  const lv = [99.5, 97, 100.6, 103].map((price, i) => ({ key: "L" + i, price }));
  const n = nextLevels(lv, 100, 1);
  assert.equal(n.up?.price, 103);
  assert.equal(n.dn?.price, 97);
});

test("nextLevels: nothing above means no ceiling", () => {
  const n = nextLevels([{ key: "a", price: 90 }], 100, 1);
  assert.equal(n.up, undefined);
  assert.equal(n.dn?.price, 90);
});

test("lastCross finds where the fast average crossed the slow one", () => {
  const closes = [...Array.from({ length: 40 }, (_, i) => 200 - i), ...Array.from({ length: 30 }, (_, i) => 161 + i * 2)];
  const j = lastCross(fromCloses(closes));
  assert.ok(j > 40 && j < 55, `cross at ${j}`);
});

test("marketClosed: Friday 22:00 UTC to Sunday 22:00 UTC", () => {
  assert.equal(marketClosed(new Date(Date.UTC(2026, 11, 5, 12))), true); // Sat
  assert.equal(marketClosed(new Date(Date.UTC(2026, 11, 4, 21, 59))), false); // Fri 21:59
  assert.equal(marketClosed(new Date(Date.UTC(2026, 11, 4, 22, 0))), true); // Fri 22:00
  assert.equal(marketClosed(new Date(Date.UTC(2026, 11, 6, 22, 0))), false); // Sun 22:00
});

test("killzoneRuns groups consecutive candles inside one killzone", () => {
  const KZ = [{ name: "London", from: 7, to: 10 }] as const;
  const c = fromCloses(Array.from({ length: 12 }, () => 100)); // 00:00 .. 11:00
  assert.deepEqual(killzoneRuns(c, KZ), [{ a: 7, b: 9, name: "London" }]);
});
