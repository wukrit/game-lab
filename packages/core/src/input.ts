export type VirtualInputState = Record<string, boolean | number>

export class InputManager {
  private readonly down = new Set<string>()
  private readonly justPressed = new Set<string>()
  private virtual: VirtualInputState = {}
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

  isDown(code: string): boolean {
    const override = this.virtual[code]
    if (typeof override === 'boolean') return override
    if (typeof override === 'number') return override !== 0
    return this.down.has(code)
  }

  wasPressed(code: string): boolean {
    const override = this.virtual[code]
    if (typeof override === 'boolean') return override
    return this.justPressed.has(code)
  }

  axis(negativeCodes: readonly string[], positiveCodes: readonly string[]): number {
    let value = 0
    if (negativeCodes.some((c) => this.isDown(c))) value -= 1
    if (positiveCodes.some((c) => this.isDown(c))) value += 1
    return value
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
    this.virtual = {}
  }
}
