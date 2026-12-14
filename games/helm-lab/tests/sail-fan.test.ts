import { expect, test } from 'bun:test'
import { fanChoice, nearestStage, SAIL_STAGES } from '../src/sail-fan.ts'

for (const mirror of [false, true]) {
  test(`All sail sectors agree with their labels and hoist levels (mirrored ${mirror})`, () => {
    for (const [index, stage] of SAIL_STAGES.entries()) {
      const angle = ((217.5 + index * 35) * Math.PI) / 180
      for (const r of [74, 109, 144]) {
        expect(
          fanChoice(Math.cos(angle) * r * (mirror ? -1 : 1), Math.sin(angle) * r, mirror),
        ).toBe(index)
      }
      expect(nearestStage(stage.target)).toBe(index)
    }
  })
  test(`Release on the button or outside the fan keeps the current sail (mirrored ${mirror})`, () => {
    for (const [x, y] of [
      [0, 0],
      [43, -30],
      [0, -179],
      [60, 5],
      [-100, -10],
      [120, 0],
    ] as const) {
      expect(fanChoice(x, y, mirror)).toBe(-1)
    }
  })
}
