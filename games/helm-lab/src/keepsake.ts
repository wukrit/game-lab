// The captain keeps the gift between voyages. The riddle can still be played again.
const KEY = 'helm-lab:two-shores'
type Flag = 'locked' | 'flying' | 'stowed'

export class Keepsake {
  private flag: Flag = 'locked'
  constructor() {
    try {
      const saved = localStorage.getItem(KEY)
      if (saved === 'stowed' || saved === 'flying') this.flag = saved
    } catch {
      /* Storage is optional. */
    }
  }
  get earned() {
    return this.flag !== 'locked'
  }
  get flying() {
    return this.flag === 'flying'
  }
  private save(flag: Flag) {
    this.flag = flag
    try {
      localStorage.setItem(KEY, flag)
    } catch {
      /* Still earned for this session. */
    }
  }
  award() {
    if (!this.earned) this.save('flying')
  }
  toggle() {
    if (this.earned) this.save(this.flying ? 'stowed' : 'flying')
  }
}
