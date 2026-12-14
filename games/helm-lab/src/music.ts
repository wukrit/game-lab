import theme from '../assets/two-shores.mp3?url'

// Stream the score separately so playback doesn't wait for Web Audio to decode the sea loops.
export function createMusic() {
  const song = new Audio(theme)
  song.loop = true
  const invite = document.createElement('button')
  invite.id = 'sound-invite'
  invite.setAttribute('data-hh-ui', '')
  invite.textContent = '♫  Tap for sound'
  invite.hidden = true
  document.body.append(invite)
  let muted = false
  let enabled = true
  let disposed = false
  try {
    enabled = localStorage.getItem('helm-lab:music') !== 'off'
  } catch {
    // Private browser.
  }
  function wanted() {
    return !disposed && enabled && !muted && !document.hidden
  }
  function sync() {
    if (!wanted()) {
      song.pause()
      invite.hidden = true
    } else if (song.paused) {
      void song.play().catch((error: DOMException) => {
        if (wanted() && song.paused && error.name === 'NotAllowedError') invite.hidden = false
      })
    }
  }
  song.onplaying = () => {
    invite.hidden = true
  }
  invite.onclick = sync
  sync()
  return {
    sync,
    get playing() {
      return !song.paused && song.readyState >= 2
    },
    get enabled() {
      return enabled
    },
    setMuted(next: boolean) {
      muted = next
      sync()
    },
    toggle() {
      enabled = !enabled
      sync()
      try {
        localStorage.setItem('helm-lab:music', enabled ? 'on' : 'off')
      } catch {
        /* Session only. */
      }
    },
    dispose() {
      disposed = true
      song.onplaying = null
      song.pause()
      song.removeAttribute('src')
      song.load()
      invite.remove()
    },
  }
}
