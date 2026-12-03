/* RYSE embed: the gold trend chart page. Markup, copy and behaviour follow the
   approved design (docs/superpowers/specs/2026-12-02-ryse-trend-chart/). */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { KILLZONES, killzoneAt, type SignalPayload } from '../lib/model'
import { buildChart, DESKTOP, PHONE, placePills, timeLabel, VH, type Tf } from './geometry'
import {
  isSpotFresh, lastCross, marketClosed, nextLevels, planFor, strength, verdictOf, volatility, zones,
  pivotSegments, type Candle, type Verdict,
} from './math'
import { COLORS, fmt, pct } from './theme'
import { TrendChart, type LayerKey, type PillView } from './TrendChart'
import { useTrendData } from './useTrendData'
import { frameHeightMessage } from './flag'
import './trend.css'

const TRADE_URL = (import.meta.env.VITE_RYSE_TRADE_URL as string | undefined) || 'https://secure.vantagemarkets.com/login'
const TF_LABEL: Record<Tf, string> = { '15m': '15m', '1h': '1H', '4h': '4H' }
const LAYERS: { key: LayerKey; label: string }[] = [
  { key: 'cloud', label: 'Trend cloud' }, { key: 'piv', label: 'Pivots' }, { key: 'sr', label: 'Floors & ceilings' },
  { key: 'plan', label: 'TP / SL' }, { key: 'path', label: 'Trend path' },
]
const PHONE_LAYERS: LayerKey[] = ['cloud', 'sr', 'piv', 'plan', 'path']
const VCOL: Record<Verdict, string> = { up: COLORS.up, down: COLORS.dn, side: COLORS.gold }
const SOFT: Record<Verdict, string> = { up: 'rgba(46,230,166,.12)', down: 'rgba(255,92,108,.12)', side: 'rgba(245,185,68,.12)' }
const LINE: Record<Verdict, string> = { up: 'rgba(46,230,166,.35)', down: 'rgba(255,92,108,.35)', side: 'rgba(245,185,68,.35)' }
const GLOW: Record<Verdict, string> = { up: 'rgba(46,230,166,.22)', down: 'rgba(255,92,108,.22)', side: 'rgba(245,185,68,.2)' }
const SPLIT = 'linear-gradient(90deg,#2EE6A6 50%,#FF5C6C 50%)'

interface Item { key: string; name: string; price: number; bg: string; fg: string; color: string }

