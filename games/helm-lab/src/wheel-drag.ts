// Keep the normal 78 px of travel per half turn. On compact layouts a thumb
// starting on an outer spoke can run out of screen first. Scale only that
// direction and leave 26 px before the bezel, even when resuming a held turn.
export function wheelDrag(start: number, from: number, to: number, width?: number): number {
  const delta = to - from
  if (delta === 0) return start
  const limit = delta < 0 ? -1 : 1
  const remaining = limit - start
  if (remaining === 0) return limit
  const room = width === undefined ? Infinity : Math.max(1, (delta < 0 ? from : width - from) - 26)
  const travel = Math.min(Math.abs(remaining) * 78, room)
  return start + remaining * Math.min(1, Math.abs(delta) / travel)
}
