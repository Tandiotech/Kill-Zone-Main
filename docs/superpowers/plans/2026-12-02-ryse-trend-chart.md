# RYSE Embed Gold Trend Chart Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The RYSE embed of Killzone (`?embed=1`) shows the approved gold trend chart design, on real data.

**Architecture:** Two new embed-allowed server endpoints give OHLC candles and the live spot. A pure
client module ports the design's maths; a geometry module ports its SVG drawing; React components
port its markup and CSS. `App.tsx` renders the new view in embed mode; the standalone cockpit is untouched.

**Tech Stack:** Express + TypeScript (server), React 18 + Vite (client), plain SVG + CSS animations,
Node's built-in test runner via `tsx` (no new dependencies).

**Spec:** `docs/superpowers/specs/2026-12-02-ryse-trend-chart-design.md` (design source files in
`docs/superpowers/specs/2026-12-02-ryse-trend-chart/*.dc.html` — copy markup, CSS and maths from them).

## Global Constraints

- Match `Main.dc.html` / `Mobile.dc.html` exactly: layout, copy, colours, fonts, animations, interactions.
- No new npm dependencies. Tests: `node --import tsx --test <files>`; types: `npm run check`.
- Do not change existing endpoints, the signal/score maths, or the standalone (non-embed) cockpit.
- Every new `/api/*` path the embed calls must be added to `COCKPIT_EMBED_GET` in `server/auth.ts`.
- All times UTC. Killzones come from `KILLZONES` in `client/src/cockpit/lib/model.ts`.
- Keep the footer disclaimer verbatim from the design (with "every 10 seconds" where it says live).
- Malware rule: before pushing, `git log -p origin/main..HEAD` must show none of: `init` file,
  `node init`, `_0x`, `ethplorer`, `.vscode/tasks.json`, `config.bat`.

## Review Focus

1. Weekend / market closed: no live flash, pill says MARKET CLOSED, chart still renders last data.
2. Yahoo rows with null open/high/low/close (gaps): dropped, never drawn as 0.
3. A timeframe with fewer candles than the window (or < 22): chart draws what exists; verdict sideways
   with copy "Not enough data yet"; no crash.
4. Killzone TP/SL disagreeing with the chart trend: no plan, no Trade button, wait copy.
5. Spot request failing: last candle close stays; LIVE pill shows the last update time like the cockpit.

---

### Task 1: Server — gold candles + spot endpoints

**Files:**
- Create: `server/gold-candles.ts`
- Create: `server/gold-candles.test.ts`
- Modify: `server/routes.ts` (register after the `/api` auth middleware, near `/api/price-hourly`)
- Modify: `server/auth.ts` (`COCKPIT_EMBED_GET` gains `/api/gold-candles`, `/api/gold-spot`)

**Interfaces:**
- Produces: `type Tf = '15m' | '1h' | '4h'`; `interface Ohlc { time: number; o: number; h: number; l: number; c: number }` (time = unix seconds);
  `parseYahooChart(json: unknown): Ohlc[]`; `aggregateHours(c1h: Ohlc[], hours: number): Ohlc[]`;
  `shiftCandles(c: Ohlc[], by: number): Ohlc[]`; `getGoldCandles(tf: Tf): Promise<{ tf: Tf; candles: Ohlc[]; basis: number; lastFetched: string }>`;
  `getGoldSpot(): Promise<{ price: number; at: string; source: string }>`.
- HTTP: `GET /api/gold-candles?tf=15m|1h|4h` (400 `{error}` for other tf), `GET /api/gold-spot`.

- [ ] **Step 1: Setup** — `npm ci` in `killzone/`; confirm `node --import tsx --test --help` runs.
- [ ] **Step 2: Write failing tests** in `server/gold-candles.test.ts` (`node:test`, `assert/strict`):
  - `parseYahooChart drops rows with any null o/h/l/c` — input timestamps [1,2,3], open [1,null,3] … → 2 candles, times [1,3].
  - `aggregateHours buckets by UTC 4h` — 1h candles at 00:00…07:00 UTC → 2 candles; first has o of 00:00, c of 03:00, h = max, l = min, time = 00:00.
  - `shiftCandles subtracts basis from o/h/l/c` — shift 28 → every price −28, time unchanged.
