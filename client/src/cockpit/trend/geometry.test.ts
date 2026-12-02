import { test } from "node:test";
import assert from "node:assert/strict";
import { buildChart, DESKTOP, placePills, VH, VW } from "./geometry.js";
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

test("buildChart draws no plan box when there is no plan", () => {
  const candles = rising(40);
  const g = buildChart({
    candles, price: candles[39].c, tf: "1h", pivots: null, zone: zones(candles, candles[39].c), plan: null,
    verdict: "side", layout: DESKTOP, killzones: [], maxPins: 3,
  });
  assert.equal(g.tpLine, "");
  assert.equal(g.tpZone.h, 0);
});