const mins = (m: number) => (m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm')
const kzShortName = (name: string) => (name === 'New York' ? 'NY' : name.toUpperCase())

export function TrendView({ signal, online }: { signal: SignalPayload; online: boolean; lastOk: number }) {
  const { candles, failed, spot, spotOk } = useTrendData()
  const root = useRef<HTMLDivElement>(null)
  const [phone, setPhone] = useState(false)
  const [tf, setTf] = useState<Tf>('1h')
  const [gen, setGen] = useState(0)
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({ cloud: true, piv: true, sr: true, plan: true, path: true })
  const [explain, setExplain] = useState('NOW')
  const [now, setNow] = useState(() => Date.now())

  useLayoutEffect(() => {
    document.documentElement.classList.add('rtc-page')
    const el = root.current
    if (!el) return
    let lastH = 0
    const ro = new ResizeObserver(() => {
      setPhone(el.clientWidth <= 640)
      // inside RYSE: report our height so the frame fits the whole page (no inner scrolling)
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (window.parent !== window && Math.abs(h - lastH) > 2) {
        lastH = h
        window.parent.postMessage(frameHeightMessage(h), '*')
      }
    })
    ro.observe(el)
    return () => { ro.disconnect(); document.documentElement.classList.remove('rtc-page') }
  }, [])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t) }, [])

  /* price flash: compare each new spot with the previous one */
  const prevPrice = useRef<number | null>(null)
  const [flash, setFlash] = useState({ dir: 'up', n: 0 })
  useEffect(() => {
    if (!spot) return
    const p = prevPrice.current
    prevPrice.current = spot.price
    if (p != null && p !== spot.price && !marketClosed(new Date())) setFlash(f => ({ dir: spot.price > p ? 'up' : 'dn', n: f.n + 1 }))
  }, [spot])

  const v = useMemo(() => {
    const raw = candles[tf]
    if (!raw || !raw.length) return null
    const price = spot?.price ?? raw[raw.length - 1].c
    const last = raw[raw.length - 1]
    const adjusted: Candle[] = [...raw.slice(0, -1), { ...last, c: price, h: Math.max(last.h, price), l: Math.min(last.l, price) }]
    const series = adjusted.slice(-(phone ? 48 : 80))
    const enough = series.length >= 22
    const verdict: Verdict = enough ? verdictOf(series) : 'side'
    const vol = volatility(series)
    const zone = zones(series, price)
    /* pivots as steps: each day's on 15m/1H, each week's on 4H (like TradingView's Pivot Points Standard) */
    const pivotSegs = candles['1h'] ? pivotSegments(candles['1h'], tf === '4h' ? 'week' : 'day') : []
    const pivots = pivotSegs.length ? pivotSegs[pivotSegs.length - 1] : null
    const pf = planFor({ bias: signal.bias, gold: signal.gold, tp: signal.keyLevels.tp, sl: signal.keyLevels.sl }, verdict, price)
    const plan = pf.plan
    const geom = buildChart({
      candles: series, price, tf, pivotSegs, zone, plan, verdict,
      layout: phone ? PHONE : DESKTOP, killzones: KILLZONES, maxPins: phone ? 1 : 3,
      skipPivots: phone ? ['R2', 'S2'] : [],
    })
    return { price, series, enough, verdict, vol, zone, pivots, plan, pf, geom, str: strength(series, verdict) }
  }, [candles, tf, spot, phone, now, signal])

  const closed = marketClosed(new Date(now))
  const kz = killzoneAt(new Date(now))
  const kzPct = kz.live ? Math.round(((new Date(now).getUTCHours() + new Date(now).getUTCMinutes() / 60 - kz.live.from) / (kz.live.to - kz.live.from)) * 100) : 0

  const pickTf = (t: Tf) => { if (t !== tf) { setTf(t); setGen(g => g + 1) } }
  const toggle = (k: LayerKey) => setLayers(l => ({ ...l, [k]: !l[k] }))

  const tfButtons = (['15m', '1h', '4h'] as Tf[]).map(t => (
    <button type="button" key={t} className={'rtc-seg' + (t === tf ? ' on' : '')} aria-pressed={t === tf} onClick={() => pickTf(t)}>{TF_LABEL[t]}</button>
  ))

  /* No candles for this timeframe yet: keep the page frame and the timeframe buttons so the
     member can switch, and say plainly whether it is still loading or unavailable. */
  if (!v) {
    return (
      <div ref={root} className={'rtc' + (phone ? ' phone' : '')}>
        <div className="rtc-wrap">
          <header className="rtc-head"><div className="rtc-brand"><b>KILL</b>ZONE</div></header>
          <section className="rtc-chartcard">
            <div className="rtc-toolbar"><div className="rtc-toolbar-l">{!phone && <b>Gold chart</b>}
              <div className="rtc-segs" role="group" aria-label="Timeframe">{tfButtons}</div></div></div>
            <div className="rtc-chart" style={{ height: phone ? 320 : 470 }}>
              <div className="rtc-empty">{failed[tf]
                ? `The ${TF_LABEL[tf]} gold candles are not available right now. Try another timeframe, or wait a minute.`
                : 'Loading live gold candles…'}</div>
            </div>
          </section>
        </div>
      </div>
    )
  }

  const { price, series, enough, verdict, zone, pivots, plan, pf, geom } = v
  const col = VCOL[verdict]
  const since = timeLabel(series[lastCross(series)]?.time ?? series[0].time, tf === '4h' ? '1h' : tf)

  /* levels for the ceiling/floor read-out, the tags and the ladder (phone leaves out R2/S2) */
  const piv = geom.pivLevels.filter(p => !phone || (p.key !== 'R2' && p.key !== 'S2'))
  const lv = [...piv, ...(zone.res != null ? [{ key: 'RES', price: zone.res }] : []), ...(zone.sup != null ? [{ key: 'SUP', price: zone.sup }] : [])]
  const nx = nextLevels(lv, price, v.vol * 0.5)
  const ceil = nx.up?.price ?? null, floor = nx.dn?.price ?? null

  let sentence: string
  if (!enough) sentence = `Not enough ${TF_LABEL[tf]} data yet to read the trend. Try another timeframe.`
  else if (phone) sentence = verdict === 'up' ? `Above the green cloud. Buyers in control since ${since}. ` + (ceil != null ? `Next ceiling ${fmt(ceil, 1)}.` : 'Fresh highs, no ceiling near.')
    : verdict === 'down' ? `Below the red cloud. Sellers in control since ${since}. ` + (floor != null ? `Next floor ${fmt(floor, 1)}.` : 'Fresh lows, no floor near.')
    : `Stuck inside the cloud. Wait for a break above ${fmt(ceil ?? price + v.vol * 3, 1)} or below ${fmt(floor ?? price - v.vol * 3, 1)}.`
  else sentence = verdict === 'up' ? `Price is above the green trend cloud. Buyers have been in control since ${since}. ` + (ceil != null ? `The next ceiling is ${fmt(ceil, 1)}.` : 'Gold is at fresh highs, with no ceiling nearby.')
    : verdict === 'down' ? `Price is below the red trend cloud. Sellers have been in control since ${since}. ` + (floor != null ? `The next floor is ${fmt(floor, 1)}.` : 'Gold is at fresh lows, with no floor nearby.')
    : `Price is stuck inside the trend cloud, with no clear direction. Wait for a break above ${fmt(ceil ?? geom.hi, 1)} or below ${fmt(floor ?? geom.lo, 1)}.`

  /* a small trend tag replaces the big headline (client, 2026-12-03) */
  const trendTag = (
    <span className="rtc-trendtag" style={{ color: col, background: SOFT[verdict], borderColor: LINE[verdict] }}>
      {verdict === 'up' ? '▲ Uptrend' : verdict === 'down' ? '▼ Downtrend' : '► Sideways'}
    </span>
  )
  const strengthWord = v.str >= 70 ? 'Strong' : v.str >= 45 ? 'Steady' : 'Weak'
  const agree = (['15m', '1h', '4h'] as Tf[]).map(t => {
    const c = candles[t]
    const a: Verdict | null = c && c.length ? verdictOf(c.slice(-80)) : null
    return { id: TF_LABEL[t], word: a === 'up' ? 'up' : a === 'down' ? 'down' : a ? 'flat' : '…', color: a ? VCOL[a] : '#3A4352', same: a === verdict }
  })
  const nAgree = agree.filter(a => a.same).length

  /* tags + ladder items */
  const items: Item[] = []
  if (layers.piv) piv.forEach(p => items.push({ key: p.key, name: p.key === 'P' ? 'Pivot' : p.key, price: p.price, bg: '#18223A', fg: '#B9CCFF', color: COLORS.piv }))
  if (layers.sr && zone.res != null) items.push({ key: 'RES', name: 'Ceiling', price: zone.res, bg: '#2B2414', fg: '#F7CB72', color: COLORS.gold })
  if (layers.sr && zone.sup != null) items.push({ key: 'SUP', name: 'Floor', price: zone.sup, bg: '#2B2414', fg: '#F7CB72', color: COLORS.gold })
  if (layers.plan && plan) {
    items.push({ key: 'TP', name: 'TP', price: plan.tp, bg: '#0F2E26', fg: '#7FF2C7', color: COLORS.up })
    items.push({ key: 'SL', name: 'SL', price: plan.sl, bg: '#35181E', fg: '#FF9CA5', color: COLORS.dn })
  }
  items.push({ key: 'NOW', name: 'NOW', price, bg: col, fg: '#07090D', color: col })

  const pills: PillView[] = placePills(items.map(it => ({ ...it, y: (geom.Y(it.price) / VH) * 100 })), phone ? 7 : 5.6).map(it => ({
    key: it.key,
    name: phone ? (it.name === 'Pivot' ? 'P' : it.name === 'Ceiling' ? 'CEIL' : it.name === 'Floor' ? 'FLOOR' : it.name) : it.name,
    price: fmt(it.price, it.key === 'NOW' && !phone ? 2 : 1), y: it.y, bg: it.bg, fg: it.fg,
    aria: `${it.name} ${fmt(it.price, 1)}, explain`,
  }))

  const ladder = items.slice().sort((a, b) => b.price - a.price).map(it => {
    const isNow = it.key === 'NOW', d = ((it.price - price) / price) * 100
    const sub = isNow ? '' : it.key === 'TP' || it.key === 'SL' ? (phone ? 'plan' : 'Killzone plan') : it.key === 'RES' || it.key === 'SUP' ? (phone ? 'swing' : 'swing zone') : it.key === 'P' ? (phone ? 'pivot' : 'today’s pivot') : 'pivot ' + it.key
    return {
      key: it.key, sub, isNow, color: it.color,
      name: isNow ? 'Gold now' : it.key === 'TP' ? 'Take profit' : it.key === 'SL' ? 'Stop loss' : it.price > price ? 'Ceiling' : 'Floor',
      price: fmt(it.price, isNow ? 2 : 1), dist: isNow ? 'live' : pct(d), distColor: isNow ? col : d >= 0 ? '#7FF2C7' : '#FF9CA5',
    }
  })

  /* explanations (phone uses the shorter phone copy) */
  const PV: Record<string, number | undefined> = { R1: pivots?.R1, R2: pivots?.R2, S1: pivots?.S1, S2: pivots?.S2 }
  const pivEx = (key: string): [string, string, string] => {
    const p = PV[key] ?? price
    if (phone) {
      if (key === 'R1') return p > price ? ['Ceiling · pivot R1', 'Sits above the price, so it works as a ceiling. Price often slows or turns lower here.', COLORS.piv] : ['Floor · pivot R1', 'Gold broke above this old ceiling, so it now works as a floor. Dips often stop near it.', COLORS.piv]
      return p < price ? ['Floor · pivot S1', 'Sits below the price, so it works as a floor. Dips often slow or bounce here.', COLORS.piv] : ['Ceiling · pivot S1', 'Gold broke below this old floor, so it now works as a ceiling. Rallies often stall near it.', COLORS.piv]
    }
    if (p > price) return ['Ceiling · pivot ' + key, `Pivot ${key} (${fmt(p, 1)}) sits above the price, so it works as a ceiling. Price often slows down or turns lower near here. A clean break above it is a sign of strength.`, COLORS.piv]
    return ['Floor · pivot ' + key, `Pivot ${key} (${fmt(p, 1)}) sits below the price, so it works as a floor` + (key.startsWith('R') ? ': gold broke above this old ceiling, and dips often stop near it now.' : '. Dips often slow down or bounce near here. A clean break below it is a sign of weakness.'), COLORS.piv]
  }
  const EX: Record<string, [string, string, string]> = phone ? {
    NOW: ['Gold now', 'The live gold price, updating every 10 seconds. The pulsing dot shows where it is; the dotted line shows where it goes if the trend holds.', col],
    P: ['Pivot', `This period’s balance price, from ${tf === '4h' ? 'last week’s' : 'the last session’s'} high, low and close. Above it buyers have the edge, below it sellers do.`, COLORS.piv],
    R1: pivEx('R1'), S1: pivEx('S1'),
    RES: ['Ceiling zone', 'Sellers turned gold down from here' + (zone.resN > 1 ? ` ${zone.resN} times` : '') + ' on this chart.', COLORS.gold],
    SUP: ['Floor zone', 'Buyers lifted gold from here' + (zone.supN > 1 ? ` ${zone.supN} times` : '') + ' on this chart.', COLORS.gold],
    TP: ['Take profit', 'Killzone’s target if the trend keeps going.', COLORS.up],
    SL: ['Stop loss', 'Where the trend idea is proven wrong. Getting out here keeps a small loss small.', COLORS.dn],
  } : {
    NOW: ['Gold now', 'The live gold price, updating every 10 seconds. The pulsing dot on the chart shows where it is right now, and the dotted line shows where it goes if the trend holds.', col],
    P: [tf === '4h' ? 'This week’s pivot' : 'Today’s pivot', pivots ? `The balance price for ${tf === '4h' ? 'this week' : 'today'}, worked out from ${tf === '4h' ? 'last week’s' : 'the last session’s'} high (${fmt(pivots.H, 1)}), low (${fmt(pivots.L, 1)}) and close (${fmt(pivots.C, 1)}). Gold is ` + (price > pivots.P ? 'above it, so buyers have the edge.' : 'below it, so sellers have the edge.') : '', COLORS.piv],
    R1: pivEx('R1'), R2: pivEx('R2'), S1: pivEx('S1'), S2: pivEx('S2'),
    RES: ['Ceiling zone', 'Sellers turned gold back down from this area' + (zone.resN > 1 ? ` ${zone.resN} times` : '') + ' on this chart. Expect a fight here before price can go higher.', COLORS.gold],
    SUP: ['Floor zone', 'Buyers stepped in and lifted gold from this area' + (zone.supN > 1 ? ` ${zone.supN} times` : '') + ' on this chart. Expect support here if price dips.', COLORS.gold],
    TP: ['Take profit', 'Killzone’s target if the trend keeps going. Many traders close part or all of a trade here.', COLORS.up],
    SL: ['Stop loss', 'The level where the trend idea is proven wrong. Getting out here keeps a small loss small.', COLORS.dn],
  }
  const ex = (items.some(i => i.key === explain) && EX[explain]) || EX.NOW

  const waitText =
    pf.reason === 'neutral' ? 'Killzone’s signal is neutral right now, so there is no plan. Wait for a clear signal.'
    : pf.reason === 'side' ? (phone ? 'No plan while gold moves sideways. Plan levels come back when price breaks out of the cloud.'
                                    : 'No plan while gold moves sideways. Killzone shows plan levels again when price breaks out of the cloud.')
    : pf.reason === 'disagree' ? `Killzone’s signal points ${pf.dir === 'up' ? 'up' : 'down'}, but the ${TF_LABEL[tf]} trend is ${verdict === 'up' ? 'up' : 'down'}. Wait until they agree.`
    : 'Gold has already moved past Killzone’s plan levels. Wait for the next signal.'
  const rr = plan ? (Math.abs(plan.tp - price) / Math.abs(plan.sl - price)).toFixed(1) + ' : 1' : ''

  const dayAgoT = Math.floor(now / 1000) - 86_400
  const h1 = candles['1h'] ?? []
  const dayAgo = [...h1].reverse().find(c => c.time <= dayAgoT)?.c
  const chg = dayAgo ? ((price - dayAgo) / dayAgo) * 100 : null

  const liveState = closed ? 'closed' : online && spotOk && spot && isSpotFresh(spot.at, now) ? 'live' : 'off'
  const liveText = liveState === 'closed' ? 'MARKET CLOSED' : liveState === 'live' ? 'LIVE' : 'RECONNECTING'
  const flashCls = flash.n ? 'rtc-flash-' + flash.dir + (flash.n % 2 ? 'a' : 'b') : ''
  const sweep = gen % 2 ? 'rtc-sweep-b' : 'rtc-sweep-a'

  const chart = (
    <TrendChart geom={geom} candles={series} tf={tf} verdict={verdict} layers={layers} pills={pills}
                selected={explain} onPick={setExplain} sweep={sweep} phone={phone} />
  )
  const chipFor = (k: LayerKey) => {
    const l = LAYERS.find(x => x.key === k)!
    const sw = k === 'cloud' || k === 'plan' ? SPLIT : k === 'piv' ? COLORS.piv : k === 'sr' ? COLORS.gold : col
    return (
      <button type="button" key={k} className={'rtc-chip' + (layers[k] ? ' on' : '')} aria-pressed={layers[k]} onClick={() => toggle(k)}>
        <i style={{ background: sw }} />{l.label}
      </button>
    )
  }
  const ladderRows = ladder.map(r => (
    <button type="button" key={r.key} className={'rtc-lrow' + (r.key === explain ? ' on' : '') + (r.isNow ? ' now' : '')} onClick={() => setExplain(r.key)}>
      <i style={{ background: r.color, boxShadow: `0 0 ${phone ? 10 : 12}px ${r.isNow ? r.color : 'transparent'}` }} />
      <span className="nm">{r.name} <small>{r.sub}</small></span>
      <span className="pr">{r.price}</span>
      <span className="ds" style={{ color: r.distColor }}>{r.dist}</span>
    </button>
  ))
  const explainCard = (
    <div className="rtc-card rtc-explain rtc-in" style={{ animationDelay: phone ? '.24s' : '.4s' }}>
      <div className="rtc-explain-h"><i style={{ background: ex[2] }} /><h2 className="rtc-h2">{ex[0]}</h2></div>
      <p>{ex[1]}</p>
    </div>
  )
  const tradeLink = (
    <a className="rtc-cta" href={TRADE_URL} target="_blank" rel="noopener noreferrer">
      {phone ? 'Trade gold on Vantage' : 'Trade gold on your Vantage account'}
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="M13 6l6 6-6 6" /></svg>
    </a>
  )
  const meter = (
    <div className="rtc-meter">
      <div className="rtc-meter-row"><span>Trend strength</span><span>{v.str}/100 · {strengthWord}</span></div>
      <div className="rtc-bar"><div className="rtc-meter-fill" style={{ width: Math.max(6, v.str) + '%', background: col, boxShadow: `0 0 ${phone ? 16 : 18}px ${col}` }} /></div>
    </div>
  )
  const agreeChips = (
    <div className="rtc-agree">{agree.map(a => <span key={a.id}><i style={{ background: a.color }} />{a.id} {a.word}</span>)}</div>
  )

  if (phone) {
    return (
      <div ref={root} className="rtc phone">
        <div className="rtc-wrap">
          <header className="rtc-head rtc-in">
            <div className="rtc-brand"><b>KILL</b>ZONE</div>
            <div className="rtc-kzpill">{kz.live ? `${kzShortName(kz.live.name)} killzone · ${mins(kz.mins)} left` : `${kzShortName(kz.next.name)} killzone in ${mins(kz.mins)}`}</div>
          </header>
          <div className="rtc-card rtc-hero rtc-in" style={{ animationDelay: '.08s' }}>
            <div className="rtc-glow" style={{ background: GLOW[verdict] }} />
            <div className="rtc-hero-top">
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="rtc-eyebrow">GOLD · {TF_LABEL[tf]}</span>{trendTag}
              </span>
              <span className={'rtc-smallprice ' + flashCls}>{fmt(price, 2)}</span>
            </div>
            <p className="rtc-lead">{sentence}</p>
            {meter}
            {agreeChips}
          </div>
          <div className="rtc-chartcard rtc-in" style={{ animationDelay: '.16s' }}>
            <div className="rtc-segs" role="group" aria-label="Timeframe">{tfButtons}</div>
            {chart}
            <div className="rtc-chips" role="group" aria-label="Chart layers">{PHONE_LAYERS.map(chipFor)}</div>
            <div className="rtc-caption">Green cloud: up · red cloud: down · gold bands: floors and ceilings · tap a level to learn it.</div>
          </div>
          {explainCard}
          <div className="rtc-card rtc-ladder rtc-in" style={{ animationDelay: '.3s' }}>
            <h2 className="rtc-h2">Price ladder</h2>
            {ladderRows}
          </div>
          <div className="rtc-card rtc-plan rtc-in" style={{ animationDelay: '.36s' }}>
            <h2 className="rtc-h2">Killzone plan levels</h2>
            {plan ? <>
              <div className="rtc-tiles">
                <div className="rtc-tile tp"><div className="k">Take profit</div><div className="v">{fmt(plan.tp, 1)}</div><div className="d">{pct(((plan.tp - price) / price) * 100)}</div></div>
                <div className="rtc-tile sl"><div className="k">Stop loss</div><div className="v">{fmt(plan.sl, 1)}</div><div className="d">{pct(((plan.sl - price) / price) * 100)}</div></div>
              </div>
              <div className="rtc-rr">Reward : risk <span>{rr}</span></div>
              {tradeLink}
            </> : <div className="rtc-wait">{waitText}</div>}
          </div>
          <footer className="rtc-foot">Trend view from past prices (lagging indicators). Analysis, not a trading signal. Trading involves risk.</footer>
        </div>
      </div>
    )
  }

  return (
    <div ref={root} className="rtc">
      <div className="rtc-wrap">
        <header className="rtc-head rtc-in">
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div className="rtc-brand"><b>KILL</b>ZONE</div>
            <div className="rtc-divider" />
            <div className="rtc-sub">Gold trend · XAUUSD</div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            {KILLZONES.map(z => {
              const live = kz.live?.name === z.name
              return (
                <div key={z.name} className={'rtc-kzchip' + (live ? ' live' : '')}>
                  <i />{z.name} {String(z.from).padStart(2, '0')}–{String(z.to).padStart(2, '0')} UTC{live ? ' · live' : ''}
                </div>
              )
            })}
          </div>
        </header>

        <section className="rtc-row">
          <div className="rtc-card rtc-hero rtc-in" style={{ animationDelay: '.08s' }}>
            <div className="rtc-glow" style={{ background: GLOW[verdict] }} />
            <div className="rtc-hero-head">
              <div className="rtc-eyebrow">GOLD · {TF_LABEL[tf]} TREND · RIGHT NOW</div>
              {trendTag}
            </div>
            <p className="rtc-lead">{sentence}</p>
            <div className="rtc-meters">
              {meter}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="rtc-agree-label">{nAgree} of 3 timeframes agree</div>
                {agreeChips}
              </div>
            </div>
          </div>

          <div className="rtc-card rtc-price rtc-in" style={{ animationDelay: '.16s' }}>
            <div className="rtc-price-top">
              <span className="rtc-eyebrow">XAUUSD SPOT</span>
              <span className={'rtc-live ' + liveState}><i className={liveState === 'live' ? 'rtc-dot-up' : ''} />{liveText}</span>
            </div>
            <div className={'rtc-pricebox ' + flashCls}>
              <div className="rtc-bigprice">{fmt(price, 2)}</div>
              {chg != null && (
                <div className="rtc-chg" style={{ color: chg >= 0 ? COLORS.up : COLORS.dn }}>{pct(chg)} <span>in the last 24 hours</span></div>
              )}
            </div>
            <div className="rtc-nxbox">
              <div className="rtc-nx"><span><span style={{ color: '#7FF2C7' }}>▲</span>Next ceiling</span>
                <span>{ceil != null ? fmt(ceil, 1) : 'fresh highs'} {ceil != null && <span style={{ color: '#7FF2C7' }}>{pct(((ceil - price) / price) * 100)}</span>}</span></div>
              <div className="rtc-nx"><span><span style={{ color: '#FF9CA5' }}>▼</span>Next floor</span>
                <span>{floor != null ? fmt(floor, 1) : 'fresh lows'} {floor != null && <span style={{ color: '#FF9CA5' }}>{pct(((floor - price) / price) * 100)}</span>}</span></div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="rtc-kzline">
                <b>{kz.live ? `${kz.live.name} killzone is live` : `Next: ${kz.next.name} killzone`}</b>
                <span>{kz.live ? `${mins(kz.mins)} left` : `opens in ${mins(kz.mins)}`}</span>
              </div>
              <div className="rtc-kzbar"><div className="rtc-meter-fill" style={{ width: kzPct + '%' }} /></div>
              <div className="rtc-note">Killzones are the 3 busiest hours of each session. Gold moves most here.</div>
            </div>
          </div>
        </section>

        <section className="rtc-chartcard rtc-in" style={{ animationDelay: '.24s' }}>
          <div className="rtc-toolbar">
            <div className="rtc-toolbar-l">
              <b>Gold chart</b>
              <div className="rtc-segs" role="group" aria-label="Timeframe">{tfButtons}</div>
            </div>
            <div className="rtc-chips" role="group" aria-label="Chart layers">{LAYERS.map(l => chipFor(l.key))}</div>
          </div>
          {chart}
          <div className="rtc-legend">
            <b>READ IT IN 3 SECONDS</b>
            <span><i style={{ background: 'rgba(46,230,166,.45)' }} />Green cloud: trend is up</span>
            <span><i style={{ background: 'rgba(255,92,108,.45)' }} />Red cloud: trend is down</span>
            <span><i style={{ background: 'rgba(245,185,68,.4)' }} />Gold bands: floors and ceilings</span>
            <span><i style={{ height: 0, borderTop: '2px dashed #6E9BFF', borderRadius: 0 }} />Blue lines: pivot levels, {tf === '4h' ? 'each week' : 'each day'}</span>
            <span><i style={{ height: 4, borderRadius: 2, background: 'rgba(245,185,68,.7)' }} />Gold strip: killzone hours</span>
            <span className="hint">Hover the chart to read any candle.</span>
          </div>
        </section>

        <section className="rtc-row">
          <div className="rtc-card rtc-ladder rtc-in" style={{ animationDelay: '.32s' }}>
            <div className="rtc-ladder-head"><h2 className="rtc-h2">Price ladder</h2><span>Ceilings above, floors below</span></div>
            <div className="rtc-rows">{ladderRows}</div>
          </div>
          <div className="rtc-side">
            {explainCard}
            <div className="rtc-card rtc-plan rtc-in" style={{ animationDelay: '.48s' }}>
              <div className="rtc-plan-head"><h2 className="rtc-h2">Killzone plan levels</h2><span>{TF_LABEL[tf]}</span></div>
              {plan ? <>
                <div className="rtc-tiles">
                  <div className="rtc-tile tp"><div className="k">Take profit</div><div className="v">{fmt(plan.tp, 1)}</div><div className="d">{pct(((plan.tp - price) / price) * 100)}</div></div>
                  <div className="rtc-tile sl"><div className="k">Stop loss</div><div className="v">{fmt(plan.sl, 1)}</div><div className="d">{pct(((plan.sl - price) / price) * 100)}</div></div>
                  <div className="rtc-tile"><div className="k">Reward : risk</div><div className="v">{rr}</div><div className="d txt">{verdict === 'up' ? 'Following the up trend' : 'Following the down trend'}</div></div>
                </div>
                {tradeLink}
              </> : <div className="rtc-wait">{waitText}</div>}
            </div>
          </div>
        </section>

        <footer className="rtc-foot">Killzone reads past prices (lagging indicators: moving averages, pivots and swing levels) to show the trend. The dotted trend path shows where price goes if the trend holds. It is analysis, not a trading signal. Trading involves risk.</footer>
      </div>
    </div>
  )
}
