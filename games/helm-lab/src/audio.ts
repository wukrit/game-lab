// Port of games/helm-lab/main.gd's offline audio rig to Web Audio.
//
// The three mono WAVs are looped / one-shot through AudioBufferSourceNodes. Only pitch and
// volume are modulated at runtime, using Godot's exact speed / apparent-wind formulas:
//
//   ocean gain   = (0.10 + clamp(speed_knots, 0, 30) * 0.010) * AUDIO_MASTER
//   ocean pitch  = clamp(0.82 + speed_knots / 42, 0.6, 1.7)
//   wind gain    = (0.06 + clamp(apparent_knots, 0, 45) * 0.008) * AUDIO_MASTER
//   wind pitch   = clamp(0.84 + apparent_knots / 48, 0.6, 1.9)
//
// Godot writes volume_db = linear_to_db(gain / WAV_PEAK); the equivalent Web Audio amplitude
// is `max(gain, 1e-5) / WAV_PEAK`, which is what `gainToLinear` returns. The two continuous
// beds stay on the same one-shot players' graph so a bow slam, an anchor splash and an oar
// stroke can overlap without cutting each other off.
//
// Everything is lazy and guarded: no AudioContext is constructed until a real user gesture, and
// importing this module in Bun / a headless test run never throws.

import oceanLoopUrl from '../assets/ocean_loop.wav?url'
import splashThudUrl from '../assets/splash_thud.wav?url'
import windLoopUrl from '../assets/wind_loop.wav?url'

const AUDIO_MASTER = 0.34
const WAV_PEAK = 0.8
const BOW_SLAM_SPLASH_IMPACT = 1.8

export interface HelmAudioTelemetry {
  /** Speed through the water, knots. */
  speedKnots: number
  /** Apparent wind speed, knots. */
  apparentWindSpeedKnots: number
  /** Signed bow-slam impulse from the sim; a rising edge past 1.8 fires a splash. */
  bowSlamImpact?: number
  /** One-tick pulse from the sim's rowing stroke clock. */
  rowStrokePulse?: boolean
  /** 0 = idle, 1 = STEADY, 2 = HARD; scales the oar splash. */
  rowEffort?: number
  /** Set for one frame on an anchor drop or weigh. */
  anchorSplash?: boolean
}

export interface HelmAudio {
  /** Feed one frame of telemetry. `dt` is clamped to 0.1 s like Godot's `_update_audio`. */
  update(telemetry: HelmAudioTelemetry, dt?: number): void
  playBowSlam(intensity: number): void
  playAnchorSplash(): void
  playOarStroke(intensity: number): void
  setMuted(muted: boolean): void
  isMuted(): boolean
  readonly unlocked: boolean
  dispose(): void
}

interface LoopVoice {
  source: AudioBufferSourceNode
  gain: GainNode
}

interface AudioWindow extends Window {
  webkitAudioContext?: typeof AudioContext
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** Godot's `_gain_to_db(gain)` expressed as a linear Web Audio gain. */
function gainToLinear(gain: number): number {
  return Math.max(gain, 0.00001) / WAV_PEAK
}

function approach(current: number, target: number, dt: number, tau: number): number {
  return current + (target - current) * (1 - Math.exp(-dt / tau))
}

function createSink(): HelmAudio {
  let muted = false
  return {
    update() {},
    playBowSlam() {},
    playAnchorSplash() {},
    playOarStroke() {},
    setMuted(next) {
      muted = next
    },
    isMuted: () => muted,
    unlocked: false,
    dispose() {},
  }
}

/**
 * Lazy Web Audio engine for the ocean, wind, bow slam, anchor and oar splash beds.
 * Safe to call in any environment; when Web Audio is unavailable every method is a no-op.
 */
export function createHelmAudio(): HelmAudio {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof fetch === 'undefined'
  ) {
    return createSink()
  }
  const AudioCtor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext
  if (typeof AudioCtor === 'undefined') return createSink()

  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let ocean: LoopVoice | null = null
  let wind: LoopVoice | null = null
  let oceanBuffer: AudioBuffer | null = null
  let windBuffer: AudioBuffer | null = null
  let splashBuffer: AudioBuffer | null = null
  let oceanLevel = 0
  let windLevel = 0
  let muted = false
  let initialized = false
  let ready = false
  let lastBowSlam = 0

  const stopSource = (source: AudioBufferSourceNode): void => {
    try {
      source.stop()
    } catch {
      // Already stopped or never started.
    }
  }

  const decode = async (url: string): Promise<AudioBuffer | null> => {
    if (ctx === null) return null
    try {
      const response = await fetch(url)
      if (!response.ok) return null
      const data = await response.arrayBuffer()
      return await ctx.decodeAudioData(data)
    } catch {
      return null
    }
  }

  const startLoop = (target: AudioContext, buffer: AudioBuffer): LoopVoice | null => {
    try {
      const source = target.createBufferSource()
      source.buffer = buffer
      source.loop = true
      source.loopStart = 0
      source.loopEnd = buffer.duration
      const gain = target.createGain()
      gain.gain.value = 0
      source.connect(gain)
      gain.connect(master ?? target.destination)
      source.start(0)
      return { source, gain }
    } catch {
      return null
    }
  }

  const resumeContext = (): void => {
    if (ctx === null) return
    const state: string = ctx.state
    if (state === 'suspended' || state === 'interrupted') {
      try {
        void ctx.resume().catch(() => {})
      } catch {
        // A closed context has nothing to resume.
      }
    }
  }