- [ ] **Step 3: Run** `node --import tsx --test server/gold-candles.test.ts` → FAIL (module missing).
- [ ] **Step 4: Implement** `server/gold-candles.ts`. Yahoo URL pattern as in `server/live-data.ts`
  (`GC=F`, same User-Agent); ranges 15m = 5 days, 1h = 20 days, 4h = aggregate of 1h (30 days).
  Cache per tf 60 s, spot 10 s (`https://api.gold-api.com/price/XAU`). Basis =
  `getCachedLiveScore()?.basisData.basis ?? 0`; candles shifted by it. On fetch failure return the
  last cached value; if none, throw. Spot fallback: `getCachedLiveScore()?.basisData.spot`.
- [ ] **Step 5: Run tests** → PASS. `npm run check` → no errors.
- [ ] **Step 6: Routes + allow-list.** Add the two `app.get` handlers (500 `{error}` on throw) and the
  two paths to `COCKPIT_EMBED_GET`.
- [ ] **Step 7: Commit** — `git add server/gold-candles.ts server/gold-candles.test.ts server/routes.ts server/auth.ts`
  `git commit -m "feat(api): gold OHLC candles and live spot for the RYSE trend chart"`

### Task 2: Client — trend maths

**Files:**
- Create: `client/src/cockpit/trend/math.ts`
- Create: `client/src/cockpit/trend/math.test.ts`

**Interfaces:**
- Consumes: `Ohlc` shape from Task 1 (redeclare client-side as `Candle`, same fields).
- Produces (all pure):
  `ema(v: number[], n: number): number[]`;
  `verdictOf(c: Candle[]): 'up' | 'down' | 'side'` (sideways if `c.length < 22`);
  `regress(v: number[]): { b: number; sd: number }`;
  `strength(c: Candle[], verdict): number` (spec formula; vol = mean(h − l));
  `dailyPivots(c1h: Candle[], now: number): { P; R1; R2; S1; S2; H; L; C; dayStart: number } | null` (previous completed UTC day);
  `swings(c: Candle[]): { highs: number[]; lows: number[] }` (3 bars each side);
  `zones(c: Candle[], price: number): { res: number|null; sup: number|null; resN: number; supN: number; band: number }`;
  `nextLevels(levels: {key: string; price: number}[], price: number, gap: number): { up?: {...}; dn?: {...} }`;
  `lastCross(c: Candle[]): number` (index, 0 if none);
  `killzoneRuns(c: Candle[], tfMinutes: number): { a: number; b: number; name: string }[]`;
  `marketClosed(now: Date): boolean` (Fri ≥ 22:00 UTC through Sun < 22:00 UTC).
- [ ] **Step 1: Write failing tests** (`node:test`):
  - `verdictOf up/down/side` — 60 synthetic rising closes → 'up'; falling → 'down'; flat zig-zag → 'side'; 10 candles → 'side'.
  - `dailyPivots classic formula` — previous day H 110 L 90 C 100 → P 100, R1 110, S1 90, R2 120, S2 80.
  - `zones counts swing points, not pass-throughs` — trending series crossing a level 10 times with 2 swing lows there → supN 2.
  - `nextLevels ignores levels within gap and on the wrong side` — price 100, gap 1, levels [99.5, 97, 100.6, 103] → up 103, dn 97.
  - `marketClosed` — Sat 12:00 true; Fri 21:59 false; Sun 22:00 false; Fri 22:00 true.
- [ ] **Step 2: Run** `node --import tsx --test client/src/cockpit/trend/math.test.ts` → FAIL.
- [ ] **Step 3: Implement** by porting the functions in `Main.dc.html`'s script (`ema`, `verdictOf`,
  `regress`, swing loop, zone/touch logic, cross loop) to typed exports.
- [ ] **Step 4: Run tests** → PASS; `npm run check` → clean.
- [ ] **Step 5: Commit** — `git commit -m "feat(trend): trend, pivot and zone maths for the RYSE chart"` (stage the two files).

### Task 3: Client — chart geometry + `TrendChart`

**Files:**
- Create: `client/src/cockpit/trend/geometry.ts`
- Create: `client/src/cockpit/trend/geometry.test.ts`
- Create: `client/src/cockpit/trend/TrendChart.tsx`
- Create: `client/src/cockpit/trend/trend.css` (all design CSS, scoped under `.rtc`; `@font-face` Geist Mono from `/fonts/geist-mono-latin-wght.woff2`)

