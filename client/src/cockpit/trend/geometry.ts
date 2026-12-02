/* Chart geometry for the RYSE gold trend chart: SVG paths in a 1000×460 viewBox
   plus overlay positions in %. Ported from the approved design's build(). */

import { ema, FAST, killzoneRuns, regress, SLOW, volatility, type Candle, type PivotSegment, type Verdict } from './math'

export type Tf = '15m' | '1h' | '4h'
export interface Layout { PR: number; PE: number }

export const VW = 1000
export const VH = 460
export const PL = 8
export const PT = 34
export const PB = 430
/** candles end at PR, the trend path runs to PE, price tags sit right of PE */
export const DESKTOP: Layout = { PR: 770, PE: 868 }
export const PHONE: Layout = { PR: 590, PE: 700 }

export const TF_MINUTES: Record<Tf, number> = { '15m': 15, '1h': 60, '4h': 240 }
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export interface ChartInput {
  candles: Candle[]
  price: number
  tf: Tf
  /** each day's (week's) pivots, oldest first; the last one is the current period */
  pivotSegs: PivotSegment[]
  zone: { res: number | null; sup: number | null; resN: number; supN: number; band: number }
  plan: { tp: number; sl: number } | null
  verdict: Verdict
  layout: Layout
  killzones: readonly { name: string; from: number; to: number }[]
  maxPins: number
  /** pivot keys not to draw (the phone layout leaves out R2/S2) */
  skipPivots?: readonly string[]
}

export interface Rect { y: number; h: number }
export interface Pin { x: number; y: number; up: boolean }

export interface ChartGeom {
  X: (i: number) => number
  Y: (p: number) => number
  f: number[]
  s: number[]
  lo: number
  hi: number
  layout: Layout
  kz: string; kzRib: string; kzLabel: { show: boolean; x: number; label: string }
  grid: string; gridLabels: { y: number; label: string }[]; timeLabels: { x: number; label: string }[]
  wickUp: string; wickDn: string; bodyUp: string; bodyDn: string
  upCloud: string; dnCloud: string; fast: string; slow: string
  /** current period's pivot lines, and earlier periods' (drawn fainter) */
  piv: string; pivPast: string; pivLevels: { key: string; price: number }[]
  /** on-chart labels for the current period, e.g. "R1 3,680.0" */
  pivTags: { key: string; x: number; y: number; label: string }[]
  res: Rect; sup: Rect; zoneTags: { y: number; label: string }[]
  tpLine: string; slLine: string; tpZone: Rect; slZone: Rect; planX: number; planW: number
  cone: string; proj: string; priceLine: string
  pins: Pin[]
  dot: { x: number; y: number }
  projLabel: { x: number; y: number; text: string }
}

export function timeLabel(sec: number, tf: Tf): string {
  const d = new Date(sec * 1000)
  if (tf === '4h') return DAYS[d.getUTCDay()] + ' ' + d.getUTCDate()
  return DAYS[d.getUTCDay()] + ' ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0')
}

export function kzShort(name: string): string {
  return (name === 'New York' ? 'NY' : name.toUpperCase()) + ' KILLZONE'
}

/** Push tags down so each sits at least `minGap` % below the one above it. */
export function placePills<T extends { y: number }>(items: T[], minGap: number): T[] {
  const out = items.map(it => ({ ...it })).sort((a, b) => a.y - b.y)
  for (let i = 1; i < out.length; i++) if (out[i].y - out[i - 1].y < minGap) out[i].y = out[i - 1].y + minGap
  return out
}

/** Trend flips closer than `minGap` candles collide on screen: keep only the later one. */
export function thinCrosses<T extends { j: number }>(crosses: T[], minGap: number): T[] {
  const out: T[] = []
  for (const c of crosses) {
    if (out.length && c.j - out[out.length - 1].j < minGap) out[out.length - 1] = c
    else out.push(c)
  }
  return out
}

const f2 = (n: number) => n.toFixed(2)

