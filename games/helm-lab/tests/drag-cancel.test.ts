import { expect, test } from 'bun:test'
import { overCancel } from '../src/drag-cancel.ts'

for (const left of [119, 183]) {
  const zone = { left, top: 751.5, width: 88, height: 63 }
  test(`Cancel in the sail slot at x=${left} is reversible`, () => {
    expect(overCancel(zone, 138, 585)).toBe(false)
    expect(overCancel(zone, 252, 585)).toBe(false)
    expect(overCancel(zone, left + 44, 783)).toBe(true)
    expect(overCancel(zone, left + 44, 744)).toBe(false)
  })
  test(`Cancel respects the whole card and its bounds at x=${left}`, () => {
    expect(overCancel(zone, left, 751.5)).toBe(true)
    expect(overCancel(zone, left + 88, 814.5)).toBe(true)
    expect(overCancel(zone, left + 88.1, 792)).toBe(false)
    expect(overCancel(zone, left - 1, 798)).toBe(false)
    expect(overCancel(zone, left + 5, 815)).toBe(false)
  })
}
