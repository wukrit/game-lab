import foleyUrl from '../assets/foley.mp3?url'
import { cues } from './foley.ts'
import { createMusic } from './music.ts'
import type { WeatherSample } from './sim/weather.ts'

const BOW_SLAM_SPLASH_IMPACT = 1.8
type Cue = keyof typeof cues
type Bed = 'wind' | 'rain' | 'ocean'

export interface HelmAudioTelemetry {
  weather?: WeatherSample
  elapsed?: number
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
  /** Feed one frame of telemetry. Beds smooth changes on the audio clock. */
  update(telemetry: HelmAudioTelemetry, dt?: number): void
  playBowSlam(intensity: number): void
  playAnchorSplash(): void
  playOarStroke(intensity: number): void
  /** Layered broadside boom. `heavy` galleon guns are deeper and longer. */
  playCannonShot(caliber: CannonCaliber): void
  /** Bright filtered spray plus a low water thump; `intensity` 0..1. */
  playCannonSplash(intensity?: number): void
  /** Timber splinter crunch; `destroyed` adds a deeper impact and falling debris. */
  playTargetHit(destroyed: boolean): void
  /** Muted metallic/wood clunk for a gun without a loaded shot. */
  playDryFire(): void
  /** Wood and brass click for sail-stage detents, HOLD, side flip and MIRROR. */
  playUiTick(pitchHz?: number): void
  playTreasure(): void
  celebrate(): void
  readonly musicEnabled: boolean
  readonly musicPlaying: boolean
  toggleMusic(): void
  /** Warm latch click when the aim/HOLD control engages (`true`) or releases (`false`). */
  playAimTick(engaged: boolean): void
  setMuted(muted: boolean): void
  isMuted(): boolean
  readonly unlocked: boolean
  dispose(): void
}

export type CannonCaliber = 'light' | 'medium' | 'heavy'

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