export function buildChart(inp: ChartInput): ChartGeom {
  const { candles: cs, price, tf, pivotSegs, zone, plan, verdict, layout, killzones, maxPins } = inp
  const cur = pivotSegs.length ? pivotSegs[pivotSegs.length - 1] : null
  const { PR, PE } = layout
  const n = cs.length, i = n - 1
  const cl = cs.map(k => k.c), f = ema(cl, FAST), s = ema(cl, SLOW)
  const vol = volatility(cs), band = zone.band

  /* The path follows the recent slope but never points against the verdict: a pause inside an
     up trend draws flat, not down (that would contradict the headline). */
  const rg = regress(cl.slice(-20)), steps = 12
  const slope = verdict === 'up' ? Math.max(0, rg.b) : verdict === 'down' ? Math.min(0, rg.b) : 0
  const projEnd = price + slope * steps, coneW = rg.sd * 1.2 + vol * 1.1

  let lo = Infinity, hi = -Infinity
  cs.forEach(c => { lo = Math.min(lo, c.l); hi = Math.max(hi, c.h) })
  const span = hi - lo || vol
  const extra: number[] = [projEnd + coneW, projEnd - coneW]
  if (plan) extra.push(plan.tp, plan.sl)
  if (zone.res != null) extra.push(zone.res + band)
  if (zone.sup != null) extra.push(zone.sup - band)
  if (cur) [cur.P, cur.R1, cur.S1].forEach(p => { if (p > lo - span * 0.35 && p < hi + span * 0.35) extra.push(p) })
  extra.forEach(x => { lo = Math.min(lo, x); hi = Math.max(hi, x) })
  const pad = (hi - lo) * 0.06
  lo -= pad; hi += pad

  const Y = (p: number) => PB - ((p - lo) / (hi - lo)) * (PB - PT)
  const slot = (PR - PL) / Math.max(n, 1)
  const X = (j: number) => PL + (j + 0.5) * slot
  const bw = slot * 0.62
  const pcx = (x: number) => (x / VW) * 100
  const pcy = (y: number) => (y / VH) * 100

  let wu = '', wd = '', bu = '', bd = ''
  cs.forEach((c, j) => {
    const x = X(j), top = Y(Math.max(c.o, c.c)), ht = Math.max(1.2, Math.abs(Y(c.o) - Y(c.c)))
    const w = 'M' + f2(x) + ' ' + f2(Y(c.h)) + 'V' + f2(Y(c.l))
    const b = 'M' + f2(x - bw / 2) + ' ' + f2(top) + 'h' + f2(bw) + 'v' + f2(ht) + 'h' + f2(-bw) + 'Z'
    if (c.c >= c.o) { wu += w; bu += b } else { wd += w; bd += b }
  })

  const from = Math.min(4, Math.max(0, n - 1))
  const line = (arr: number[]) => {
    let d = ''
    for (let j = from; j < n; j++) d += (j === from ? 'M' : 'L') + f2(X(j)) + ' ' + f2(Y(arr[j]))
    return d
  }

  let upC = '', dnC = '', runStart = from
  for (let j = from; j <= n && n > 0; j++) {
    const prev = f[runStart] >= s[runStart]
    if (j === n || (f[j] >= s[j]) !== prev) {
      const end = Math.min(j, n - 1)
      let poly = ''
      for (let q = runStart; q <= end; q++) poly += (q === runStart ? 'M' : 'L') + f2(X(q)) + ' ' + f2(Y(f[q]))
      for (let q = end; q >= runStart; q--) poly += 'L' + f2(X(q)) + ' ' + f2(Y(s[q]))
      poly += 'Z'
      if (prev) upC += poly; else dnC += poly
      runStart = j
    }
  }

  const crosses: { j: number; up: boolean }[] = []
  for (let j = SLOW; j < n; j++) {
    const a = f[j] >= s[j], b = f[j - 1] >= s[j - 1]
    if (a !== b) crosses.push({ j, up: a })
  }
  const pins: Pin[] = thinCrosses(crosses, 6).slice(-maxPins).map(({ j, up }) =>
    up ? { x: pcx(X(j)), y: pcy(Y(cs[j].l) + 12), up } : { x: pcx(X(j)), y: pcy(Y(cs[j].h) - 12), up })

  const KEYS = ['R2', 'R1', 'P', 'S1', 'S2'] as const
  const keep = (k: string) => !inp.skipPivots?.includes(k)
  let piv = '', pivPast = ''
  let pivLevels: { key: string; price: number }[] = []
  const pivTags: { key: string; x: number; y: number; label: string }[] = []
  const t0 = n ? cs[0].time : 0, tN = n ? cs[n - 1].time : 0
  pivotSegs.forEach((sg, si) => {
    if (!n || sg.to <= t0 || sg.from > tN) return
    const isCur = si === pivotSegs.length - 1
    const a = cs.findIndex(c => c.time >= sg.from)
    let b = -1
    for (let j = n - 1; j >= 0; j--) if (cs[j].time < sg.to) { b = j; break }
    if (a < 0 || b < a) return
    const x1 = a === 0 ? PL : X(a) - slot / 2
    const x2 = isCur ? PE : X(b) + slot / 2
    const lv = KEYS.map(k => ({ key: k, price: sg[k] })).filter(p => keep(p.key) && p.price > lo && p.price < hi)
    const d = lv.map(p => 'M' + f2(x1) + ' ' + f2(Y(p.price)) + 'H' + f2(x2)).join('')
    if (isCur) {
      piv = d
      pivLevels = lv
      lv.forEach(p => pivTags.push({ key: p.key, x: pcx(x1), y: pcy(Y(p.price)),
        label: p.key + ' ' + p.price.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }))
    } else pivPast += d
  })

  const gridStep = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100].find(m => (hi - lo) / m <= 7) ?? 100
  let grid = ''
  const gridLabels: { y: number; label: string }[] = []
  for (let g = Math.ceil(lo / gridStep) * gridStep; g < hi; g += gridStep) {
    const gy = Y(g)
    if (gy > PT - 4 && gy < PB + 2) {
      grid += 'M' + PL + ' ' + f2(gy) + 'H' + PE
      gridLabels.push({ y: pcy(gy), label: g.toLocaleString('en-US', { maximumFractionDigits: gridStep < 1 ? 1 : 0 }) })
    }
  }

  let kz = '', kzRib = ''
  let kzLabel = { show: false, x: 0, label: '' }
  if (tf !== '4h') {
    const runs = killzoneRuns(cs, killzones)
    runs.forEach((r, idx) => {
      const xa = X(r.a) - slot / 2, xb = X(r.b) + slot / 2
      kzRib += 'M' + f2(xa) + ' ' + (PB - 5) + 'H' + f2(xb) + 'V' + PB + 'H' + f2(xa) + 'Z'
      if (idx === runs.length - 1) {
        kz = 'M' + f2(xa) + ' ' + PT + 'H' + f2(xb) + 'V' + PB + 'H' + f2(xa) + 'Z'
        kzLabel = { show: true, x: pcx(xa + 4), label: kzShort(r.name) }
      }
    })
  }

  const timeLabels: { x: number; label: string }[] = []
  const every = Math.max(1, Math.round(n / (layout === DESKTOP ? 5 : 3)))
  for (let j = Math.round(every / 2); j < n - 2; j += every) timeLabels.push({ x: pcx(X(j)), label: timeLabel(cs[j].time, tf) })

  const x0 = n ? X(i) : PL
  let coneU = '', coneL = '', proj = 'M' + f2(x0) + ' ' + f2(Y(price))
  for (let q = 0; q <= steps; q++) {
    const xx = x0 + ((PE - 8 - x0) * q) / steps, mid = price + slope * q, w2 = coneW * Math.sqrt(q / steps)
    proj += 'L' + f2(xx) + ' ' + f2(Y(mid))
    coneU += (q === 0 ? 'M' : 'L') + f2(xx) + ' ' + f2(Y(mid + w2))
    coneL = 'L' + f2(xx) + ' ' + f2(Y(mid - w2)) + coneL
  }

  const zoneRect = (lv: number | null): Rect =>
    lv == null ? { y: -50, h: 0 } : { y: Y(lv + band / 2), h: Math.max(2, Y(lv - band / 2) - Y(lv + band / 2)) }
  const zoneTags: { y: number; label: string }[] = []
  if (zone.res != null) zoneTags.push({ y: pcy(Y(zone.res)), label: zone.resN > 1 ? 'Ceiling · sellers turned price down ' + zone.resN + '×' : 'Ceiling · sellers turned price down here' })
  if (zone.sup != null) zoneTags.push({ y: pcy(Y(zone.sup)), label: zone.supN > 1 ? 'Floor · buyers lifted price ' + zone.supN + '×' : 'Floor · buyers lifted price here' })

  const box = (to: number): Rect => ({ y: Math.min(Y(to), Y(price)), h: Math.abs(Y(to) - Y(price)) })

  return {
    X, Y, f, s, lo, hi, layout,
    kz, kzRib, kzLabel, grid, gridLabels, timeLabels,
    wickUp: wu, wickDn: wd, bodyUp: bu, bodyDn: bd, upCloud: upC, dnCloud: dnC,
    fast: line(f), slow: line(s),
    piv, pivPast, pivLevels, pivTags,
    res: zoneRect(zone.res), sup: zoneRect(zone.sup), zoneTags,
    tpLine: plan ? 'M' + f2(x0) + ' ' + f2(Y(plan.tp)) + 'H' + PE : '',
    slLine: plan ? 'M' + f2(x0) + ' ' + f2(Y(plan.sl)) + 'H' + PE : '',
    tpZone: plan ? box(plan.tp) : { y: -50, h: 0 },
    slZone: plan ? box(plan.sl) : { y: -50, h: 0 },
    planX: x0, planW: PE - x0,
    cone: coneU + coneL + 'Z', proj, priceLine: 'M' + PL + ' ' + f2(Y(price)) + 'H' + PE,
    pins,
    dot: { x: pcx(x0), y: pcy(Y(price)) },
    projLabel: {
      x: pcx(x0 + (PE - x0) * (layout === DESKTOP ? 0.62 : 0.55)),
      y: pcy(Math.min(Y(projEnd + coneW * 0.8), Y(price)) - 6),
      text: verdict === 'side' ? (layout === DESKTOP ? 'Range if nothing breaks' : 'Range') : layout === DESKTOP ? 'If the trend holds' : 'If it holds',
    },
  }
}
