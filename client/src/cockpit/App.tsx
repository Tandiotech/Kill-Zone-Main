import { useEffect, useRef, useState } from 'react'
import Kit from './lib/kit.js'
import { constellation } from './lib/fx.js'
import * as geo from './lib/geo.js'
import { charts, draw, renderRest, trendOpt } from './lib/charts.js'
import { signOut } from './lib/api'
import { isRyseEmbed } from './lib/embed'
import { useCockpit } from './lib/useCockpit'
import { HUBS, TOUR, sessionLabel, type Model } from './lib/model'
import { TimingBars } from './TimingBars'
import { GoldTvChart, KillzoneReadout, SessionRibbon } from './GoldChart'
import { TrendView } from './trend/TrendView'
import { trendViewRequested } from './trend/flag'

interface Earth { focus: (city: string) => void }

/* A response older than this counts as stale even if no request has failed yet. */
const STALE_MS = 3 * 60_000

/* Zurich (LBMA vault corridor) is not in the shared city table; add it here
   rather than touch another module for one coordinate. */
Object.assign(geo.CITY, { Zurich: [8.54, 47.37] })

export default function App() {
  const { model, online, lastOk } = useCockpit()
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    if (model) return
    const t = setTimeout(() => setSlow(true), 8000)
    return () => clearTimeout(t)
  }, [model])

  if (!model || lastOk === null) {
    return (
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center',
                    textAlign: 'center', letterSpacing: '.2em', color: 'var(--muted)' }}>
        <div>
          <div>{slow && !online ? 'CANNOT REACH THE KILLZONE SERVER — RETRYING' : 'CONNECTING TO KILLZONE…'}</div>
        </div>
      </div>
    )
  }
  /* RYSE staging asks for the beginner gold trend chart with `&view=trend`; RYSE live keeps the cockpit. */
  if (trendViewRequested(window.location.search)) return <TrendView signal={model.signal} online={online} lastOk={lastOk} />
  return <Cockpit model={model} online={online} lastOk={lastOk} />
}

