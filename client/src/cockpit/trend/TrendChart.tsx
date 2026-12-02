import { useState, type MouseEvent } from 'react'
import { PL, VH, VW, timeLabel, type ChartGeom, type Tf } from './geometry'
import type { Candle, Verdict } from './math'
import { COLORS, fmt } from './theme'

export type LayerKey = 'cloud' | 'piv' | 'sr' | 'plan' | 'path'

export interface PillView {
  key: string
  name: string
  price: string
  y: number
  bg: string
  fg: string
  aria: string
}

interface Props {
  geom: ChartGeom
  candles: Candle[]
  tf: Tf
  verdict: Verdict
  layers: Record<LayerKey, boolean>
  pills: PillView[]
  selected: string
  onPick: (key: string) => void
  /** 'rtc-sweep-a' | 'rtc-sweep-b' — alternated on timeframe change to replay the paint-in */
  sweep: string
  phone: boolean
}

const off = (on: boolean) => (on ? 'on' : 'off')
const VCOL: Record<Verdict, string> = { up: COLORS.up, down: COLORS.dn, side: COLORS.gold }
const CONE: Record<Verdict, string> = { up: 'rgba(46,230,166,0.10)', down: 'rgba(255,92,108,0.10)', side: 'rgba(245,185,68,0.09)' }

