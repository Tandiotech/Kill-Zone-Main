import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateHours, dropLiveTick, parseYahooChart, shiftCandles } from "./gold-candles.js";

const H = 3600;

test("parseYahooChart drops rows with any null o/h/l/c", () => {
  const json = {
    chart: {
      result: [
        {
          timestamp: [1, 2, 3],
          indicators: {
            quote: [{ open: [1, null, 3], high: [2, 2, 4], low: [0.5, 1, 2], close: [1.5, 1.5, 3.5] }],
          },
        },
      ],
    },
  };
  const out = parseYahooChart(json);
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((c) => c.time), [1, 3]);
  assert.deepEqual(out[0], { time: 1, o: 1, h: 2, l: 0.5, c: 1.5 });
});

test("parseYahooChart returns [] for malformed input", () => {
  assert.deepEqual(parseYahooChart(null), []);
  assert.deepEqual(parseYahooChart({ chart: { result: [] } }), []);
});

test("aggregateHours buckets by UTC 4h", () => {
  const day = Date.UTC(2026, 11, 1) / 1000;
  const c1h = Array.from({ length: 8 }, (_, i) => ({ time: day + i * H, o: 10 + i, h: 20 + i, l: 5 - i, c: 11 + i }));
  const out = aggregateHours(c1h, 4);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { time: day, o: 10, h: 23, l: 2, c: 14 });
  assert.deepEqual(out[1], { time: day + 4 * H, o: 14, h: 27, l: -2, c: 18 });
});

test("aggregateHours starts a bucket at the UTC boundary, not at the first candle", () => {
  const day = Date.UTC(2026, 11, 1) / 1000;
  const c1h = [2, 3, 4].map((i) => ({ time: day + i * H, o: i, h: i, l: i, c: i }));
  const out = aggregateHours(c1h, 4);
  assert.deepEqual(out.map((c) => c.time), [day, day + 4 * H]);
});

test("dropLiveTick removes Yahoo's trailing live tick that is not on a candle boundary", () => {
  const day = Date.UTC(2026, 11, 1) / 1000;
  const c = [
    { time: day, o: 1, h: 2, l: 0, c: 1 },
    { time: day + H, o: 1, h: 2, l: 0, c: 1.5 },
    { time: day + H + 1234, o: 1.6, h: 1.6, l: 1.6, c: 1.6 },
  ];
  assert.deepEqual(dropLiveTick(c, H).map((k) => k.time), [day, day + H]);
  assert.equal(dropLiveTick(c.slice(0, 2), H).length, 2, "aligned last candle is kept");
});

test("shiftCandles subtracts basis from o/h/l/c", () => {
  const out = shiftCandles([{ time: 7, o: 100, h: 110, l: 90, c: 105 }], 28);
  assert.deepEqual(out, [{ time: 7, o: 72, h: 82, l: 62, c: 77 }]);
});
