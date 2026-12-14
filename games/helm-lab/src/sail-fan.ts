export const SAIL_STAGES = [
  { label: 'Stop', target: 0 },
  { label: 'Low', target: 0.35 },
  { label: 'Mid', target: 0.65 },
  { label: 'Full', target: 1 },
] as const

export const FAN_START = 217.5
export const FAN_STEP = 35

export function nearestStage(hoist: number) {
  let index = 0
  let distance = Infinity
  for (const [i, stage] of SAIL_STAGES.entries()) {
    const d = Math.abs(hoist - stage.target)
    if (d < distance) {
      distance = d
      index = i
    }
  }
  return index
}

// Coordinates in the same 310 × 155 viewBox as the petals, origin at the seal.
export function fanChoice(dx: number, dy: number, mirrored: boolean) {
  const angle = ((Math.atan2(dy, mirrored ? -dx : dx) * 180) / Math.PI + 360) % 360
  const radius = Math.hypot(dx, dy)
  const first = FAN_START - FAN_STEP / 2
  if (
    radius < 54 ||
    radius > 178 ||
    angle < first ||
    angle >= first + FAN_STEP * SAIL_STAGES.length
  )
    return -1
  return Math.floor((angle - first) / FAN_STEP)
}
