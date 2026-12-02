# RYSE embed: gold trend chart — design

Date: 2026-12-02 · Status: approved by Mohsin ("exactly this design, 100%")

## Intent

RYSE GLOBAL's client (via Bakar, video + WhatsApp 2026-12-02) says the Killzone page inside RYSE is
hard for beginners: it says "BULLISH" but a beginner cannot see where gold is going. They want a chart
that shows the trend at a glance (LuxAlgo-style green/red trend cloud, pivot points, support and
resistance, TP/SL), looks exciting ("wow"), and gets beginners to trade (more volume). Killzone first;
the RYSE scanners follow later in the RYSE repo.

## The approved design (source of truth)

Claude Design canvas: https://claude.ai/artifact/NWPycUjUEsfXsnvPB72Lxt (version 8).
Exact source copied into this repo: `docs/superpowers/specs/2026-12-02-ryse-trend-chart/`
- `Main.dc.html` — desktop page (layout, copy, colours, animations, chart drawing code)
- `Mobile.dc.html` — phone layout (≤ 640 px)
- `States.dc.html` — up / down / sideways states

The build must match these files: same layout, copy, colours (`#07090D` page, `#0D1117` cards,
`#2EE6A6` up, `#FF5C6C` down, `#F5B944` gold/sideways, `#6E9BFF` pivots), fonts (Sora headings,
Manrope body, Geist Mono numbers), animations (chart paints left→right, cloud sweep, line draw,
level fade, pulsing live dot, breathing arrow, price flash, rise-in cards, reduced-motion support)
and interactions (timeframe 15m/1H/4H, 5 layer toggles, hover card, tap a level → explanation,
price ladder, plan levels + Trade button, sideways = "wait" box).

## Goals

- The RYSE embed (`?embed=1`) shows exactly this design, on real data.
- A beginner reads the trend in 3 seconds; every level explains itself in plain words.

## Non-goals

- No change to the public Killzone site (globe cockpit stays as it is).
- No change to Killzone's signal/score maths or existing endpoints.
- RYSE scanners (all markets, gold default) — separate job in `frontend-v2`.

## Anti-goals (a failure even if it works)

- Fake or demo numbers shown as live; confetti, win-rate claims or "guaranteed".
- A plan / Trade button while the chart says sideways or disagrees with Killzone's plan.
- The disclaimer ("analysis, not a trading signal") missing.

## Approaches considered

1. **Port the design's own SVG drawing into React (chosen).** The design already draws candles,
   cloud, pivots, zones, plan box and trend path as SVG + HTML overlays. Porting it gives a pixel
   match and keeps every animation. 80 candles is light for SVG.
2. lightweight-charts v5 + custom primitives (installed already). Better pan/zoom, but its look,
   labels and animations differ from the approved design; matching it would need heavy plugins.
3. Keep the TradingView widget and add built-in studies. Cannot draw our cloud/labels — rejected.

## Decisions

- Data: new endpoints, embed-allowed (added to `COCKPIT_EMBED_GET`):
  - `GET /api/gold-candles?tf=15m|1h|4h` → `{ tf, candles: [{time,o,h,l,c}], basis, lastFetched }`.
    Yahoo GC=F OHLC (15m: 5 days; 1h: 20 days; 4h: built from 1h, UTC 4-hour buckets), 60 s cache
    per timeframe, null rows dropped, prices shifted to spot by the live basis (futures − spot).
  - `GET /api/gold-spot` → `{ price, at, source }`, gold-api.com XAU spot, 10 s cache, falls back to
    the cached live spot.
- The last candle's close follows the live spot (high/low widened to include it).
- Pivots: classic floor pivots (P, R1, R2, S1, S2) from the previous completed UTC day's 1h
  high/low/close; drawn from the start of the current UTC day.
- Floors/ceilings: swing highs/lows (3 bars each side); nearest above/below price; "×N" counts swing
  points within 1.2 × band, band = 0.9 × average candle range.
- Trend: EMA 8 vs EMA 21 cloud; verdict up = close above both and EMA8 > EMA21; down mirrored; else
  sideways. Strength = round(100·tanh(|slope/vol|·2.4)) from a 20-close regression, sideways capped 24.
- Plan: TP/SL from `/api/signal` `keyLevels`; direction = TP above price ? up : down. Shown only when
  it matches the chart verdict; otherwise the gold "wait" box (sideways copy, or "Killzone's plan
  points X but the chart trend is Y — wait until they agree").
- "Next ceiling / floor" ignore levels within 0.5 × volatility of the price.
- Live price: polled every 10 s (copy says "updating every few seconds" → "every 10 seconds").
- Market closed (Fri 22:00 → Sun 22:00 UTC): LIVE pill becomes "MARKET CLOSED", no flash.
- Trade button URL: `VITE_RYSE_TRADE_URL` (default `https://secure.vantagemarkets.com/login`),
  opens in a new tab. Default URL to be confirmed by Mohsin.
- Phone (container ≤ 640 px): Mobile.dc.html layout, 48 candles, wider price-tag gutter.
- The old embed view (TradingView widget, `GoldChart.tsx`) is removed from the embed.

## Left to the builder

Component split, hook names, CSS organisation (scoped under one root class), polling plumbing.
