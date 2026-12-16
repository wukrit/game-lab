import { fposmod } from '../sim/math.ts'

// Quantize projected velocities so every drop completes an integer number
// of screen traversals per phase wrap, keeping long voyages precise on GPU.
const PERIOD = 256

export function dropRate(speed: number, depth: number) {
  return Math.round((speed / depth) * PERIOD)
}

export class RainMotion {
  drift = 0
  fall = 0
  private last = 0

  advance(time: number, span: number, aspect: number, tilt: number) {
    if (time < this.last) {
      this.drift = 0
      this.fall = 0
      this.last = 0
    }
    // Zoom changes the distance covered this frame. Applying the new field
    // of view to the entire elapsed time can reverse the rain as we speed up.
    const distance = (time - this.last) / (span * PERIOD)
    this.last = time
    this.fall = fposmod(this.fall + distance, 1)
    this.drift = fposmod(this.drift + (distance * tilt) / aspect, 1)
  }
}
