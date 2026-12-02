/* Staging switch: RYSE shows the new gold trend chart only when its frame link asks for it
   (`?embed=1&view=trend`). RYSE live keeps `?embed=1` and the existing cockpit until we flip it. */
export function trendViewRequested(search: string): boolean {
  const q = new URLSearchParams(search)
  return q.get('embed') === '1' && q.get('view') === 'trend'
}

/** RYSE gives the frame a fixed height; the trend page tells it how tall it really is so the
    whole page shows without scrolling inside the frame (RYSE KillzoneTerminal listens for this). */
export function frameHeightMessage(height: number): { type: 'ryse-killzone:height'; height: number } {
  return { type: 'ryse-killzone:height', height: Math.ceil(height) }
}