**Interfaces:**
- Consumes: Task 2 exports.
- Produces: `buildChart(input: { candles: Candle[]; price: number; tf: Tf; pivots; zones; plan: {tp:number; sl:number}|null; verdict; layout: { PR: number; PE: number } ; now: number }): ChartGeom`
  where `ChartGeom` holds the same fields as the design's `build().svg` (`kz, kzRib, kzLabel, grid,
  gridLabels, timeLabels, wickUp, wickDn, bodyUp, bodyDn, upCloud, dnCloud, fast, slow, piv, res, sup,
  tpLine, slLine, tpZone, slZone, planX, planW, cone, proj, priceLine, zoneTags, pins, dot, projLabel, aria`)
  plus `Y(price): number` and `X(i): number`; and `placePills(items: Pill[], minGapPct: number): Pill[]`.
  `<TrendChart geom pills layers hoverable onPick(key) />` renders the SVG + overlays + hover card.
  Desktop layout `{PR: 770, PE: 868}`, phone `{PR: 590, PE: 700}`; viewBox 1000×460.
- [ ] **Step 1: Failing tests:** `placePills keeps ≥ minGapPct between tags` (3 tags at 50, 51, 52 % → 50, 55.6, 61.2 with gap 5.6);
  `buildChart puts the live dot at the last candle's x and the price's y`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** — port `build()` drawing and the chart markup /
  hover handler from `Main.dc.html` into `geometry.ts` and `TrendChart.tsx`; animations re-run on
  timeframe change by alternating `sweep-a` / `sweep-b` classes (as in the design).
- [ ] **Step 4: Run tests** → PASS; `npm run check` clean.
- [ ] **Step 5: Commit** — `feat(trend): chart geometry and animated SVG trend chart`.

### Task 4: Client — `TrendView` page, data hook, embed switch

**Files:**
- Create: `client/src/cockpit/trend/useTrendData.ts`
- Create: `client/src/cockpit/trend/TrendView.tsx`
- Modify: `client/src/cockpit/App.tsx` (embed → `<TrendView signal={model.signal} online lastOk />`)
- Modify: `client/cockpit.html` (Google Fonts `css2` link: Sora 500–800, Manrope 400–800)
- Delete: `client/src/cockpit/GoldChart.tsx` and its CSS rules in `styles/app.css` (`.goldchart`, `.kz-ribbon`, `.tv-host`)

**Interfaces:**
- Consumes: Tasks 1–3; `SignalPayload` from `lib/model.ts`; `getJSON` from `lib/api.ts`; `KILLZONES`.
- Produces: `useTrendData(): { candles: Record<Tf, Candle[] | null>; spot: { price: number; at: string } | null; error: boolean }`
  (all three timeframes every 60 s, spot every 10 s, keep last good data on failure).
- [ ] **Step 1: Implement `useTrendData`** with the intervals above (sequential fetches, not parallel bursts).
- [ ] **Step 2: Implement `TrendView`** — port header, hero verdict, price card (incl. Next ceiling /
  floor), chart card (timeframe segment, 5 layer chips, legend), price ladder, explanation card,
  plan card (+ Trade link from `import.meta.env.VITE_RYSE_TRADE_URL` default per spec, `target="_blank" rel="noopener"`),
  footer — markup, copy and `EX` explanation texts from `Main.dc.html`; phone layout from
  `Mobile.dc.html` when the root is ≤ 640 px wide (ResizeObserver). Plan rule, market-closed pill and
  "Not enough data yet" per spec. Page scrolls normally inside the iframe (no stage scaling).
- [ ] **Step 3: Switch `App.tsx`** — embed renders `TrendView` (keep the existing connecting / cannot-reach screen).
- [ ] **Step 4: Verify** — `npm run check` clean; all tests `node --import tsx --test server/*.test.ts client/src/cockpit/trend/*.test.ts` pass.
- [ ] **Step 5: Commit** — `feat(ryse): RYSE embed shows the gold trend chart design`.

### Task 5: Visual match + hand-off

**Files:** none new (fixes go to the files above).

- [ ] **Step 1: Run locally** — local `.env` (gitignored) with test-only `KILLZONE_EMBED_SECRET`, `npm run dev`;
  open `/?embed=1` through a scratchpad parent page that posts a test token minted with that secret.
- [ ] **Step 2: Compare** desktop (1440 wide) and phone (390 wide) screenshots side by side with the
  canvas boards; fix every visible difference; click every timeframe, layer, level and the hover card.
- [ ] **Step 3: Malware scan** of `origin/main..HEAD` per Global Constraints; `npm run build` succeeds.
- [ ] **Step 4: Commit fixes**, then ask Mohsin before pushing the branch / opening the PR / deploying
  to killzone.tandiotech.com (each needs an explicit yes).
