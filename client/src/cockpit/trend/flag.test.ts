import { test } from "node:test";
import assert from "node:assert/strict";
import { trendViewRequested } from "./flag.js";

test("trendViewRequested only for an embed link that asks for view=trend", () => {
  assert.equal(trendViewRequested("?embed=1&view=trend"), true);
  assert.equal(trendViewRequested("?view=trend&embed=1"), true);
  assert.equal(trendViewRequested("?embed=1"), false, "live RYSE keeps the old view");
  assert.equal(trendViewRequested("?view=trend"), false, "standalone Killzone never switches");
  assert.equal(trendViewRequested(""), false);
});
