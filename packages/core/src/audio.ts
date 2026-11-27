export type ZzfxSound = readonly (number | undefined)[]

type ZzfxFn = (...parameters: (number | undefined)[]) => AudioBufferSourceNode | undefined

export const BUILTIN_SFX = {
  blip: [0.5, 0.05, 520, 0.01, 0.04, 0.08, 1, 1.4, 0, 0, 120, 0.03],
  pickup: [0.6, 0.04, 660, 0.01, 0.06, 0.14, 0, 1.2, 4, 0, 220, 0.05],
  hit: [0.7, 0.08, 140, 0.01, 0.03, 0.12, 3, 2.2, -6],
  jump: [0.5, 0.05, 280, 0.01, 0.05, 0.12, 0, 1.1, 8],
  explode: [0.8, 0.1, 90, 0.02, 0.12, 0.35, 4, 2.5, -2],
} as const satisfies Record<string, ZzfxSound>

/**
 * Code-first SFX player backed by ZzFX with automatic gesture-unlock handling.
 * Lazily imports `zzfx` on first play in browser contexts so `@lab/core` remains
 * safe to import in headless Bun/Node simulation tests (no eager AudioContext).
 */
export class AudioBank {
  private unlocked = false
  private muted = false
  private zzfxFn: ZzfxFn | null = null
  private loading = false
  private readonly sounds: Record<string, ZzfxSound>

  private readonly onGesture = () => {
    this.unlocked = true
    window.removeEventListener('pointerdown', this.onGesture)
    window.removeEventListener('keydown', this.onGesture)
    void this.ensureLoaded()
  }

  constructor(customSounds: Record<string, ZzfxSound> = {}) {
    this.sounds = { ...BUILTIN_SFX, ...customSounds }
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.onGesture, { once: true })
      window.addEventListener('keydown', this.onGesture, { once: true })
    }
  }

  private async ensureLoaded(): Promise<void> {
    if (this.zzfxFn || this.loading || typeof AudioContext === 'undefined') return
    this.loading = true
    try {
      const mod = await import('zzfx')
      this.zzfxFn = mod.zzfx
    } catch {
      // Ignore in non-audio environments
    } finally {
      this.loading = false
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted
  }

  isMuted(): boolean {
    return this.muted
  }

  play(name: keyof typeof BUILTIN_SFX | (string & {}), pitchJitter = 0.06): void {
    if (this.muted || !this.unlocked) return
    const params = this.sounds[name]
    if (!params) return
    if (!this.zzfxFn) {
      void this.ensureLoaded()
      return
    }
    try {
      const next = [...params]
      if (pitchJitter > 0 && typeof next[2] === 'number') {
        const factor = 1 + (Math.random() * 2 - 1) * pitchJitter
        next[2] = next[2] * factor
      }
      this.zzfxFn(...next)
    } catch {
      // Ignore audio failures in restricted/headless contexts
    }
  }

  dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.onGesture)
      window.removeEventListener('keydown', this.onGesture)
    }
  }
}
