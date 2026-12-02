import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dailyPivots,
  isSpotFresh,
  planFor,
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
    ...[2, 4, 6, 8].map((h) => ({ time: T0 + h * H, o: 100, h: 104, l: 96, c: 100 })),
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
  const fri: Candle[] = Array.from({ length: 6 }, (_, i) => ({ time: T0 + i * H, o: 100, h: i ? 105 : 110, l: i ? 95 : 90, c: 100 }));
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

test("dailyPivots skips a near-empty day (Sunday's single reopening hour) and uses Friday", () => {
  const FRI = Date.UTC(2026, 11, 4) / 1000;
  const fri: Candle[] = Array.from({ length: 20 }, (_, i) => ({ time: FRI + i * H, o: 100, h: i === 5 ? 110 : 101, l: i === 6 ? 90 : 99, c: 100 }));
  const sun: Candle[] = [{ time: FRI + 2 * 24 * H + 23 * H, o: 150, h: 151, l: 149, c: 150 }];
  const p = dailyPivots([...fri, ...sun], (FRI + 3 * 24 * H + 9 * H) * 1000); // Monday 09:00
  assert.ok(p);
  assert.equal(p.H, 110);
  assert.equal(p.L, 90);
});

test("planFor: bullish bias + up trend + price between SL and TP shows Killzone's long plan", () => {
  const r = planFor({ bias: "BULLISH", gold: 3650, tp: 3680, sl: 3635 }, "up", 3652);
  assert.equal(r.reason, "ok");
  assert.deepEqual(r.plan, { tp: 3680, sl: 3635 });
});

test("planFor: bearish bias + down trend mirrors Killzone's distances (TP below, SL above)", () => {
  const r = planFor({ bias: "BEARISH", gold: 3650, tp: 3680, sl: 3635 }, "down", 3648);
  assert.equal(r.reason, "ok");
  assert.deepEqual(r.plan, { tp: 3620, sl: 3665 });
});

test("planFor: neutral bias never shows a plan", () => {
  assert.equal(planFor({ bias: "NEUTRAL", gold: 3650, tp: 3680, sl: 3635 }, "up", 3652).reason, "neutral");
});

test("planFor: bias and chart trend disagree", () => {
  const r = planFor({ bias: "BULLISH", gold: 3650, tp: 3680, sl: 3635 }, "down", 3640);
  assert.equal(r.reason, "disagree");
  assert.equal(r.plan, null);
});

test("planFor: sideways chart", () => {
  assert.equal(planFor({ bias: "BULLISH", gold: 3650, tp: 3680, sl: 3635 }, "side", 3650).reason, "side");
});

test("planFor: price already past a level (stale signal) shows no plan", () => {
  assert.equal(planFor({ bias: "BULLISH", gold: 3650, tp: 3680, sl: 3635 }, "up", 3630).reason, "stale");
  assert.equal(planFor({ bias: "BULLISH", gold: 3650, tp: 3680, sl: 3635 }, "up", 3635).reason, "stale");
});

test("isSpotFresh: a spot older than 60 s is not live", () => {
  assert.equal(isSpotFresh(1_000_000, 1_000_000 + 59_000), true);
  assert.equal(isSpotFresh(1_000_000, 1_000_000 + 61_000), false);
});