export function TrendChart({ geom: g, candles, tf, verdict, layers, pills, selected, onPick, sweep, phone }: Props) {
  const [hover, setHover] = useState(-1)
  const col = VCOL[verdict]
  const n = candles.length
  const PE = g.layout.PE, PR = g.layout.PR
  const overlayW = (PE / VW) * 100

  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const xv = ((e.clientX - r.left) / r.width) * PE
    const idx = Math.max(0, Math.min(n - 1, Math.round((xv - PL) / ((PR - PL) / n) - 0.5)))
    if (idx !== hover) setHover(idx)
  }

  let tip = null
  if (!phone && hover >= 0 && hover < n) {
    const c = candles[hover], f = g.f[hover], s = g.s[hover]
    const hu = f >= s
    const hv: Verdict = hover < 21 ? 'side' : c.c > Math.max(f, s) && hu ? 'up' : c.c < Math.min(f, s) && !hu ? 'down' : 'side'
    const hx = (g.X(hover) / VW) * 100
    tip = {
      x: hx, y: (g.Y(c.c) / VH) * 100, boxX: hx > 50 ? hx - 27 : hx + 2, c, color: VCOL[hv],
      text: hv === 'up' ? 'Up trend: price above the cloud' : hv === 'down' ? 'Down trend: price below the cloud' : 'No clear trend: price inside the cloud',
    }
  }

  return (
    <div className={'rtc-chart ' + sweep}>
      <svg viewBox={`0 0 ${VW} ${VH}`} preserveAspectRatio="none" role="img"
           aria-label={`Gold ${tf} candle chart with trend cloud, pivots, floors and ceilings, and plan levels`}>
        <path d={g.kz} fill="rgba(245,185,68,0.06)" />
        <path d={g.grid} stroke="#161C25" strokeWidth={1} fill="none" vectorEffect="non-scaling-stroke" />
        <path d={g.kzRib} fill="rgba(245,185,68,0.55)" />
        <g className={'rtc-layer ' + off(layers.sr)}>
          <g className="rtc-lv">
            {g.res.h > 0 && <rect x={8} y={g.res.y} width={PE - 8} height={g.res.h} fill="rgba(245,185,68,0.09)" stroke="rgba(245,185,68,0.45)" strokeWidth={1} strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />}
            {g.sup.h > 0 && <rect x={8} y={g.sup.y} width={PE - 8} height={g.sup.h} fill="rgba(245,185,68,0.09)" stroke="rgba(245,185,68,0.45)" strokeWidth={1} strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />}
          </g>
        </g>
        <g className={'rtc-layer ' + off(layers.plan)}>
          <g className="rtc-lv2">
            {g.tpZone.h > 0 && <rect x={g.planX} y={g.tpZone.y} width={g.planW} height={g.tpZone.h} fill="rgba(46,230,166,0.07)" />}
            {g.slZone.h > 0 && <rect x={g.planX} y={g.slZone.y} width={g.planW} height={g.slZone.h} fill="rgba(255,92,108,0.10)" />}
            <path d={g.tpLine} stroke={COLORS.up} strokeWidth={1.5} strokeDasharray="7 5" fill="none" vectorEffect="non-scaling-stroke" />
            <path d={g.slLine} stroke={COLORS.dn} strokeWidth={1.5} strokeDasharray="7 5" fill="none" vectorEffect="non-scaling-stroke" />
          </g>
        </g>
        <g className={'rtc-layer ' + off(layers.cloud)}>
          <g className="rtc-cloud">
            <path d={g.upCloud} fill={phone ? 'rgba(46,230,166,0.22)' : 'rgba(46,230,166,0.20)'} />
            <path d={g.dnCloud} fill={phone ? 'rgba(255,92,108,0.22)' : 'rgba(255,92,108,0.20)'} />
          </g>
          <path className="rtc-draw" pathLength={1} d={g.slow} stroke="#7D8899" strokeWidth={phone ? 2.2 : 1.4} fill="none" />
          <path className="rtc-draw" pathLength={1} d={g.fast} stroke="#E6ECF5" strokeWidth={phone ? 2.8 : 1.8} fill="none" />
        </g>
        <g className={'rtc-layer ' + off(layers.piv)}>
          <path className="rtc-lv" d={g.pivPast} stroke={COLORS.piv} strokeWidth={1} strokeDasharray="3 4" opacity={0.38} fill="none" vectorEffect="non-scaling-stroke" />
          <path className="rtc-lv" d={g.piv} stroke={COLORS.piv} strokeWidth={phone ? 1.2 : 1.5} strokeDasharray="5 4" opacity={0.95} fill="none" vectorEffect="non-scaling-stroke" />
        </g>
        <g className="rtc-candles">
          <path d={g.wickUp} stroke={COLORS.up} strokeWidth={1} fill="none" vectorEffect="non-scaling-stroke" />
          <path d={g.wickDn} stroke={COLORS.dn} strokeWidth={1} fill="none" vectorEffect="non-scaling-stroke" />
          <path d={g.bodyUp} fill={COLORS.up} />
          <path d={g.bodyDn} fill={COLORS.dn} />
        </g>
        <g className={'rtc-layer ' + off(layers.path)}>
          <g className="rtc-lv2">
            <path d={g.cone} fill={CONE[verdict]} />
            <path d={g.proj} stroke={col} strokeWidth={2} strokeDasharray={phone ? '2 5' : '2 6'} strokeLinecap="round" fill="none" vectorEffect="non-scaling-stroke" />
          </g>
        </g>
        <path d={g.priceLine} stroke={col} strokeWidth={1} strokeDasharray="2 3" fill="none" opacity={0.7} vectorEffect="non-scaling-stroke" />
      </svg>

      {!phone && g.kzLabel.show && (
        <div className="rtc-abs rtc-kzlabel" style={{ left: g.kzLabel.x + '%' }}><i />{g.kzLabel.label}</div>
      )}
      {!phone && g.gridLabels.map(l => (
        <div key={l.label} className="rtc-abs rtc-gridlabel" style={{ top: l.y + '%' }}>{l.label}</div>
      ))}
      {g.timeLabels.map(l => (
        <div key={l.label + l.x} className="rtc-abs rtc-timelabel" style={{ left: l.x + '%' }}>{l.label}</div>
      ))}
      {!phone && (
        <div className={'rtc-layer ' + off(layers.sr)}>
          {g.zoneTags.map(z => (
            <div key={z.label} className="rtc-abs rtc-zonetag rtc-lv" style={{ top: z.y + '%' }}>{z.label}</div>
          ))}
        </div>
      )}
      <div className={'rtc-layer ' + off(layers.piv)}>
        {g.pivTags.map(t => (
          <div key={t.key} className="rtc-abs rtc-pivtag rtc-lv" style={{ left: t.x + '%', top: t.y + '%' }}>{t.label}</div>
        ))}
      </div>
      <div className={'rtc-layer ' + off(layers.cloud)}>
        {g.pins.map(p => (
          <div key={p.x} className={'rtc-abs rtc-pin rtc-lv2' + (p.up ? '' : ' down')}
               style={{ left: p.x + '%', top: p.y + '%', background: p.up ? COLORS.up : COLORS.dn,
                        boxShadow: phone ? undefined : `0 6px 18px ${p.up ? 'rgba(46,230,166,.35)' : 'rgba(255,92,108,.35)'}` }}>
            {p.up ? (phone ? '▲ Trend up' : '▲ Trend turned up') : phone ? '▼ Trend down' : '▼ Trend turned down'}
          </div>
        ))}
      </div>
      <div className={'rtc-layer ' + off(layers.path)}>
        <div className="rtc-abs rtc-projlabel rtc-lv2" style={{ left: g.projLabel.x + '%', top: g.projLabel.y + '%', color: col }}>
          {g.projLabel.text}
        </div>
      </div>

      {!phone && (
        <div className="rtc-abs rtc-hoverzone" style={{ width: overlayW + '%' }} onMouseMove={onMove} onMouseLeave={() => setHover(-1)} />
      )}
      {tip && (
        <>
          <div className="rtc-abs rtc-vline" style={{ left: tip.x + '%' }} />
          <div className="rtc-abs rtc-hline" style={{ right: 100 - overlayW + '%', top: tip.y + '%' }} />
          <div className="rtc-abs rtc-tip" style={{ left: tip.boxX + '%' }}>
            <div className="rtc-tip-t">{timeLabel(tip.c.time, '1h')}</div>
            <div className="rtc-tip-c">{fmt(tip.c.c, 2)}</div>
            <div className="rtc-tip-o">O {fmt(tip.c.o, 1)} · H {fmt(tip.c.h, 1)} · L {fmt(tip.c.l, 1)}</div>
            <div className="rtc-tip-v" style={{ color: tip.color }}><i style={{ background: tip.color }} />{tip.text}</div>
          </div>
        </>
      )}

      <div className={'rtc-abs rtc-livedot rtc-dot-' + verdict} style={{ left: g.dot.x + '%', top: g.dot.y + '%', background: col }} />

      {pills.map(p => (
        <button type="button" key={p.key} className={'rtc-pill' + (p.key === selected ? ' sel' : '')} aria-label={p.aria}
                onClick={() => onPick(p.key)} style={{ top: p.y + '%', background: p.bg, color: p.fg }}>
          <span>{p.name}</span><span style={{ opacity: 0.9 }}>{p.price}</span>
        </button>
      ))}
    </div>
  )
}
