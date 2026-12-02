/* Colours and number formats from the approved design. */

export const COLORS = { up: '#2EE6A6', dn: '#FF5C6C', gold: '#F5B944', piv: '#6E9BFF' } as const

export function fmt(v: number, d: number): string {
  return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
}

/** signed % with a real minus sign, e.g. "+0.84%" / "−0.21%" */
export function pct(v: number): string {
  return (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2) + '%'
}
