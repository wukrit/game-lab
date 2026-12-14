// Pointer capture stays on Fire. Only the final sample over the Sails slot
// cancels the gesture, so a passing thumb can return to the aiming area.
export function overCancel(
  bounds: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  x: number,
  y: number,
): boolean {
  return (
    x >= bounds.left &&
    x <= bounds.left + bounds.width &&
    y >= bounds.top &&
    y <= bounds.top + bounds.height
  )
}