function createSink(): HelmAudio {
  let muted = false
  return {
    update() {},
    playBowSlam() {},
    playAnchorSplash() {},
    playOarStroke() {},
    playCannonShot() {},
    playCannonSplash() {},
    playTargetHit() {},
    playDryFire() {},
    playUiTick() {},
    playTreasure() {},
    celebrate() {},
    musicEnabled: false,
    musicPlaying: false,
    toggleMusic() {},
    playAimTick() {},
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

  const music = createMusic()
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let bank: AudioBuffer | null = null
  let muted = false
  let disposed = false
  let lastBowSlam = 0
  let lastTime = -1
  let lastStrike = -1
  let thunderAt = Infinity
  let lastWeather: WeatherSample | undefined
  const beds = new Map<Bed, LoopVoice>()
  const active = new Map<AudioBufferSourceNode, GainNode>()
  const request = new AbortController()

  function release(source: AudioBufferSourceNode) {
    source.onended = null
    source.disconnect()
    active.get(source)?.disconnect()
    active.delete(source)
  }

  // One decoded mono bank. The beds have matching 100 ms overlaps at both ends.
  // Join halfway through each overlap, clear of codec padding and frame boundaries.
  function startBed(c: AudioContext, out: GainNode, buffer: AudioBuffer, name: Bed) {
    const [start, duration] = cues[name]
    const source = c.createBufferSource()
    source.buffer = buffer
    source.loop = true
    source.loopStart = start + 0.07 + 0.15
    source.loopEnd = start + 0.07 + duration - 0.15
    const gain = c.createGain()
    gain.gain.value = 0
    source.connect(gain).connect(out)
    source.start(0, source.loopStart)
    beds.set(name, { source, gain })
  }

  async function load(c: AudioContext, out: GainNode) {
    const response = await fetch(foleyUrl, { signal: request.signal })
    if (!response.ok) throw new Error('Sound bank unavailable')
    const decoded = await c.decodeAudioData(await response.arrayBuffer())
    if (disposed) return
    bank = decoded
    startBed(c, out, decoded, 'wind')
    startBed(c, out, decoded, 'rain')
    startBed(c, out, decoded, 'ocean')
  }

  // Leave headroom for overlapping impacts. The samples were encoded at 3.5x mix level.
  function volume() {
    return muted || document.hidden ? 0 : 1 / 3.5
  }

  function onGesture() {
    if (disposed) return
    music.sync()
    if (!ctx) {
      try {
        ctx = new AudioCtor()
        master = ctx.createGain()
        master.gain.value = volume()
        master.connect(ctx.destination)
      } catch {
        void ctx?.close().catch(() => {})
        ctx = null
        return
      }
    }
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
    if (!bank && master && !loading) {
      loading = true
      void load(ctx, master).catch(() => {
        loading = false
      })
    }
  }
  let loading = false

  function onVisibility() {
    if (ctx) master?.gain.setTargetAtTime(volume(), ctx.currentTime, 0.015)
    if (ctx && !document.hidden) onGesture()
    else music.sync()
  }

  const gestures = ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click']
  for (const event of gestures)
    window.addEventListener(event, onGesture, { capture: true, passive: true })
  window.addEventListener('pageshow', onVisibility)
  document.addEventListener('visibilitychange', onVisibility)

  function play(name: Cue, level = 1, rate = 1, delay = 0) {
    if (!ctx || !master || !bank || muted || document.hidden || active.size >= 24) return
    const [offset, length] = cues[name]
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    source.buffer = bank
    source.playbackRate.value = rate
    gain.gain.value = level
    source.connect(gain).connect(master)
    active.set(source, gain)
    source.onended = () => release(source)
    // Start just inside the silent guard band. Duration is in source seconds.
    source.start(ctx.currentTime + delay, offset + 0.06, length + 0.08)
  }

  // Rotate takes independently, with small changes in pace between strokes.
  const indices = new Map<string, number>()
  function take(...names: [Cue, ...Cue[]]): Cue {
    const i = ((indices.get(names[0]) ?? -1) + 1) % names.length
    indices.set(names[0], i)
    return names[i] ?? names[0]
  }
  function varied(base = 1) {
    return base * (0.94 + Math.random() * 0.12)
  }
  let nextSlam = 0
  function bowSlam(intensity: number) {
    if (!ctx || ctx.currentTime < nextSlam) return
    nextSlam = ctx.currentTime + 0.46
    play(take('surf0', 'surf1'), clamp(intensity, 0.25, 1), varied())
  }
  function anchorSplash() {
    play('anchor', 1, varied())
  }
  function oarStroke(intensity: number) {
    play(
      take('oar0', 'oar1', 'oar2'),
      clamp(0.38 + intensity * 1.65, 0.38, 1.3),
      varied(0.92 + intensity * 0.25),
    )
  }

  function mix(name: Bed, level: number, rate: number) {
    const bed = beds.get(name)
    if (!bed || !ctx) return
    bed.gain.gain.setTargetAtTime(level, ctx.currentTime, 0.25)
    bed.source.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.48)
  }

  return {
    update(telemetry) {
      if (!bank) return
      const speed = clamp(telemetry.speedKnots / 18, 0, 1)
      const wind = clamp(telemetry.apparentWindSpeedKnots / 36, 0, 1)
      const weather = telemetry.weather
      mix('ocean', 0.82 + speed * 1.13, 0.91 + speed * 0.21)
      mix('wind', 0.37 + wind * 1.78, 0.86 + wind * 0.31)
      mix('rain', weather?.rain ?? 0, 1)

      const impact = telemetry.bowSlamImpact ?? 0
      if (impact > BOW_SLAM_SPLASH_IMPACT && lastBowSlam <= BOW_SLAM_SPLASH_IMPACT) {
        bowSlam(clamp(impact / 4, 0.25, 1))
      }
      lastBowSlam = impact
      if (telemetry.anchorSplash) anchorSplash()
      if (telemetry.rowStrokePulse) oarStroke((telemetry.rowEffort ?? 0) >= 2 ? 0.4 : 0.24)

      const t = telemetry.elapsed ?? 0
      if (t < lastTime || weather !== lastWeather) {
        lastStrike = -1
        thunderAt = Infinity
      }
      lastTime = t
      lastWeather = weather
      if (weather && weather.lightningId >= 0 && lastStrike !== weather.lightningId) {
        lastStrike = weather.lightningId
        thunderAt = t + weather.thunderDelay
      }
      if (t >= thunderAt) {
        thunderAt = Infinity
        play(take('roll0', 'roll1'), 1, varied())
      }
    },
    playBowSlam: bowSlam,
    playAnchorSplash: anchorSplash,
    playOarStroke: oarStroke,
    playCannonShot(caliber) {
      play(
        take('boom0', 'boom1', 'boom2'),
        0.87,
        varied(caliber === 'heavy' ? 0.81 : caliber === 'light' ? 1.18 : 1),
      )
    },
    playCannonSplash(intensity = 1) {
      play(take('plume0', 'plume1'), clamp(intensity, 0.25, 1), varied())
    },
    playTargetHit(destroyed) {
      play(take('crack0', 'crack1'), 1, varied())
      if (destroyed) {
        play('boom2', 0.77, 0.72, 0.064)
        play('crack1', 0.75, 0.66, 0.23)
        play('surf1', 0.68, 0.83, 0.48)
      }
    },
    playDryFire() {
      play('clunk', 1, varied())
    },
    playUiTick(pitchHz = 1120) {
      play(take('tick0', 'tick1', 'tick2'), 1, varied(clamp(pitchHz / 1120, 0.76, 1.32)))
    },
    playAimTick(engaged) {
      play(engaged ? 'lock' : 'release', 1, varied())
    },
    playTreasure() {
      // The lid comes open, followed by the coins settling against each other.
      play('clunk', 0.86)
      play('tick1', 1.1, 1.6, 0.16)
      play('tick2', 0.95, 1.9, 0.23)
      play('tick0', 0.85, 1.7, 0.31)
    },
    celebrate() {
      // Answer the lighthouse with the opening phrase of Two Shores.
      for (const [delay, hz] of [
        [0, 392],
        [0.44, 587.33],
        [0.76, 493.88],
        [1.01, 440],
        [1.48, 392],
        [1.5, 493.88],
        [1.52, 587.33],
        [1.54, 784],
      ] as const)
        play('bell', delay < 1.48 ? 0.76 : 0.43, hz / 392, delay)
    },
    get musicEnabled() {
      return music.enabled
    },
    get musicPlaying() {
      return music.playing
    },
    toggleMusic() {
      music.toggle()
    },
    setMuted(next) {
      muted = next
      music.setMuted(next)
      if (ctx) master?.gain.setTargetAtTime(volume(), ctx.currentTime, 0.015)
    },
    isMuted: () => muted,
    get unlocked() {
      return !!bank && ctx?.state === 'running'
    },
    dispose() {
      disposed = true
      request.abort()
      for (const event of gestures) window.removeEventListener(event, onGesture, true)
      window.removeEventListener('pageshow', onVisibility)
      document.removeEventListener('visibilitychange', onVisibility)
      music.dispose()
      for (const { source, gain } of beds.values()) {
        source.stop()
        source.disconnect()
        gain.disconnect()
      }
      beds.clear()
      for (const source of active.keys()) {
        source.stop()
        release(source)
      }
      master?.disconnect()
      void ctx?.close().catch(() => {})
      ctx = null
      master = null
      bank = null
    },
  }
}
