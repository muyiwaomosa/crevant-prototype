import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * SP-PRODUCT-004 (video_autoplay; founder decisions 1 and 5, December 15, 2026): a video starts playing, muted,
 * once it is sufficiently on screen, and pauses as soon as it is scrolled away. One video plays at a time.
 *
 * Autoplay never counts towards anything. Playback the app starts by itself is never passed to the completion
 * tracker: no session is opened, nothing is reported, so scrolling past a video can never create Connection Points.
 * Only a deliberate playback action engages: pressing play, turning the sound on, or moving the timeline. A touch,
 * tap, swipe or key that merely lands on the player (scrolling past it, Tab or arrow keys) never does. Only then does
 * the player behave exactly as a member-started play always has: the server opens a session from that moment and
 * every existing rule (attention time against real time, daily limits, integrity flags) applies unchanged.
 *
 * After the member engages, the app no longer starts that video by itself: it still pauses it when it leaves the
 * screen, and the member presses play to carry on.
 *
 * No autoplay when the member asks for reduced motion or to save data. Muted is the default; the member can choose
 * in Settings to start videos with sound, which browsers may refuse, and then the video plays muted.
 */

/** Share of the video that must be on screen before it plays, and below which it pauses again. */
export const PLAY_AT = 0.6
export const PAUSE_BELOW = 0.3

const SOUND_KEY = 'splitpost.video_sound'

/** The member's choice in Settings: start videos with sound (false by default, on this device). */
export function videoSoundOn(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(SOUND_KEY) === 'on'
  } catch {
    return false
  }
}
export function setVideoSound(on: boolean) {
  try {
    if (on) window.localStorage.setItem(SOUND_KEY, 'on')
    else window.localStorage.removeItem(SOUND_KEY)
  } catch {
    // Storage unavailable (private mode): the default, muted, applies.
  }
}

/**
 * The original video's sound under a recorded reaction (founder request, Dec 24): full, lowered or muted, so the
 * reaction's own voice can be heard over it. The reaction's sound is never changed by it. Kept on this device, as the
 * choice above is; full by default.
 */
export type ReactionOriginalSound = 'full' | 'lowered' | 'muted'
const REACTION_ORIGINAL_SOUND_KEY = 'splitpost.reaction_original_sound'
export function reactionOriginalSound(): ReactionOriginalSound {
  try {
    const v = typeof window !== 'undefined' ? window.localStorage.getItem(REACTION_ORIGINAL_SOUND_KEY) : null
    return v === 'lowered' || v === 'muted' ? v : 'full'
  } catch {
    return 'full'
  }
}
export function setReactionOriginalSound(level: ReactionOriginalSound) {
  try {
    if (level === 'full') window.localStorage.removeItem(REACTION_ORIGINAL_SOUND_KEY)
    else window.localStorage.setItem(REACTION_ORIGINAL_SOUND_KEY, level)
  } catch {
    // Storage unavailable (private mode): the choice lasts while the page is open.
  }
}
/** The next level for the one control: full, then lowered, then muted, then full again. */
export const NEXT_REACTION_ORIGINAL_SOUND: Record<ReactionOriginalSound, ReactionOriginalSound> = { full: 'lowered', lowered: 'muted', muted: 'full' }

/** Reduced motion or data saver: no autoplay. */
export function autoplayAllowed(): boolean {
  if (typeof window === 'undefined') return false
  if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  return c?.saveData !== true
}

// The one video the app is playing by itself; starting another pauses it.
let current: HTMLVideoElement | null = null

export type Autoplay = {
  /** True while the member has engaged with this video: only then does playback count. */
  engaged: () => boolean
  /** True once for a play the app started itself (read by the play handler). */
  takeProgrammaticPlay: () => boolean
  /** The member did something with the player. Returns true the first time. */
  engage: () => boolean
  /** True once for each volume change the app made itself (read by the volume handler). */
  takeAppVolumeChange: () => boolean
  /** Whether the app has played this video by itself (for tests and the UI). */
  autoplayed: boolean
  /**
   * Playback hand-off (playbackHandoff.ts): the app carries on a video it was already playing by itself elsewhere (a
   * muted autoplay on Home, carried into the post page), with the same sound. Like any autoplay it counts nothing, and
   * only where autoplay is allowed (switch on, no reduced motion or data saver). Returns false when it did not start.
   */
  continueByApp: (muted: boolean) => boolean
}

export function useVideoAutoplay(ref: React.RefObject<HTMLVideoElement | null>, enabled: boolean, ready: boolean): Autoplay {
  const engagedRef = useRef(false)
  const programmatic = useRef(false)
  // Volume changes the app makes itself (muting before it plays): never the member's.
  const appVolume = useRef(0)
  const [autoplayed, setAutoplayed] = useState(false)
  const on = enabled && ready && autoplayAllowed()

  const start = useCallback((v: HTMLVideoElement, muted?: boolean) => {
    if (current && current !== v && !current.paused) current.pause()
    current = v
    const attempt = (muted: boolean) => {
      if (v.muted !== muted) appVolume.current += 1
      v.muted = muted
      programmatic.current = true
      const p = v.play()
      return p && typeof p.then === 'function' ? p : Promise.resolve()
    }
    attempt(muted ?? !videoSoundOn())
      .catch(() => (v.muted ? Promise.reject(new Error('blocked')) : attempt(true)))
      .then(
        () => setAutoplayed(true),
        () => {
          // The browser refused even muted playback: the member presses play as before.
          programmatic.current = false
        },
      )
  }, [])

  useEffect(() => {
    const v = ref.current
    // Switch off: the player behaves exactly as before (no autoplay, no pausing on scroll).
    if (!enabled || !v || typeof IntersectionObserver === 'undefined') return
    // Paused when it leaves the screen, whether the app or the member started it.
    const io = new IntersectionObserver(
      (es) => {
        for (const e of es) {
          if (e.intersectionRatio < PAUSE_BELOW) {
            if (!v.paused) v.pause()
            if (current === v) current = null
          } else if (on && !engagedRef.current && e.intersectionRatio >= PLAY_AT && v.paused && !v.ended) {
            start(v)
          }
        }
      },
      { threshold: [0, PAUSE_BELOW, PLAY_AT, 0.8, 1] },
    )
    io.observe(v)
    return () => {
      io.disconnect()
      if (current === v) current = null
    }
  }, [enabled, on, ref, start])

  return {
    engaged: () => !enabled || engagedRef.current,
    takeProgrammaticPlay: () => {
      const was = programmatic.current
      programmatic.current = false
      return was
    },
    takeAppVolumeChange: () => {
      if (appVolume.current === 0) return false
      appVolume.current -= 1
      return true
    },
    engage: () => {
      if (engagedRef.current) return false
      engagedRef.current = true
      programmatic.current = false
      return true
    },
    autoplayed,
    continueByApp: (muted: boolean) => {
      const v = ref.current
      if (!on || engagedRef.current || !v) return false
      start(v, muted)
      return true
    },
  }
}