  const init = (): void => {
    if (initialized) return
    initialized = true
    try {
      ctx = new AudioCtor()
      master = ctx.createGain()
      master.gain.value = muted ? 0 : 1
      master.connect(ctx.destination)
      // Called synchronously from the gesture handler, before any await, so Safari and the
      // Chromium autoplay gate both see the resume inside the user activation.
      resumeContext()
    } catch {
      ctx = null
      master = null
      initialized = false
      return
    }

    const created = ctx
    void (async () => {
      const [oceanDecoded, windDecoded, splashDecoded] = await Promise.all([
        decode(oceanLoopUrl),
        decode(windLoopUrl),
        decode(splashThudUrl),
      ])
      if (ctx !== created) return
      oceanBuffer = oceanDecoded
      windBuffer = windDecoded
      splashBuffer = splashDecoded
      if (oceanBuffer !== null) ocean = startLoop(created, oceanBuffer)
      if (windBuffer !== null) wind = startLoop(created, windBuffer)
      ready = true
    })()
  }

  const onGesture = (): void => {
    if (!initialized) init()
    resumeContext()
  }

  const onVisibility = (): void => {
    if (!document.hidden) resumeContext()
  }

  window.addEventListener('pointerdown', onGesture, { passive: true })
  window.addEventListener('keydown', onGesture, { passive: true })
  document.addEventListener('visibilitychange', onVisibility)

  const playOneShot = (buffer: AudioBuffer | null, rate: number, gain: number): void => {
    if (ctx === null || master === null || !ready || muted || buffer === null) return
    try {
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.playbackRate.value = rate
      const envelope = ctx.createGain()
      envelope.gain.value = gain
      source.connect(envelope)
      envelope.connect(master)
      source.onended = () => {
        source.disconnect()
        envelope.disconnect()
      }
      source.start()
    } catch {
      // A closed or interrupted context must never break the game loop.
    }
  }

  const splash = (intensity: number): void => {
    const amount = clamp(intensity, 0.1, 1)
    playOneShot(
      splashBuffer,
      clamp(0.85 + amount * 0.35, 0.6, 1.6),
      gainToLinear(amount * AUDIO_MASTER),
    )
  }

  const bowSlam = (intensity: number): void => {
    splash(intensity)
  }

  const anchorSplash = (): void => {
    splash(0.75)
  }

  const oarStroke = (intensity: number): void => {
    const amount = clamp(intensity, 0.1, 1)
    playOneShot(
      splashBuffer,
      clamp(0.76 + amount * 0.28, 0.6, 1.4),
      gainToLinear(amount * AUDIO_MASTER),
    )
  }

  return {
    update(telemetry, dt = 1 / 60) {
      const step = clamp(dt, 0, 0.1)
      const speed = clamp(telemetry.speedKnots, 0, 30)
      const apparent = clamp(telemetry.apparentWindSpeedKnots, 0, 45)
      const oceanTarget = (0.1 + speed * 0.01) * AUDIO_MASTER
      const windTarget = (0.06 + apparent * 0.008) * AUDIO_MASTER
      oceanLevel = approach(oceanLevel, oceanTarget, step, 0.15)
      windLevel = approach(windLevel, windTarget, step, 0.12)

      // Transition-triggered one-shots mirror main.gd's `_poll_water_splash`.
      const impact = telemetry.bowSlamImpact ?? 0
      if (impact > BOW_SLAM_SPLASH_IMPACT && lastBowSlam <= BOW_SLAM_SPLASH_IMPACT) {
        bowSlam(clamp(impact / 4, 0.25, 1))
      }
      lastBowSlam = impact
      if (telemetry.anchorSplash === true) anchorSplash()
      if (telemetry.rowStrokePulse === true) {
        oarStroke((telemetry.rowEffort ?? 0) >= 2 ? 0.4 : 0.24)
      }

      if (ctx === null || !ready) return
      const now = ctx.currentTime
      if (ocean !== null) {
        ocean.gain.gain.setTargetAtTime(gainToLinear(oceanLevel), now, 0.06)
        ocean.source.playbackRate.setTargetAtTime(clamp(0.82 + speed / 42, 0.6, 1.7), now, 0.05)
      }
      if (wind !== null) {
        wind.gain.gain.setTargetAtTime(gainToLinear(windLevel), now, 0.06)
        wind.source.playbackRate.setTargetAtTime(clamp(0.84 + apparent / 48, 0.6, 1.9), now, 0.05)
      }
    },
    playBowSlam: bowSlam,
    playAnchorSplash: anchorSplash,
    playOarStroke: oarStroke,
    setMuted(next) {
      muted = next
      if (ctx !== null && master !== null) {
        master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.03)
      }
    },
    isMuted: () => muted,
    get unlocked() {
      return ready
    },
    dispose() {
      window.removeEventListener('pointerdown', onGesture)
      window.removeEventListener('keydown', onGesture)
      document.removeEventListener('visibilitychange', onVisibility)
      if (ocean !== null) {
        stopSource(ocean.source)
        ocean.source.disconnect()
        ocean.gain.disconnect()
        ocean = null
      }
      if (wind !== null) {
        stopSource(wind.source)
        wind.source.disconnect()
        wind.gain.disconnect()
        wind = null
      }
      ready = false
      oceanBuffer = null
      windBuffer = null
      splashBuffer = null
      if (ctx !== null) {
        const closing = ctx
        ctx = null
        master = null
        try {
          void closing.close().catch(() => {})
        } catch {
          // Already closed.
        }
      }
    },
  }
}
