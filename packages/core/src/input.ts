export type VirtualInputState = Record<string, boolean | number>

export class InputManager {
  private readonly down = new Set<string>()
  private readonly justPressed = new Set<string>()
  private readonly touchDown = new Set<string>()
  private virtual: VirtualInputState = {}
  private stickX = 0
  private stickY = 0
  private readonly target: Window

  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (!this.down.has(event.code)) {
      this.justPressed.add(event.code)
    }
    this.down.add(event.code)
  }

  private readonly onKeyUp = (event: KeyboardEvent) => {
    this.down.delete(event.code)
  }

  private readonly onBlur = () => {
    this.down.clear()
    this.justPressed.clear()
    this.touchDown.clear()
    this.stickX = 0
    this.stickY = 0
  }

  constructor(target: Window = window) {
    this.target = target
    this.target.addEventListener('keydown', this.onKeyDown)
    this.target.addEventListener('keyup', this.onKeyUp)
    this.target.addEventListener('blur', this.onBlur)
  }

  setVirtual(input?: VirtualInputState): void {
    this.virtual = input ? { ...input } : {}
  }

  setStick(x: number, y: number): void {
    this.stickX = Math.max(-1, Math.min(1, x))
    this.stickY = Math.max(-1, Math.min(1, y))
  }

  pressTouchButton(code: string): void {
    if (!this.touchDown.has(code)) {
      this.justPressed.add(code)
    }
    this.touchDown.add(code)
  }

  releaseTouchButton(code: string): void {
    this.touchDown.delete(code)
  }

  isDown(code: string): boolean {
    const override = this.virtual[code]
    if (typeof override === 'boolean') return override
    if (typeof override === 'number') return override !== 0
    return this.down.has(code) || this.touchDown.has(code)
  }

  wasPressed(code: string): boolean {
    const override = this.virtual[code]
    if (typeof override === 'boolean') return override
    return this.justPressed.has(code)
  }

  axis(
    negativeCodes: readonly string[],
    positiveCodes: readonly string[],
    stickAxis?: 'x' | 'y',
  ): number {
    let value = 0
    if (negativeCodes.some((c) => this.isDown(c))) value -= 1
    if (positiveCodes.some((c) => this.isDown(c))) value += 1
    if (value !== 0) return value
    if (stickAxis === 'x') return this.stickX
    if (stickAxis === 'y') return this.stickY
    return 0
  }

  flushFrame(): void {
    this.justPressed.clear()
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this.onKeyDown)
    this.target.removeEventListener('keyup', this.onKeyUp)
    this.target.removeEventListener('blur', this.onBlur)
    this.down.clear()
    this.justPressed.clear()
    this.touchDown.clear()
    this.virtual = {}
    this.stickX = 0
    this.stickY = 0
  }
}
