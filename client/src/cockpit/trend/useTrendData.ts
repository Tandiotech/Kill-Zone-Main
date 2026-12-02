import { useEffect, useState } from 'react'
import { getJSON } from '../lib/api'
import type { Tf } from './geometry'
import type { Candle } from './math'

/* Candles change once a minute at most (server caches 60 s); the spot every 10 s.
   Requests run one after another, never in a burst. On failure the last good
   data stays on screen. */
const CANDLE_POLL_MS = 60_000
const SPOT_POLL_MS = 10_000
const TFS: Tf[] = ['1h', '15m', '4h']

export interface TrendData {
  candles: Record<Tf, Candle[] | null>
  spot: { price: number; at: number } | null
  /** the last spot request succeeded */
  spotOk: boolean
}

export function useTrendData(): TrendData {
  const [candles, setCandles] = useState<Record<Tf, Candle[] | null>>({ '15m': null, '1h': null, '4h': null })
  const [spot, setSpot] = useState<TrendData['spot']>(null)
  const [spotOk, setSpotOk] = useState(true)

  useEffect(() => {
    let stopped = false
    const pullCandles = async () => {
      for (const tf of TFS) {
        if (stopped) return
        try {
          const d = await getJSON<{ candles: Candle[] }>(`/api/gold-candles?tf=${tf}`)
          if (!stopped && Array.isArray(d.candles)) setCandles(prev => ({ ...prev, [tf]: d.candles }))
        } catch { /* keep the previous series */ }
      }
    }
    const pullSpot = async () => {
      try {
        const d = await getJSON<{ price: number; at: string }>('/api/gold-spot')
        if (stopped) return
        if (typeof d.price === 'number' && d.price > 0) { setSpot({ price: d.price, at: Date.now() }); setSpotOk(true) }
      } catch {
        if (!stopped) setSpotOk(false)
      }
    }
    void pullSpot().then(pullCandles)
    const a = setInterval(pullCandles, CANDLE_POLL_MS)
    const b = setInterval(pullSpot, SPOT_POLL_MS)
    return () => { stopped = true; clearInterval(a); clearInterval(b) }
  }, [])

  return { candles, spot, spotOk }
}
