import { clamp } from './sim/math.ts'
import type { VehicleTelemetry } from './sim/types.ts'

function makeEngineWave(ctx: AudioContext, harmonics = 20): PeriodicWave {
  const real = new Float32Array(harmonics + 1)
  const imag = new Float32Array(harmonics + 1)
  for (let n = 1; n <= harmonics; n++) {
    imag[n] = 1 / n ** 1.15
  }
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false })
}

function makeDriveCurve(drive = 2.8, samples = 512): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4))
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1
    curve[i] = Math.tanh(x * drive)
  }
  return curve
}

function makeNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const length = ctx.sampleRate * 2
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1
  }
  return buffer
}

export interface DrivingAudio {
  update(telemetry: VehicleTelemetry): void
  setMuted(muted: boolean): void
  isMuted(): boolean
  dispose(): void
}

/**
 * Code-first continuous Web Audio synthesizer for driving games:
 * - RPM-driven PeriodicWave + sub-harmonic engine with tanh saturation & load lowpass
 * - Slip-scaled bandpass noise tire screech
 * - Speed-scaled wind rush
 * - One-shot suspension landing thud
 */
export function createDrivingAudio(): DrivingAudio {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let oscMain: OscillatorNode | null = null
  let oscSub: OscillatorNode | null = null
  let engineFilter: BiquadFilterNode | null = null
  let engineGain: GainNode | null = null
  let tireFilter: BiquadFilterNode | null = null
  let tireGain: GainNode | null = null
  let windGain: GainNode | null = null
  let muted = false
  let initialized = false

  const init = () => {
    if (initialized || typeof window === 'undefined' || typeof AudioContext === 'undefined') return
    initialized = true
    try {
      ctx = new AudioContext()
      master = ctx.createGain()
      master.gain.value = muted ? 0 : 0.34

      const compressor = ctx.createDynamicsCompressor()
      master.connect(compressor)
      compressor.connect(ctx.destination)

      // Engine bus
      oscMain = ctx.createOscillator()
      oscMain.setPeriodicWave(makeEngineWave(ctx))
      oscMain.frequency.value = 50

      oscSub = ctx.createOscillator()
      oscSub.type = 'triangle'
      oscSub.frequency.value = 25

      const subGain = ctx.createGain()
      subGain.gain.value = 0.55

      const shaper = ctx.createWaveShaper()
      shaper.curve = makeDriveCurve()

      engineFilter = ctx.createBiquadFilter()
      engineFilter.type = 'lowpass'
      engineFilter.frequency.value = 420
      engineFilter.Q.value = 1.6

      engineGain = ctx.createGain()
      engineGain.gain.value = 0.08

      oscMain.connect(shaper)
      oscSub.connect(subGain)
      subGain.connect(shaper)
      shaper.connect(engineFilter)
      engineFilter.connect(engineGain)
      engineGain.connect(master)

      oscMain.start()
      oscSub.start()

      // Shared looped noise buffer for tire screech + wind
      const noiseBuf = makeNoiseBuffer(ctx)

      const tireNoise = ctx.createBufferSource()
      tireNoise.buffer = noiseBuf
      tireNoise.loop = true
      tireFilter = ctx.createBiquadFilter()
      tireFilter.type = 'bandpass'
      tireFilter.frequency.value = 1450
      tireFilter.Q.value = 4.2
      tireGain = ctx.createGain()
      tireGain.gain.value = 0
      tireNoise.connect(tireFilter)
      tireFilter.connect(tireGain)
      tireGain.connect(master)
      tireNoise.start()

      const windNoise = ctx.createBufferSource()
      windNoise.buffer = noiseBuf
      windNoise.loop = true
      const windFilter = ctx.createBiquadFilter()
      windFilter.type = 'bandpass'
      windFilter.frequency.value = 480
      windFilter.Q.value = 0.7
      windGain = ctx.createGain()
      windGain.gain.value = 0
      windNoise.connect(windFilter)
      windFilter.connect(windGain)
      windGain.connect(master)
      windNoise.start()
    } catch {
      ctx = null
    }
  }

  const onGesture = () => {
    init()
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume()
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onGesture, { once: true })
    window.addEventListener('keydown', onGesture, { once: true })
  }

  const playLandingThud = (intensity: number) => {
    if (!ctx || !master || muted) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(95 + intensity * 45, now)
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.14)
    g.gain.setValueAtTime(clamp(intensity * 0.5, 0.08, 0.45), now)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16)
    osc.connect(g)
    g.connect(master)
    osc.start(now)
    osc.stop(now + 0.17)
  }

  return {
    update(t) {
      if (
        !ctx ||
        !oscMain ||
        !oscSub ||
        !engineFilter ||
        !engineGain ||
        !tireFilter ||
        !tireGain ||
        !windGain
      ) {
        return
      }
      const now = ctx.currentTime
      // 4-cylinder four-stroke firing frequency: RPM * 4 / 120
      const freq = clamp((t.rpm * 4) / 120, 28, 280)
      oscMain.frequency.setTargetAtTime(freq, now, 0.03)
      oscSub.frequency.setTargetAtTime(freq * 0.5, now, 0.03)

      const load = clamp(t.throttleOut, 0, 1)
      const shiftDip = t.shifting ? 0.45 : 1.0
      engineFilter.frequency.setTargetAtTime(320 + load * 1150 + (t.rpm / 7200) * 650, now, 0.04)
      engineGain.gain.setTargetAtTime((0.08 + load * 0.14) * shiftDip, now, 0.04)

      const slipAmount = !t.airborne && t.speedMs > 3.5 ? clamp((t.maxSlip - 1.05) / 1.4, 0, 1) : 0
      tireFilter.frequency.setTargetAtTime(1250 + slipAmount * 520, now, 0.04)
      tireGain.gain.setTargetAtTime(slipAmount * 0.22, now, 0.04)

      const windAmount = clamp((t.speedKmh - 40) / 180, 0, 1)
      windGain.gain.setTargetAtTime(windAmount * 0.14, now, 0.08)

      if (t.landingImpact > 0.15) {
        playLandingThud(t.landingImpact)
      }
    },
    setMuted(next) {
      muted = next
      if (ctx && master) {
        master.gain.setTargetAtTime(muted ? 0 : 0.34, ctx.currentTime, 0.03)
      }
    },
    isMuted: () => muted,
    dispose() {
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointerdown', onGesture)
        window.removeEventListener('keydown', onGesture)
      }
      if (ctx) {
        void ctx.close()
        ctx = null
      }
    },
  }
}