function Cockpit({ model, online, lastOk }: { model: Model; online: boolean; lastOk: number }) {
  const { signal, kpi, drivers, levels, alerts, timing, timingSampledAt } = model
  const ryse = isRyseEmbed()

  const [curLevel, setCurLevel] = useState(-1)
  const [pick, setPick] = useState<{ city: string } | null>(null)
  const [rtHint, setRtHint] = useState(ryse ? 'Tap a level' : 'Click to locate')
  const [clock, setClock] = useState({ t: '', d: '', s: '', now: new Date() })
  const [fresh, setFresh] = useState(true)
  const [tourIdx, setTourIdx] = useState(0)
  const [paused, setPaused] = useState(false)
  const [theme, setTheme] = useState(0)

  const stage = useRef<HTMLDivElement>(null)
  const space = useRef<HTMLDivElement>(null)
  const earthHost = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const earth = useRef<Earth | null>(null)
  const idle = useRef(0)

  /* RYSE embed: gold candles. Standalone Killzone: the 3D earth, loaded a beat
     late so KPIs paint first. Until the globe is ready, focus() is skipped. */
  useEffect(() => {
    constellation(space.current, { count: 90, link: 118, speed: .05, alpha: .5 })
    if (isRyseEmbed()) return
    const t = setTimeout(() => {
      import('./lib/globe.js').then(({ globe }) => globe(earthHost.current, {
        routes: [],
        markers: HUBS,
        onPick: (m: { city: string }) => setPick({ city: m.city }),
      })).then((g: Earth) => { earth.current = g })
    }, 0)
    return () => clearTimeout(t)
  }, [])

  /* ── proportional scaling: change the scale only, never reflow ────────── */
  useEffect(() => {
    const fit = () => {
      const st = stage.current!
      // Phones, small tablets and portrait windows get a natural scrolling layout
      // (see the "compact" block in app.css); the fixed-canvas scaling below is
      // only for landscape screens wide enough to keep its text readable.
      const compact = innerWidth < 1200 || innerHeight > innerWidth
      document.documentElement.classList.toggle('compact', compact)
      if (compact) {
        st.style.width = ''; st.style.height = ''; st.style.transform = ''
        requestAnimationFrame(() => Object.values(charts).forEach((c) => (c as { resize: () => void }).resize()))
        return
      }
      const k = Math.min(innerWidth / 1920, innerHeight / 1080)
      // At this k one axis lands exactly on the design size and the other has slack;
      // the stage takes that slack as extra design units so it covers the viewport.
      // Clamped, because a phone-shaped window would otherwise stretch a 432px rail
      // into a third of a very tall screen — past the clamp we accept a band and
      // centre, which is the honest failure for a screen designed to hang on a wall.
      const W = Math.min(2560, Math.max(1920, innerWidth / k))
      const H = Math.min(1600, Math.max(1080, innerHeight / k))
      st.style.width = W + 'px'
      st.style.height = H + 'px'
      // Translate first, then scale, both from the top-left: the offset is computed
      // from the *scaled* size, so the stage is always fully inside the viewport.
      st.style.transform =
        `translate(${(innerWidth - W * k) / 2}px, ${(innerHeight - H * k) / 2}px) scale(${k})`
      Object.values(charts).forEach((c) => (c as { resize: () => void }).resize())
    }
    addEventListener('resize', fit); fit()
    /* Theme flip: chart colours are resolved and baked in at setOption time, so a reskin rebuilds the options rather than replaying them. */
    Kit.themeToggle(() => { setTheme(n => n + 1); requestAnimationFrame(fit) }, top.current)
    return () => { removeEventListener('resize', fit); document.documentElement.classList.remove('compact') }
  }, [])

  /* Redraw whenever the theme flips or fresh data arrives. */
  useEffect(() => { renderRest(model); draw('trend', trendOpt(model)) }, [theme, model])

  /* ── clock + session + freshness ─────────────────────────────────────── */
  useEffect(() => {
    const tick = () => {
      const d = new Date()
      setClock({
        t: d.toTimeString().slice(0, 8),
        d: d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: '2-digit', weekday: 'long' }),
        s: sessionLabel(d),
        now: d,
      })
      // Stale data is never passed off as live: an old response flips the badge too.
      setFresh(Date.now() - lastOk <= STALE_MS)
    }
    const a = setInterval(tick, 1000); tick()
    return () => clearInterval(a)
  }, [lastOk])

  /* ── auto tour when idle — standalone globe only ─────────────────────── */
  useEffect(() => {
    if (isRyseEmbed()) return
    const id = setInterval(() => {
      idle.current++
      if (paused && idle.current > 30) setPaused(false)
      if (paused || idle.current % 12) return
      setTourIdx(i => {
        const next = (i + 1) % TOUR.length, t = TOUR[next]
        setPick(null)
        earth.current?.focus(t.hub)
        return next
      })
    }, 1000)
    const onAct = () => { idle.current = 0; setPaused(true) }
    const evs = ['click', 'keydown', 'wheel', 'touchstart'] as const
    evs.forEach(ev => addEventListener(ev, onAct))
    return () => { clearInterval(id); evs.forEach(ev => removeEventListener(ev, onAct)) }
  }, [paused])

  const selLevel = (i: number) => {
    if (ryse && curLevel === i) {
      setCurLevel(-1)
      setRtHint('Tap a level')
      return
    }
    setCurLevel(i)
    const lv = levels[i]
    setRtHint(lv.n + ' $' + lv.p.toFixed(1))
  }

  const live = online && fresh
  const tvTheme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
  const selected = curLevel >= 0 ? levels[curLevel] : null
  const pickedDriver = pick ? drivers.find(d => d.hub === pick.city) : undefined

  return (
    <div id="stage" ref={stage}>
      <div id="space" ref={space} />

      <div className="top" ref={top}>
        <div className="title">KILLZONE<small>GOLD INTELLIGENCE · XAUUSD SIGNAL</small></div>
        <div className="crumb" id="crumb">
          <span className="cur">{clock.s || 'SESSION'}</span>
          <span>›</span>
          <span>{signal.bias} · {signal.score.toFixed(1)}/100</span>
          <span>›</span>
          <span>{signal.tradeZone}</span>
        </div>
        <div className="spacer" />
        {!ryse && (
          <button type="button" className="affil" style={{ cursor: 'pointer', font: 'inherit', fontSize: 13,
                  letterSpacing: '.12em', fontWeight: 650 }} onClick={() => void signOut()}>
            SIGN OUT</button>
        )}
        <div className={'live' + (live ? '' : ' off')} id="live">
          <span className="blip" />
          <span id="liveTxt">
            {live ? 'LIVE' : 'DISCONNECTED · LAST UPDATE ' + new Date(lastOk).toTimeString().slice(0, 5)}</span>
        </div>
        <div className="clock"><span id="clk">{clock.t}</span><small id="dte">{clock.d}</small></div>
      </div>

      <div className="body">
        {/* left rail */}
        <div className="col">
          <div className="card c-timing">
            <h2>Intraday timing<span className="r">4H · 2H · 15M</span></h2>
            <TimingBars timing={timing} sampledAt={timingSampledAt} />
          </div>
          <div className="card c-mix"><h2>Signal composition</h2><div className="chart" id="mix" /></div>
          <div className="card c-turn"><h2>Driver scores<span className="r">0–100</span></h2><div className="chart" id="turn" /></div>
        </div>

        {/* centre: RYSE gets the gold chart; standalone Killzone keeps the earth */}
        <div className="mid">
          <div className="kpibar" id="kpibar">
            {kpi.map(k => {
              const hasDelta = k.d !== undefined
              const up = (k.d ?? 0) >= 0
              return (
                <div className="kpi" key={k.l}>
                  <div className="l">{k.l}</div>
                  <div className={'v' + (k.text ? ' txt' : '')} style={k.text ? { fontSize: '1.35em', letterSpacing: '.04em' } : undefined}>
                    {k.v}<u>{k.u}</u></div>
                  <div className={'d ' + (hasDelta ? (up ? 'up' : 'down') : '')}>
                    {hasDelta
                      ? <>{(up ? '▲' : '▼') + ' ' + Math.abs(k.d!) + '%'}<span>{k.span}</span></>
                      : <span style={{ marginLeft: 0 }}>{k.span}</span>}
                  </div>
                </div>
              )
            })}
          </div>

          {ryse ? (
            <div className="goldchart">
              <SessionRibbon now={clock.now} />
              <GoldTvChart theme={tvTheme} />
              <div className="hud"><i /><i /><i /><i /></div>
              <div className="readout" id="readout">
                <KillzoneReadout now={clock.now} selected={selected} />
                <span className="k">
                  {'TP $' + signal.keyLevels.tp.toFixed(0) + ' · SL $' + signal.keyLevels.sl.toFixed(0)}
                </span>
              </div>
              <div className="ghint">Scroll to zoom · tap a key level to pin it</div>
            </div>
          ) : (
            <div className="globe">
              <div id="earth" ref={earthHost} />
              <div className="hud"><i /><i /><i /><i /></div>
              <div className="gtitle"><b>GLOBAL GOLD MARKETS</b><small>BULLION HUBS · DRIVER MARKETS</small></div>
              <div className="readout" id="readout">
                {pick ? <>
                  <span>Selected hub</span><b>{pick.city}</b>
                  <span className="k">{pickedDriver ? 'Prices ' + pickedDriver.n : 'Bullion hub'}</span>
                  {pickedDriver && <span className="k">{pickedDriver.detail}</span>}
                </> : <>
                  <span>Hubs</span><b>{HUBS.length}</b>
                  <span className="k">
                    {'TP $' + signal.keyLevels.tp.toFixed(0) + ' · SL $' + signal.keyLevels.sl.toFixed(0)}</span>
                </>}
              </div>
              <div className="ghint">Drag to rotate · click a hub or a driver to locate</div>
            </div>
          )}

          <div className="card c-trend">
            <h2>{ryse ? 'Killzone levels on gold · 1H' : 'Gold price · 1H with key levels'}
              <span className="r" id="trendScope">TP / SL / PIVOTS</span></h2>
            <div className="chart" id="trend" />
          </div>
        </div>

        {/* right rail */}
        <div className="col">
          <div className="card c-levels">
            <h2>Key levels<span className="r" id="rtHint">{rtHint}</span></h2>
            <div className="routes" id="routes">
              {levels.map((l, i) => (
                <div className={'rt ' + (i === curLevel ? 'sel' : '')} data-i={i} key={l.n}
                     onClick={() => selLevel(i)}>
                  <span className="pair">{l.n}</span>
                  <span className="amt" style={{ color: l.kind === 'sl' ? 'var(--c5)' : l.kind === 'tp' ? 'var(--c3)' : 'var(--ink)' }}>
                    {'$' + l.p.toFixed(1)}</span>
                  <span className="dl" style={{ color: l.dist >= 0 ? 'var(--c3)' : 'var(--c5)' }}>
                    {l.kind === 'spot' ? 'SPOT' : (l.dist >= 0 ? '+' : '') + l.dist + '%'}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="card c-feed">
            <h2>Live signal feed<span className="r" id="alCount">
              {alerts.filter(a => a[2] === 'a').length + ' critical'}</span></h2>
            <div className="alerts"><div className="lane" id="alerts">
              {alerts.concat(alerts).map(([t, x, lv], i) => (
                <div className={'al ' + (lv === 'a' ? 'hi' : '')} key={i}>
                  <span className="t">{t}</span>
                  <span className="x">{x}</span>
                  <span className={'lv ' + lv}>{lv === 'a' ? 'HIGH' : 'MED'}</span>
                </div>
              ))}
            </div></div>
          </div>
          <div className="card c-hist"><h2>Composite score history</h2><div className="chart" id="cash" /></div>
        </div>
      </div>

      {ryse ? (
        <div className="dots" id="dots">
          <span id="tourTxt">GOLD KILLZONES · UTC</span>
          <i className="kz-leg asia" />
          <span>Asia</span>
          <i className="kz-leg london" />
          <span>London</span>
          <i className="kz-leg ny" />
          <span>New York</span>
        </div>
      ) : (
        <div className="dots" id="dots">
          <span id="tourTxt">{paused ? 'TOUR PAUSED' : 'AUTO TOUR'}</span>
          {TOUR.map((_, i) => <i className={i === tourIdx ? 'on' : ''} key={i} />)}
        </div>
      )}
    </div>
  )
}
