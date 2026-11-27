import { Timer, type WebGPURenderer } from 'three/webgpu'

export interface FixedLoopOptions {
  renderer: WebGPURenderer
  fixedDt?: number
  maxFrameDt?: number
  paused?: boolean
  onFixedUpdate: (dt: number) => void
  onRender: (alpha: number, frameDt: number) => void
}

/**
 * Fixed-timestep simulation loop backed by Three.js r187 `Timer` (not deprecated `Clock`).
 * Supports deterministic manual stepping via `stepFrames(n)` for automated verification.
 */
export class FixedLoop {
  readonly fixedDt: number
  private readonly maxFrameDt: number
  private readonly renderer: WebGPURenderer
  private readonly timer = new Timer()
  private readonly onFixedUpdate: (dt: number) => void
  private readonly onRender: (alpha: number, frameDt: number) => void

  private accumulator = 0
  private paused: boolean
  private hitstopRemaining = 0
  private running = false

  constructor(options: FixedLoopOptions) {
    this.renderer = options.renderer
    this.fixedDt = options.fixedDt ?? 1 / 60
    this.maxFrameDt = options.maxFrameDt ?? 0.1
    this.paused = options.paused ?? false
    this.onFixedUpdate = options.onFixedUpdate
    this.onRender = options.onRender
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.timer.connect(document)
    this.timer.reset()

    this.renderer.setAnimationLoop((timestamp: number) => {
      this.timer.update(timestamp)
      const frameDt = Math.min(this.timer.getDelta(), this.maxFrameDt)

      if (!this.paused) {
        if (this.hitstopRemaining > 0) {
          this.hitstopRemaining = Math.max(0, this.hitstopRemaining - frameDt)
        } else {
          this.accumulator += frameDt
          while (this.accumulator >= this.fixedDt) {
            this.onFixedUpdate(this.fixedDt)
            this.accumulator -= this.fixedDt
          }
        }
      }

      const alpha = this.accumulator / this.fixedDt
      this.onRender(alpha, frameDt)
    })
  }

  stop(): void {
    if (!this.running) return
    this.running = false
    this.renderer.setAnimationLoop(null)
    this.timer.disconnect()
  }

  setPaused(paused: boolean): void {
    this.paused = paused
    if (!paused) {
      this.timer.reset()
    }
  }

  isPaused(): boolean {
    return this.paused
  }

  triggerHitstop(seconds: number): void {
    this.hitstopRemaining = Math.max(this.hitstopRemaining, seconds)
  }

  resetAccumulator(): void {
    this.accumulator = 0
    this.hitstopRemaining = 0
  }

  /** Advance exact fixed simulation steps synchronously and render one frame. */
  stepFrames(count: number): void {
    const steps = Math.max(0, Math.floor(count))
    for (let i = 0; i < steps; i++) {
      this.onFixedUpdate(this.fixedDt)
    }
    this.accumulator = 0
    this.onRender(1, steps * this.fixedDt)
  }
}
