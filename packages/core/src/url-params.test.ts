import { describe, expect, test } from 'bun:test'
import { parseLabParams } from './url-params.ts'

describe('parseLabParams', () => {
  test('keeps the original defaults and leaves the new flags off', () => {
    const params = parseLabParams('')
    expect(params).toEqual({
      forceWebGL: false,
      seed: 1,
      paused: false,
      debug: false,
      touch: false,
      t: null,
      scenario: null,
      rs: null,
      shadowq: null,
      bench: null,
      preset: null,
    })
  })

  test('parses and clamps render scale', () => {
    expect(parseLabParams('?rs=1.5').rs).toBe(1.5)
    expect(parseLabParams('?rs=9').rs).toBe(3)
    expect(parseLabParams('?rs=0.1').rs).toBe(0.5)
    expect(parseLabParams('?rs=nope').rs).toBeNull()
  })

  test('parses shadow quality tiers', () => {
    expect(parseLabParams('?shadowq=high').shadowq).toBe('high')
    expect(parseLabParams('?shadowq=medium').shadowq).toBe('med')
    expect(parseLabParams('?shadowq=ultra').shadowq).toBeNull()
  })

  test('maps bench aliases and presets', () => {
    expect(parseLabParams('?bench=1').bench).toBe('full')
    expect(parseLabParams('?bench=true').bench).toBe('full')
    expect(parseLabParams('?bench=quick').bench).toBe('quick')
    expect(parseLabParams('?bench=nope').bench).toBeNull()
    expect(parseLabParams('?preset=brigantine').preset).toBe('brigantine')
    expect(parseLabParams('?preset=').preset).toBeNull()
  })
})
