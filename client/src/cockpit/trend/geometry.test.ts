import { test } from "node:test";
import assert from "node:assert/strict";
import { buildChart, DESKTOP, placePills, thinCrosses, VH, VW } from "./geometry.js";
import { zones, type Candle } from "./math.js";

const H = 3600;
const T0 = Date.UTC(2026, 11, 1) / 1000;

function rising(n: number): Candle[] {
  return Array.from({ length: n }, (_, i) => {
    const c = 3600 + i, o = c - 0.6;
    return { time: T0 + i * H, o, h: c + 0.4, l: o - 0.4, c };
  });
}

test("placePills keeps at least minGap between tags, top to bottom", () => {
  const out = placePills([{ y: 51 }, { y: 50 }, { y: 52 }], 5.6);
  assert.deepEqual(out.map((p) => Number(p.y.toFixed(1))), [50, 55.6, 61.2]);
});

test("buildChart puts the live dot at the last candle's x and the price's y", () => {
  const candles = rising(80);
  const price = candles[79].c;
  const g = buildChart({
    candles, price, tf: "1h", pivots: null, zone: zones(candles, price), plan: null,
    verdict: "up", layout: DESKTOP, killzones: [], maxPins: 3,
  });
  assert.equal(g.dot.x, (g.X(79) / VW) * 100);
  assert.equal(g.dot.y, (g.Y(price) / VH) * 100);
  assert.ok(g.bodyUp.length > 0, "bullish candle bodies drawn");
});

test("buildChart: the trend path never points against an up verdict", () => {
  // long rise, then the last 20 candles drift slightly lower (still above the cloud)
  const closes = [...Array.from({ length: 60 }, (_, i) => 3600 + i * 2), ...Array.from({ length: 20 }, (_, i) => 3720 - i * 0.2)];
  const candles = closes.map((c, i) => ({ time: T0 + i * H, o: c, h: c + 0.5, l: c - 0.5, c }));
  const price = closes[79];
  const g = buildChart({
    candles, price, tf: "1h", pivots: null, zone: zones(candles, price), plan: null,
    verdict: "up", layout: DESKTOP, killzones: [], maxPins: 3,
  });
  const ys = [...g.proj.matchAll(/L[\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
  // SVG coordinates are rounded to 2 decimals, so allow 0.01 px
  assert.ok(ys[ys.length - 1] <= g.Y(price) + 0.01, "path end is not below the price");
});

test("thinCrosses keeps only the later of two flips closer than minGap candles", () => {
  const kept = thinCrosses([{ j: 30, up: true }, { j: 60, up: false }, { j: 63, up: true }, { j: 75, up: false }], 6);
  assert.deepEqual(kept, [{ j: 30, up: true }, { j: 63, up: true }, { j: 75, up: false }]);
});

test("buildChart skips the pivot keys it is told to (phone: no R2/S2)", () => {
  const candles = rising(80);
  const price = candles[79].c;
  const pivots = { P: 3640, R1: 3660, R2: 3675, S1: 3620, S2: 3610, H: 3680, L: 3600, C: 3640, dayStart: candles[50].time };
  const g = buildChart({
    candles, price, tf: "1h", pivots, zone: zones(candles, price), plan: null,
    verdict: "up", layout: DESKTOP, killzones: [], maxPins: 3, skipPivots: ["R2", "S2"],
  });
  assert.ok(!g.pivLevels.some((p) => p.key === "R2" || p.key === "S2"));
  assert.equal(g.piv.split("M").length - 1, g.pivLevels.length);
});

test("buildChart draws no plan box when there is no plan", () => {
  const candles = rising(40);
  const g = buildChart({
    candles, price: candles[39].c, tf: "1h", pivots: null, zone: zones(candles, candles[39].c), plan: null,
    verdict: "side", layout: DESKTOP, killzones: [], maxPins: 3,
  });
  assert.equal(g.tpLine, "");
  assert.equal(g.tpZone.h, 0);
});
