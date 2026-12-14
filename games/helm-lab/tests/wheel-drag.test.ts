import { expect, test } from 'bun:test'
import { wheelDrag } from '../src/wheel-drag.ts'

test('the helm keeps normal travel with enough room on either side', () => {
  for (const width of [undefined, 390]) {
    expect(wheelDrag(0, 190, 229, width)).toBeCloseTo(0.5)
    expect(wheelDrag(0, 190, 112, width)).toBe(-1)
    expect(wheelDrag(0, 190, 320, width)).toBe(1)
  }
})

test('either outside spoke reaches full turn before the bezel, including a held start', () => {
  for (const start of [-1, -0.25, 0, 0.5, 1]) {
    expect(wheelDrag(start, 291, 312, 320)).toBeCloseTo(1)
    expect(wheelDrag(start, 29, 8, 320)).toBeCloseTo(-1)
    expect(wheelDrag(start, 29, 29, 320)).toBe(start)
  }
  expect(wheelDrag(0, 29, 68, 320)).toBeCloseTo(0.5)
  expect(wheelDrag(0, 291, 252, 320)).toBeCloseTo(-0.5)
})

test('brass wheel has room to steer from either spoke with 20px to spare', () => {
  for (const width of [320, 360, 375, 390, 412, 430]) {
    const outside = (58 * width) / 390
    expect(wheelDrag(0, width - outside, width - 20, width)).toBeCloseTo(1)
    expect(wheelDrag(0, outside, 20, width)).toBeCloseTo(-1)
  }
})
