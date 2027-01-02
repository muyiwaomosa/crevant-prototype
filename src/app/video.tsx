import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { UploadBadge } from './uploadBadge'
import { Link } from 'react-router-dom'
import { ArrowLeft, Clapperboard, Copy, Play, RefreshCw, VideoOff, VolumeX, X } from 'lucide-react'
import { Card, PageHeader, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import {
  AppApiError,
  messageFor,
  type DeviceKind,
  type FounderVideoStatus,
  type Post,
  type ReportTakePiece,
  type VideoLinks,
  type VideoMedia,
  type VideoPurpose,
  type VideoStatus,
} from './api'
import { useAppApi } from './AppApiContext'
import { useVideoCompletion } from './videoSession'
import { markChosen, measured } from './videoMeasure'
import { chooseSound, setMutedByApp, useVideoAutoplay } from './videoAutoplay'
import { useFeaturesState } from './onboarding'
import { useAnnounceAward } from './recognition'
import { useConnection } from './connection'
import { PointsFloat } from './points'
import { formatDuration, formatMb, formatSeconds, originalMaxSeconds, prepareAndUpload, type OriginalLimits, type PipelineResult, type Stage } from './videoPrep'
import { NavBack } from './navigation'
import { VideoPlaceholder } from './videoPlaceholder'
import { MEDIA_MAX_HEIGHT, mediaFrameRatio } from './mediaFrame'
import { useVideoAds, VideoAd, VideoAdMarks } from './v8/videoAds'
import { takeHandoff, useIsPostPage, writeHandoff, type PlaybackHandoff } from './playbackHandoff'

/**
 * Video posts (IP-5, 20261213000000). A post can carry one video of up to
 * five minutes, prepared in the browser to 720p H.264 and checked again by the
 * server before it can be published. Videos play from short-lived signed
 * links, never autoplay (unless video_autoplay is on: then muted while on screen, counting nothing until the member
 * engages; videoAutoplay.ts), load nothing until the member presses play, and
 * horizontal swipes over the player never change the screen. Everything here
 * appears only while the founder has video posts switched on (the founder and
 * testers also have the private device test page).
 */

// ---------------------------------------------------------------------------
// Status and links.

type LinkEntry = { state: 'loading' | 'ok' | 'none'; links: VideoLinks | null; at: number }
type VideoCtx = {
  status: VideoStatus | null
  reload(): void
  get(id: string): LinkEntry | undefined
  request(id: string, fresh?: boolean): void
  version: number
}
const Ctx = createContext<VideoCtx>({ status: null, reload() {}, get: () => undefined, request() {}, version: 0 })
const LINK_MS = 25 * 60_000

/** Loads whether video posting is on (never blocking the app) and caches video links. */
export function VideoProvider({ children }: { children: ReactNode }) {
  const api = useAppApi()
  const [status, setStatus] = useState<VideoStatus | null>(null)
  const cache = useRef(new Map<string, LinkEntry>())
  const queue = useRef(new Set<string>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => {
    api.videoStatus().then(
      (s) => setStatus(s),
      () => setStatus(null),
    )
  }, [api])
  useEffect(() => {
    reload()
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [reload])
  const flush = useCallback(async () => {
    timer.current = null
    const ids = [...queue.current]
    queue.current.clear()
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)
      let links: Record<string, VideoLinks> = {}
      try {
        links = await api.videoLinks(chunk)
      } catch {
        links = {}
      }
      for (const id of chunk)
        cache.current.set(id, links[id] ? { state: 'ok', links: links[id], at: Date.now() } : { state: 'none', links: null, at: Date.now() })
    }
    setVersion((v) => v + 1)
  }, [api])
  const request = useCallback(
    (id: string, fresh = false) => {
      const hit = cache.current.get(id)
      if (!fresh && hit && (hit.state === 'loading' || (hit.state === 'ok' && Date.now() - hit.at < LINK_MS))) return
      cache.current.set(id, { state: 'loading', links: null, at: 0 })
      queue.current.add(id)
      if (!timer.current) timer.current = setTimeout(() => void flush(), 25)
    },
    [flush],
  )
  return <Ctx.Provider value={{ status, reload, get: (id) => cache.current.get(id), request, version }}>{children}</Ctx.Provider>
}

export function useVideoStatus(): VideoStatus | null {
  return useContext(Ctx).status
}

/** A post's signed video links from the shared cache (null until they arrive, or when it has none). Plays nothing. */
export function useVideoLinks(id: string | null): VideoLinks | null {
  const ctx = useContext(Ctx)
  useEffect(() => {
    if (id) ctx.request(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  const entry = id ? ctx.get(id) : undefined
  return entry?.state === 'ok' ? entry.links : null
}

/**
 * A video's poster from the same shared cache (nothing extra is read): the link, null when it settled without one (no
 * poster made, or no links), or undefined while it is still coming.
 */
export function useVideoPoster(id: string | null): string | null | undefined {
  const ctx = useContext(Ctx)
  useEffect(() => {
    if (id) ctx.request(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  if (!id) return null
  const entry = ctx.get(id)
  if (!entry || entry.state === 'loading') return undefined
  return entry.state === 'ok' ? (entry.links?.poster ?? null) : null
}

// ---------------------------------------------------------------------------
// A post's video.

/**
 * A video's thumbnail for grid tiles (BL-004): its poster, or for a video without
 * one (posted before posters worked everywhere) the first frame, read from the
 * start of the file only. Nothing plays and there is no sound. Until the link
 * arrives, or if the video can't be shown, the tile shows the branded placeholder (SP-PRODUCT-007).
 */
/** `badge` false: the tile shows its own length badge (the v8 profile grid), so this one would repeat it. */
export function VideoThumb({ post, badge = true }: { post: Post; badge?: boolean }) {
  const ctx = useContext(Ctx)
  useEffect(() => {
    ctx.request(post.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post.id])
  const entry = ctx.get(post.id)
  const links = entry?.state === 'ok' ? entry.links : null
  const [failed, setFailed] = useState(false)
  const media = post.media as VideoMedia
  // UX-38: the first-frame fallback reads the start of the file, so it waits until the tile is near the screen.
  const box = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (near || !box.current) return
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) setNear(true)
    }, { rootMargin: '200px' })
    io.observe(box.current)
    return () => io.disconnect()
  }, [near])
  return (
    <span ref={box} className="absolute inset-0" aria-hidden="true" data-testid="video-thumb">
      <VideoPlaceholder />
      {links && !failed && links.poster && (
        <img src={links.poster} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" onError={() => setFailed(true)} data-testid="video-thumb-poster" />
      )}
      {links && !failed && !links.poster && near && (
        <video
          src={`${links.src}#t=0.1`}
          muted
          playsInline
          preload="metadata"
          tabIndex={-1}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
          onError={() => setFailed(true)}
          data-testid="video-thumb-frame"
        />
      )}
      {badge && (
        <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-scrim px-2 py-0.5 text-caption font-semibold text-on-media" data-testid="video-thumb-badge">
          <Play className="h-3 w-3 fill-current" aria-hidden="true" />
          {formatDuration(media.durationMs)}
        </span>
      )}
    </span>
  )
}

/** Portrait, square and landscape as they are; only extreme shapes are held to a sensible box. */
/** How long a muted video's sound button says "Tap for sound" before it is the icon alone. */
export const CUE_LABEL_MS = 3000

export function clampRatio(r: number): number {
  if (!Number.isFinite(r) || r <= 0) return 16 / 9
  return Math.min(2.4, Math.max(0.5, r))
}

/** The player: no autoplay, nothing loaded before play, standard controls, never swiped away. */
/**
 * counted = false: the video plays but is never reported for a qualified completion (SP-PRODUCT-004 3.1: the original
 * shown on the take screen is a preview, not a new place to earn).
 */
/**
 * `bare` (design_v3's Cinema cards, v8/reactionCinema.tsx): the video alone, filling its box, with no controls of its
 * own (one control drives it and the video beside it) and never starting by itself. What counts is unchanged.
 */
export function PostVideo({ post, bleed = false, overlay, counted = true, bare = false }: { post: Post; bleed?: boolean; overlay?: ReactNode; counted?: boolean; bare?: boolean }) {
  const media = post.media as VideoMedia
  const ctx = useContext(Ctx)
  const api = useAppApi()
  const ref = useRef<HTMLVideoElement>(null)
  // SP-GAM-003: qualified video completion; only the server's result is ever said.
  const announce = useAnnounceAward()
  // UX-41: the award is counted once in the shared store and shown on the player (the float), by the server's amount.
  const legacyRetired = useConnection()?.legacyRetired === true
  const completion = useVideoCompletion(api, post, ref, (a) => announce(a, { postId: post.id, action: 'video_completion' }), counted, legacyRetired)
  // SP-PRODUCT-004 (video_autoplay): muted autoplay while on screen. Only playback after the member engages is passed
  // to the completion tracker, so autoplay alone never opens a session or reports anything (videoAutoplay.ts).
  const featuresState = useFeaturesState()
  const autoplayOn = featuresState?.videoAutoplay === true && counted && !bare
  const resumeAt = useRef<number | null>(null)
  const retried = useRef(false)
  const [broken, setBroken] = useState(false)
  // The shape the browser actually shows (BL-003): rotation applied, from the poster
  // before play and the video itself once it loads. Starts from the server's record.
  const [shown, setShown] = useState<number | null>(null)
  // SP-PRODUCT-007: without a poster, the branded placeholder shows until the video's first frame is drawn (the link
  // it was drawn from), instead of a dark box.
  const [frameOf, setFrameOf] = useState<string | null>(null)
  useEffect(() => {
    ctx.request(post.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post.id])
  const entry = ctx.get(post.id)
  const links = !entry || entry.state === 'loading' ? undefined : entry.links
  // An expired link (or a dropped connection): ask once for a fresh one and carry on where it stopped.
  // A second failure with a fresh link is a real playback failure: say so, with a way to try again.
  const failedAt = useRef(0)
  function failed() {
    // A link lasts 30 minutes, so a long video paused for a while can need a new one more than once. Two failures within a
    // minute are a video that can't be played.
    if (retried.current && Date.now() - failedAt.current < 60_000) {
      setBroken(true)
      return
    }
    retried.current = true
    failedAt.current = Date.now()
    resumeAt.current = ref.current?.currentTime ?? null
    ctx.request(post.id, true)
  }
  const ratio = clampRatio(shown ?? media.width / media.height)
  const frame = mediaFrameRatio(ratio)
  const posterUrl = links ? links.poster : null
  useEffect(() => {
    if (!posterUrl || typeof Image === 'undefined') return
    let live = true
    const img = new Image()
    img.onload = () => {
      if (live && img.naturalWidth > 0 && img.naturalHeight > 0) setShown(img.naturalWidth / img.naturalHeight)
    }
    img.src = posterUrl
    return () => {
      live = false
    }
  }, [posterUrl])
  const label = media.description ?? `Video by ${post.author.displayName}`
  const auto = useVideoAutoplay(ref, autoplayOn, !!links && !broken)
  // Test ads (ad_test_video, v8/videoAds.tsx): only once the member chose to play, over the paused video.
  const ads = useVideoAds(ref, post, counted && !bare && !bleed)
  // Playback hand-off (founder report, Dec 26; playbackHandoff.ts). The player whose post is the page (the post page)
  // carries on from where the same video was on the screen before (Home's card), playing if it was playing, with the
  // same sound; every other player (Home's card on Back) only takes the moment, and plays by the rules it has today.
  const lead = useIsPostPage(post.id)
  const handedOff = useRef<PlaybackHandoff | null | undefined>(undefined)
  // The poster (or the placeholder) stays over the player until the carried-on video shows its moment: no dark flash,
  // never a glimpse of the first second.
  const [covering, setCovering] = useState(false)
  const autoRef = useRef(auto)
  autoRef.current = auto
  const lastEl = useRef<{ el: HTMLVideoElement; src: string } | null>(null)
  useEffect(() => {
    if (ref.current && links) lastEl.current = { el: ref.current, src: links.src }
  })
  // Leaving the screen: where it was, for the next player of this post (a counted player only: previews and the
  // recorder's window keep their own clock).
  useEffect(
    () => () => {
      const last = lastEl.current
      if (!counted || !last) return
      const v = last.el
      if (v.ended) return
      writeHandoff(post.id, last.src, { time: Number(v.currentTime), muted: v.muted, playing: !v.paused, engaged: autoRef.current.engaged() })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  useEffect(() => {
    // Read once the switches are known, so a carried-on autoplay is decided by today's autoplay rules.
    if (!counted || !links || broken || featuresState === undefined || handedOff.current !== undefined) return
    const v = ref.current
    if (!v) return
    const h = takeHandoff(post.id, links.src)
    handedOff.current = h
    if (!h) return
    // The moment is set once the video knows its length (onLoadedMetadata), as after a refreshed link.
    resumeAt.current = h.time
    if (!lead || !h.playing) return
    // Started just after this effect, not inside it: with the switches known from the first frame (v8.3 Back) the read
    // runs in the commit that opened the post, and starting playback there (whose events the player handles) would run
    // React work inside React's own commit. A player that left the screen meanwhile starts nothing.
    queueMicrotask(() => {
      if (ref.current === v && v.isConnected) carryOn(v, h)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [links, broken, counted, featuresState])
  function carryOn(v: HTMLVideoElement, h: PlaybackHandoff) {
    let started = false
    if (h.engaged) {
      // The member was watching: it carries on as their play, exactly as pressing play here would (one session, the
      // same rules). The tap that opened the post lets it keep its sound where the browser allows; otherwise muted.
      autoRef.current.engage()
      setMutedByApp(v, h.muted)
      started = true
      const p = v.play()
      if (p && typeof p.catch === 'function')
        p.catch(() => {
          if (v.muted) return setCovering(false)
          setMutedByApp(v, true)
          const again = v.play()
          if (again && typeof again.catch === 'function') again.catch(() => setCovering(false))
        })
    } else {
      // Home was playing it by itself: the post page carries on by itself, counting nothing, as autoplay does.
      started = autoRef.current.continueByApp(h.muted)
    }
    if (started) setCovering(true)
  }
  // Founder request (Dec 26): a video playing without sound says so, without a tap: an always-visible sound button
  // ("Tap for sound" for its first seconds, then the icon) and a thin progress line, so it reads as a video. Turning the
  // sound on is the member's own action, exactly as the player's own volume control (it engages, as it always has).
  const [mutedPlay, setMutedPlay] = useState(false)
  const [cueLabel, setCueLabel] = useState(true)
  const [progress, setProgress] = useState(0)
  const syncCue = (v: HTMLVideoElement) => setMutedPlay(!v.paused && !v.ended && v.muted)
  useEffect(() => {
    if (!mutedPlay) return
    setCueLabel(true)
    const t = setTimeout(() => setCueLabel(false), CUE_LABEL_MS)
    return () => clearTimeout(t)
  }, [mutedPlay])
  function soundOn() {
    const v = ref.current
    if (!v) return
    try {
      if (v.volume === 0) v.volume = 1
    } catch {
      // A browser that fixes the level (iOS Safari): unmuting still applies.
    }
    v.muted = false
    // Said here too, inside the tap itself, so Safari lets the other videos play with sound.
    if (autoplayOn) chooseSound(true)
  }
  useEffect(() => {
    if (!covering) return
    const t = setTimeout(() => setCovering(false), 2500)
    return () => clearTimeout(t)
  }, [covering])
  // The member did something with the player: from now on it counts, as a member-started play always has.
  // Seeks the app makes itself (carrying on after a refreshed link): never the member's.
  const appSeek = useRef(false)
  // Only deliberate playback actions engage: pressing play, turning the sound on, or moving the timeline. Touches,
  // taps, swipes and keys that merely land on the player (scrolling past it, or Tab and arrow keys) never do.
  const engage = () => {
    if (counted && ref.current) markChosen(ref.current)
    if (auto.engage() && ref.current && !ref.current.paused && !ref.current.ended && !ads.before()) completion.onPlay()
  }
  return (
    <div className={bare ? 'absolute inset-0' : bleed ? undefined : 'mt-3'} data-no-swipe data-testid="post-video" onTouchStart={bare ? undefined : (e) => e.stopPropagation()} onPointerDown={bare ? undefined : (e) => e.stopPropagation()}>
      {/* SP-PRODUCT-007 media consistency: in a feed card the frame is the photo's frame (full width, same radius, same
          shape bounds and height cap), and the video fills it (cover, centred), never stretched; full screen shows it whole. Bleed players
          (the take screen's original, the floating reaction player) keep their own sizing. */}
      <div
        className={bare ? 'absolute inset-0 overflow-hidden bg-surface-media' : `relative mx-auto w-full max-w-full overflow-hidden bg-surface-media ${bleed ? '' : 'rounded-media'}`}
        style={bare ? undefined : bleed ? { aspectRatio: String(ratio), maxHeight: '75vh', width: `min(100%, calc(75vh * ${ratio.toFixed(4)}))` } : { aspectRatio: String(frame.ratio), maxHeight: MEDIA_MAX_HEIGHT }}
        data-ratio={ratio.toFixed(3)}
        data-frame={(bleed ? ratio : frame.ratio).toFixed(3)}
        data-media-frame={bleed ? undefined : 'video'}
      >
        {links === undefined && <div className="absolute inset-0 animate-pulse bg-on-media/10" aria-hidden="true" />}
        <span className="pointer-events-none absolute inset-x-0 bottom-1/3 h-0" aria-hidden="true">
          <PointsFloat target={{ postId: post.id, action: 'video_completion' }} />
        </span>
        {links === null && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-ink-100 p-4 text-center text-sm text-ink-700">
            <VideoOff className="h-6 w-6" aria-hidden="true" />
            <p>This video isn't available right now.</p>
            <button
              type="button"
              onClick={() => {
                retried.current = false
                ctx.request(post.id, true)
              }}
              className={buttonClass('secondary', 'sm')}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
            </button>
          </div>
        )}
        {links && broken && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-ink-100 p-4 text-center text-sm text-ink-700" role="alert" data-testid="post-video-error">
            <VideoOff className="h-6 w-6" aria-hidden="true" />
            <p>This video couldn't play. Check your connection and try again. If it keeps happening, report it with Send feedback.</p>
            <button
              type="button"
              onClick={() => {
                retried.current = false
                setBroken(false)
                ctx.request(post.id, true)
              }}
              className={buttonClass('secondary', 'sm')}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
            </button>
          </div>
        )}
        {links && !links.poster && frameOf !== links.src && <VideoPlaceholder testId="post-video-placeholder" />}
        {links && (
          <video
            ref={ref}
            // Without a poster, the browser shows the first frame instead of a blank player: it reads only
            // the start of the file (metadata), never the whole video, until the member presses play.
            src={links.poster ? links.src : `${links.src}#t=0.1`}
            poster={links.poster ?? undefined}
            controls={!bare && !ads.now}
            playsInline
            preload={links.poster ? 'none' : 'metadata'}
            aria-label={label}
            // SP-PRODUCT-007 correction (Dec 23): in a feed card the video fills the frame edge to edge (cover, centred),
            // the same rule as photos, with no coloured bands; full screen always shows the whole original (contain).
            // Bleed players (the floating reaction player, the take screen's original) keep contain.
            className={`absolute inset-0 h-full w-full ${bleed ? 'object-contain' : 'object-cover object-center [&:fullscreen]:object-contain [&:-webkit-full-screen]:object-contain'} ${links.poster || frameOf === links.src ? 'bg-surface-media' : 'bg-transparent'}`}
            data-fit={bleed ? 'contain' : 'cover'}
            onLoadedData={() => setFrameOf(links.src)}
            onError={() => {
              setCovering(false)
              failed()
            }}
            {...measured(post.id)}
            data-autoplay={autoplayOn ? (auto.autoplayed ? 'played' : 'ready') : undefined}
            onPlay={(e) => {
              syncCue(e.currentTarget)
              setFrameOf(links.src)
              if (auto.takeProgrammaticPlay()) return
              auto.engage()
              if (counted) markChosen(e.currentTarget)
              if (ads.before()) return
              completion.onPlay()
            }}
            onTimeUpdate={(e) => {
              if (mutedPlay) {
                const v = e.currentTarget
                const total = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : media.durationMs / 1000
                setProgress(total > 0 ? Math.min(1, Math.max(0, v.currentTime / total)) : 0)
              }
              if (auto.engaged()) {
                completion.onTimeUpdate()
                ads.onTime(e.currentTarget)
              }
            }}
            onPause={(e) => {
              syncCue(e.currentTarget)
              if (auto.engaged()) completion.onPause()
            }}
            onSeeking={(e) => {
              ads.onSeek(e.currentTarget)
              if (appSeek.current) appSeek.current = false
              else if (!auto.engaged()) engage()
              if (auto.engaged()) completion.onSeeking()
            }}
            onEnded={(e) => {
              syncCue(e.currentTarget)
              if (auto.engaged()) completion.onEnded()
              ads.onEnded()
            }}
            onPlaying={() => resumeAt.current === null && setCovering(false)}
            onSeeked={() => setCovering(false)}
            onVolumeChange={(e) => {
              syncCue(e.currentTarget)
              if (auto.takeAppVolumeChange()) return
              // The member's own: the videos after this one follow it.
              if (autoplayOn) chooseSound(!e.currentTarget.muted)
              if (!e.currentTarget.muted) engage()
            }}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget
              if (v.videoWidth > 0 && v.videoHeight > 0) setShown(v.videoWidth / v.videoHeight)
              if (resumeAt.current !== null) {
                appSeek.current = true
                e.currentTarget.currentTime = resumeAt.current
                resumeAt.current = null
              }
            }}
            data-testid="post-video-player"
          />
        )}
        {links && !broken && !ads.now && ads.breaks.length > 0 && <VideoAdMarks video={ref.current} breaks={ads.breaks} lengthMs={media.durationMs} chosen={auto.engaged} />}
        {ads.now && <VideoAd key={ads.now.key} ads={ads} ad={ads.now.ad} sound={ref.current?.muted === false} />}
        {links && mutedPlay && !broken && !bare && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                soundOn()
              }}
              aria-label="Turn sound on"
              title="Turn sound on"
              className={`absolute bottom-[52px] right-2.5 z-[2] inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full bg-black/65 px-3 text-caption font-semibold text-white shadow-sm backdrop-blur-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white`}
              data-testid="post-video-sound-cue"
              data-label={cueLabel && !bleed ? 'on' : 'off'}
            >
              <VolumeX className="size-5 shrink-0" aria-hidden="true" />
              {cueLabel && !bleed && <span data-testid="post-video-sound-cue-label">Tap for sound</span>}
            </button>
            <span className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-[3px] bg-black/35" aria-hidden="true" data-testid="post-video-progress">
              <span className="block h-full bg-white/90" style={{ width: `${(progress * 100).toFixed(1)}%` }} />
            </span>
          </>
        )}
        {links &&
          covering &&
          (links.poster ? (
            <img
              src={links.poster}
              alt=""
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 h-full w-full ${bleed ? 'object-contain' : 'object-cover object-center'} bg-surface-media`}
              data-testid="post-video-handoff-cover"
            />
          ) : (
            <span className="pointer-events-none">
              <VideoPlaceholder testId="post-video-handoff-cover" />
            </span>
          ))}
        {/*
          SP-UX-002 v1.3 S2 (ux13_post_layout): the eye at the video's left edge, held just above the browser's own
          controls bar so it never covers play, the timeline or the volume.
        */}
        {overlay && (
          <div className="pointer-events-none absolute bottom-[52px] left-2.5 z-[1]" data-testid="media-overlay">
            {overlay}
          </div>
        )}
      </div>
      {/* The player shows the duration itself; the line stays for screen readers only (SP-PRODUCT-007 correction). */}
      <p className="sr-only" data-testid="post-video-duration">Video, {formatDuration(media.durationMs)}</p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Preparing and uploading one video (the composer and the device test page).

export type VideoJob = {
  stage: Stage | 'idle' | 'failed'
  progress: number
  error: unknown
  result: PipelineResult | null
  fileName: string | null
  fileType: string | null
  fileBytes: number | null
}
const IDLE: VideoJob = { stage: 'idle', progress: 0, error: null, result: null, fileName: null, fileType: null, fileBytes: null }

export function useVideoJob(purpose: VideoPurpose, limits?: OriginalLimits | null) {
  const api = useAppApi()
  const [job, setJob] = useState<VideoJob>(IDLE)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const start = useCallback(
    async (file: File): Promise<PipelineResult | null> => {
      abort.current?.abort()
      const ctl = new AbortController()
      abort.current = ctl
      setJob({ ...IDLE, stage: 'checking', fileName: file.name, fileType: file.type || null, fileBytes: file.size })
      try {
        const result = await prepareAndUpload(
          api,
          file,
          purpose,
          {
            stage: (s) => !ctl.signal.aborted && setJob((j) => ({ ...j, stage: s, progress: 0 })),
            progress: (p) => !ctl.signal.aborted && setJob((j) => ({ ...j, progress: p })),
          },
          ctl.signal,
          undefined,
          { maxSeconds: limits?.maxSeconds, maxBytes: limits?.maxBytes, maxSourceBytes: limits?.maxSourceBytes },
        )
        if (ctl.signal.aborted) return null
        setJob((j) => ({ ...j, stage: 'done', progress: 1, result }))
        return result
      } catch (e) {
        if (abort.current === ctl) setJob((j) => ({ ...j, stage: 'failed', error: ctl.signal.aborted ? new AppApiError('video_canceled') : e }))
        return null
      }
    },
    [api, purpose, limits?.maxSeconds, limits?.maxBytes, limits?.maxSourceBytes],
  )
  const cancel = useCallback(() => {
    abort.current?.abort()
    setJob((j) => (j.stage === 'done' || j.stage === 'idle' ? j : { ...j, stage: 'failed', error: new AppApiError('video_canceled') }))
  }, [])
  const reset = useCallback(() => {
    abort.current?.abort()
    abort.current = null
    setJob(IDLE)
  }, [])
  return { job, start, cancel, reset }
}

const STAGE_TEXT: Record<string, string> = {
  checking: 'Checking your video…',
  converting: 'Preparing your video…',
  uploading: 'Uploading your video…',
  verifying: 'Making sure it plays everywhere…',
}
export const busyStage = (s: VideoJob['stage']) => s === 'checking' || s === 'converting' || s === 'uploading' || s === 'verifying'

/** Progress for a video on its way, with Cancel; or the ready video with Remove. */
export function VideoProgress({ job, onCancel, onRemove }: { job: VideoJob; onCancel: () => void; onRemove: () => void }) {
  const busy = busyStage(job.stage)
  const pct = Math.round(job.progress * 100)
  return (
    <div className="space-y-2 rounded-2xl bg-paper p-3" data-testid="video-attachment">
      <p className="flex items-center gap-2 text-sm font-semibold text-ink-900">
        <Clapperboard className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">{job.fileName ?? 'Your video'}</span>
      </p>
      {busy && (
        <>
          <p role="status" className="text-sm text-ink-700">
            {STAGE_TEXT[job.stage]}
            {(job.stage === 'converting' || job.stage === 'uploading') && ` ${pct}%`}
          </p>
          {(job.stage === 'converting' || job.stage === 'uploading') && (
            <UploadBadge value={job.progress} label={job.stage === 'converting' ? 'Preparing' : 'Uploading'} size={48} testId="video-progress" />
          )}
          {job.stage === 'converting' && <p className="text-meta text-ink-600">Please keep this page open until it's done.</p>}
          <button type="button" onClick={onCancel} className={buttonClass('secondary', 'sm') + ' h-11'}>
            <X className="h-4 w-4" aria-hidden="true" /> Cancel
          </button>
        </>
      )}
      {job.stage === 'done' && job.result && (
        <>
          <p role="status" className="text-sm text-ink-700">
            Ready to post: {formatDuration(job.result.verified.durationMs)}, {job.result.verified.width} x {job.result.verified.height}.
          </p>
          {job.result.prepared.dropped.some((d) => d.startsWith('audio')) && (
            <p className="text-meta text-ink-600">
              This browser couldn't keep the sound, so the video will play without it. Remove it if you'd rather try another device.
            </p>
          )}
          <button type="button" onClick={onRemove} className={buttonClass('secondary', 'sm') + ' h-11'}>
            <X className="h-4 w-4" aria-hidden="true" /> Remove video
          </button>
        </>
      )}
      {job.stage === 'failed' && (
        <>
          <Message tone="error">{messageFor(job.error)}</Message>
          <button type="button" onClick={onRemove} className={buttonClass('secondary', 'sm') + ' h-11'}>
            <X className="h-4 w-4" aria-hidden="true" /> Remove video
          </button>
        </>
      )}
    </div>
  )
}

export const VIDEO_ACCEPT = 'video/mp4,video/quicktime,video/*'

// ---------------------------------------------------------------------------
// The device test page (/app/video-test): the founder and testers only.

type TestRun = { at: string; file: string; type: string; sourceBytes: number; summary: string; pass: boolean; uploadId: string | null }

function deviceLine(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const webcodecs = typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined'
  return `Device: ${ua}\nWebCodecs: ${webcodecs ? 'yes' : 'no'}; screen ${typeof screen !== 'undefined' ? `${screen.width}x${screen.height}` : 'unknown'}`
}

export function VideoTestPage() {
  const api = useAppApi()
  const status = useVideoStatus()
  const [ready, setReady] = useState<VideoStatus | null | undefined>(undefined)
  const { job, start, cancel, reset } = useVideoJob('device_test', status ?? ready)
  const inputRef = useRef<HTMLInputElement>(null)
  const [runs, setRuns] = useState<TestRun[]>([])
  const [play, setPlay] = useState<VideoLinks | null>(null)
  const [playError, setPlayError] = useState<unknown>(null)
  const [copied, setCopied] = useState(false)
  const summaryId = useId()
  useEffect(() => {
    if (status) setReady(status)
    else
      api.videoStatus().then(
        (s) => setReady(s),
        () => setReady(null),
      )
  }, [api, status])

  async function choose(file: File | undefined) {
    if (!file) return
    setPlay(null)
    setPlayError(null)
    setCopied(false)
    const result = await start(file)
    if (inputRef.current) inputRef.current.value = ''
    setRuns((r) => [...r, runLine(file, result)])
  }
  function runLine(file: File, result: PipelineResult | null): TestRun {
    const base = { at: new Date().toISOString(), file: file.name, type: file.type || 'unknown type', sourceBytes: file.size }
    if (!result) return { ...base, summary: '', pass: false, uploadId: null }
    const c = result.prepared.check
    return {
      ...base,
      pass: true,
      uploadId: result.uploadId,
      summary: [
        `Received: ${c.container}, ${c.codec ?? 'unknown codec'}, ${c.width}x${c.height}, ${formatSeconds(c.seconds * 1000)}, ${formatMb(c.bytes)}, sound ${c.audioCodec ?? 'none'}`,
        `Check ${formatSeconds(result.ms.check)}; Convert ${result.prepared.converted ? formatSeconds(result.ms.convert) : 'not needed'}; Upload ${formatSeconds(result.ms.upload)}; Server check ${formatSeconds(result.ms.verify)}`,
        `Sent: ${result.verified.width}x${result.verified.height}, ${formatSeconds(result.verified.durationMs)}, ${formatMb(result.verified.bytes)}, poster ${result.poster ? 'yes' : 'no'}${result.prepared.dropped.length ? `, left out: ${result.prepared.dropped.join(', ')}` : ''}`,
      ].join('\n'),
    }
  }
  // The latest run's message, once it failed.
  const lastFailed = job.stage === 'failed' ? messageFor(job.error) : null
  const results = [
    deviceLine(),
    ...runs.map(
      (r, i) =>
        `Run ${i + 1}: ${r.file} (${r.type}, ${formatMb(r.sourceBytes)}): ${r.pass ? 'Pass' : `Did not pass${i === runs.length - 1 && lastFailed ? `: ${lastFailed}` : ''}`}${r.summary ? `\n${r.summary}` : ''}`,
    ),
  ].join('\n\n')

  async function playLatest() {
    const last = [...runs].reverse().find((r) => r.uploadId)
    if (!last?.uploadId) return
    setPlayError(null)
    try {
      setPlay(await api.videoTestLink(last.uploadId))
    } catch (e) {
      setPlayError(e)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(results)
      setCopied(true)
    } catch {
      // Fall back to selecting the text so it can be copied by hand.
      const el = document.getElementById(summaryId) as HTMLTextAreaElement | null
      el?.select()
    }
  }

  return (
    <>
      <NavBack parent="/app/profile">
        <Link to="/app/profile" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Profile
        </Link>
      </NavBack>
      <PageHeader
        title="Video device test"
        subtitle="Check that videos work on this phone or computer. Nothing here is published, and test uploads are deleted after 24 hours."
      />
      {ready === undefined && <Spinner label="Loading…" />}
      {ready === null && <Message tone="info">Video posts aren't available on this database yet.</Message>}
      {ready && !ready.canTest && <Message tone="info">The video device test is for the founder and testers.</Message>}
      {ready && ready.canTest && (
        <div className="space-y-4">
          <Card className="space-y-3 p-5">
            <h2 className="font-display text-lg font-extrabold text-ink-900">1. Choose a video</h2>
            <p className="text-body text-ink-700">
              Up to {Math.floor(originalMaxSeconds(ready.maxSeconds) / 60)} minutes. The page checks it, prepares it if needed, uploads it privately and asks the server to check it. Keep the page open while it
              works.
            </p>
            <input
              ref={inputRef}
              type="file"
              accept={VIDEO_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => void choose(e.target.files?.[0])}
              data-testid="video-test-input"
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={busyStage(job.stage)}
              className={buttonClass('primary', 'md') + ' min-h-11'}
            >
              <Clapperboard className="h-4 w-4" aria-hidden="true" /> Choose a video
            </button>
            {job.stage !== 'idle' && <VideoProgress job={job} onCancel={cancel} onRemove={reset} />}
          </Card>
          <Card className="space-y-3 p-5">
            <h2 className="font-display text-lg font-extrabold text-ink-900">2. Check, Convert, Upload</h2>
            {runs.length === 0 ? (
              <p className="text-body text-ink-700">The times show here after your first video.</p>
            ) : (
              <ol className="space-y-3 text-body text-ink-800" aria-label="Test runs">
                {runs.map((r, i) => (
                  <li key={i} className="rounded-2xl bg-paper p-3">
                    <p className="font-semibold">
                      {r.file}: {r.pass ? 'Pass' : 'Did not pass'}
                    </p>
                    {r.summary && <p className="mt-1 whitespace-pre-wrap break-words">{r.summary}</p>}
                    {!r.pass && i === runs.length - 1 && lastFailed && <p className="mt-1">{lastFailed}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Card>
          <Card className="space-y-3 p-5">
            <h2 className="font-display text-lg font-extrabold text-ink-900">3. Play</h2>
            <button
              type="button"
              onClick={() => void playLatest()}
              disabled={!runs.some((r) => r.uploadId)}
              className={buttonClass('secondary', 'md') + ' min-h-11'}
            >
              Play the uploaded clip
            </button>
            {play && (
              <div data-no-swipe onTouchStart={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
                <video
                  src={play.src}
                  poster={play.poster ?? undefined}
                  controls
                  playsInline
                  preload="none"
                  aria-label="Your test video"
                  className="max-h-[70vh] w-full rounded-2xl bg-surface-media"
                  data-testid="video-test-player"
                />
                <p className="mt-1 text-meta text-ink-600">Press play. Did it play with sound?</p>
              </div>
            )}
            {playError !== null && <Message tone="error">{messageFor(playError)}</Message>}
          </Card>
          <Card className="space-y-3 p-5">
            <h2 className="font-display text-lg font-extrabold text-ink-900">4. Results</h2>
            <label htmlFor={summaryId} className="block text-sm font-semibold text-ink-800">
              Summary to send to the Splitpost team
            </label>
            <textarea
              id={summaryId}
              readOnly
              value={results}
              rows={8}
              className="block w-full resize-y rounded-2xl border border-ink-200 bg-white px-3 py-2 font-mono text-caption leading-relaxed text-ink-900"
            />
            <button type="button" onClick={() => void copy()} className={buttonClass('primary', 'md') + ' min-h-11'}>
              <Copy className="h-4 w-4" aria-hidden="true" /> Copy results
            </button>
            {copied && <Message tone="success">Copied. Paste it into Feedback (Problem, Create) or send it to the team.</Message>}
          </Card>
        </div>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Control Center: device tests, the storage cap and readiness (founder).

/** Tells the switches panel (control.tsx) to look again. Kept here so the two panels share no import cycle. */
const VIDEO_READINESS_EVENT = 'splitpost:video-readiness'

const DEVICES: Array<{ value: DeviceKind; label: string }> = [
  { value: 'iphone_safari', label: 'iPhone Safari' },
  { value: 'android_chrome', label: 'Android Chrome' },
  { value: 'desktop', label: 'Computer' },
]
const field = 'mt-1 block min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-base text-ink-900'

export function VideoReadinessPanel() {
  const api = useAppApi()
  const [s, setS] = useState<FounderVideoStatus | null | undefined>(undefined)
  const [device, setDevice] = useState<DeviceKind>('iphone_safari')
  const [passed, setPassed] = useState<'yes' | 'no'>('yes')
  const [notes, setNotes] = useState('')
  const [cap, setCap] = useState('50')
  const [reason, setReason] = useState('')
  const deviceId = useId()
  const [error, setError] = useState<unknown>(null)
  const [done, setDone] = useState<string | null>(null)
  const load = useCallback(
    () =>
      api.founderVideoStatus().then(
        (x) => {
          setS(x)
          if (x?.capBytes) setCap(String(Math.round(x.capBytes / 1073741824)))
        },
        (e) => (setError(e), setS(null)),
      ),
    [api],
  )
  useEffect(() => {
    void load()
  }, [load])
  if (s === undefined) return <Spinner label="Loading video readiness…" />
  if (!s) return error ? <Message tone="error">{messageFor(error)}</Message> : null
  async function record(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setDone(null)
    try {
      await api.founderRecordDeviceTest(device, passed === 'yes', notes)
      setNotes('')
      setDone('Device test recorded.')
      await load()
      window.dispatchEvent(new Event(VIDEO_READINESS_EVENT))
    } catch (err) {
      setError(err)
    }
  }
  async function saveCap(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setDone(null)
    const gb = Number(cap)
    if (!Number.isInteger(gb) || gb < 1 || gb > 1000) {
      setError(new AppApiError('invalid_request'))
      return
    }
    try {
      await api.founderSetVideoCap(gb)
      setDone('Video storage cap saved.')
      await load()
      window.dispatchEvent(new Event(VIDEO_READINESS_EVENT))
    } catch (err) {
      setError(err)
    }
  }
  async function stop(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setDone(null)
    try {
      await api.founderVideoEmergencyStop(reason)
      setReason('')
      setDone('All video is stopped: no new uploads and no playback.')
      await load()
      window.dispatchEvent(new Event(VIDEO_READINESS_EVENT))
    } catch (err) {
      setError(err)
    }
  }
  const capText = s.capBytes === null ? 'not set' : `${formatMb(s.usedBytes)} of ${Math.round(s.capBytes / 1073741824)} GB`
  const share = s.capBytes ? s.usedBytes / s.capBytes : 0
  return (
    <div data-testid="video-readiness-panel">
      <Card className="space-y-3 p-5">
        <h2 className="font-display text-lg font-extrabold text-ink-900">Video posts</h2>
        <p className="text-body text-ink-700">
          Video posts can be switched on once the storage cap is set. Device tests are optional and kept for diagnosing problems members report. The test page is{' '}
          <Link to="/app/video-test" className="font-semibold text-brand-700 underline">
            Video device test
          </Link>
          .
        </p>
        <dl className="grid grid-cols-1 gap-2 text-sm min-[400px]:grid-cols-2">
          {DEVICES.map((d) => {
            const r = s.latest[d.value]
            return (
              <div key={d.value}>
                <dt className="text-ink-500">{d.label}</dt>
                <dd className="font-semibold text-ink-900">{r ? (r.passed ? 'Passed' : 'Did not pass') : 'Not tested yet'}</dd>
              </div>
            )
          })}
          <div>
            <dt className="text-ink-500">Video storage</dt>
            <dd className="font-semibold text-ink-900">{capText}</dd>
          </div>
          <div>
            <dt className="text-ink-500">Ready to switch on</dt>
            <dd className="font-semibold text-ink-900">{s.ready ? 'Yes' : 'Not yet'}</dd>
          </div>
          <div>
            <dt className="text-ink-500">New video uploads</dt>
            <dd className="font-semibold text-ink-900">
              {s.enabled ? 'On' : 'Off'} ({s.videoPosts} live)
            </dd>
          </div>
          <div>
            <dt className="text-ink-500">Video playback</dt>
            <dd className="font-semibold text-ink-900">{s.playbackEnabled ? 'On' : 'Off'}</dd>
          </div>
          <div>
            <dt className="text-ink-500">Delivered, last 7 days (estimate)</dt>
            <dd className="font-semibold text-ink-900">
              {formatMb(s.delivery7d.videoBytes)} across {s.delivery7d.links} video {s.delivery7d.links === 1 ? 'link' : 'links'} issued
            </dd>
          </div>
          <div>
            <dt className="text-ink-500">Delivered, last 30 days (estimate)</dt>
            <dd className="font-semibold text-ink-900">
              {formatMb(s.delivery30d.videoBytes)} across {s.delivery30d.links} video {s.delivery30d.links === 1 ? 'link' : 'links'} issued
            </dd>
          </div>
        </dl>
        <p className="text-meta text-ink-600">
          Delivery is an upper estimate, not a play count: a link is issued when a video post is shown (and again after a refresh or a retry), and each counts the whole video, whether or not it is played. Exact bandwidth is on the Supabase project's Usage page. Turn uploads and playback on or
          off separately under Operational switches.
        </p>
        {share >= 0.8 ? (
          <Message tone="error">Video storage is over 80% of the cap. Consider pausing new video uploads.</Message>
        ) : share >= 0.5 ? (
          <Message tone="info">Video storage is over half of the cap.</Message>
        ) : null}
        <form onSubmit={record} className="space-y-3 rounded-2xl bg-paper p-4" aria-labelledby="device-test-title">
          <h3 id="device-test-title" className="font-semibold text-ink-900">
            Record a device test
          </h3>
          <div>
            <label htmlFor={deviceId} className="block text-sm font-semibold text-ink-800">
              Device
            </label>
            <select id={deviceId} value={device} onChange={(e) => setDevice(e.target.value as DeviceKind)} className={field}>
              {DEVICES.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>
          <fieldset>
            <legend className="text-sm font-semibold text-ink-800">Result</legend>
            <div className="mt-1 flex flex-wrap gap-4">
              {(['yes', 'no'] as const).map((v) => (
                <label key={v} className="inline-flex min-h-11 items-center gap-2 text-body text-ink-900">
                  <input type="radio" name="device-test-result" value={v} checked={passed === v} onChange={() => setPassed(v)} className="h-5 w-5" />
                  {v === 'yes' ? 'Passed' : 'Did not pass'}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm font-semibold text-ink-800">
            Notes (paste the results from the test page)
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={2000}
              rows={4}
              className="mt-1 block w-full rounded-xl border border-ink-200 bg-white px-3 py-2 text-base text-ink-900"
            />
          </label>
          <button type="submit" className={buttonClass('primary', 'md') + ' min-h-11'}>
            Record result
          </button>
        </form>
        <form onSubmit={saveCap} className="flex flex-wrap items-end gap-3 rounded-2xl bg-paper p-4">
          <label className="block min-w-0 flex-1 text-sm font-semibold text-ink-800">
            Video storage cap (GB)
            <input inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} className={field} />
          </label>
          <button type="submit" className={buttonClass('secondary', 'md') + ' min-h-11'}>
            Save cap
          </button>
        </form>
        <form onSubmit={stop} className="space-y-2 rounded-2xl border border-danger/30 bg-danger-tint p-4" aria-labelledby="video-emergency-title">
          <h3 id="video-emergency-title" className="font-semibold text-ink-900">
            Emergency stop
          </h3>
          <p className="text-body text-ink-700">Turns off new uploads and playback together, at once, for everyone. Turn each back on under Operational switches.</p>
          <label className="block text-sm font-semibold text-ink-800">
            Reason (recorded)
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={280} className={field} />
          </label>
          <button type="submit" className={buttonClass('danger', 'md') + ' min-h-11'} disabled={!s.enabled && !s.playbackEnabled}>
            Stop all video now
          </button>
        </form>
        {done && <Message tone="success">{done}</Message>}
        {error !== null && <Message tone="error">{messageFor(error)}</Message>}
        {s.recent.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-brand-700">Recorded tests</summary>
            <ul className="mt-2 space-y-1 text-meta text-ink-700">
              {s.recent.map((r, i) => (
                <li key={i} className="break-words">
                  {new Date(r.at).toLocaleString()}: {DEVICES.find((d) => d.value === r.device)?.label ?? r.device}, {r.passed ? 'passed' : 'did not pass'}
                  {r.notes ? `. ${r.notes.split('\n')[0].slice(0, 160)}` : ''}
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>
    </div>
  )
}

/** Moderators: the reported video, while the report keeps it. */
const PIECE_PLACE: Record<string, string> = { before: 'Before the original', after: 'After the original', alongside: 'Alongside the original', pause: 'At a pause' }

/**
 * SP-PRODUCT-004 (20270128400000): moderators see a reported sequenced take as it was reported: every piece, in
 * order, clips playable while the report keeps them and lines of text as written.
 */
export function ReportTakePieces({ reportId }: { reportId: string }) {
  const api = useAppApi()
  const [pieces, setPieces] = useState<ReportTakePiece[] | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    if (!api.modReportTakePieces) {
      setPieces(null)
      return
    }
    api.modReportTakePieces(reportId).then(
      (x) => live && setPieces(x),
      () => live && setPieces(null),
    )
    return () => {
      live = false
    }
  }, [api, reportId])
  if (pieces === undefined) return null
  if (pieces === null || pieces.length === 0)
    return <p className="mt-2 text-meta text-ink-500" data-testid="report-take-pieces-none">This reaction had pieces, but they could not be shown.</p>
  return (
    <section className="mt-3 space-y-2" aria-label="The reaction's pieces, in order" data-testid="report-take-pieces">
      <p className="text-meta font-semibold text-ink-700">The reaction's pieces, in order</p>
      <ol className="space-y-2">
        {pieces.map((p) => (
          <li key={p.piece} className="rounded-xl border border-hairline bg-card p-3" data-testid="report-take-piece" data-placement={p.placement}>
            <p className="text-meta text-ink-500">
              {p.piece}. {PIECE_PLACE[p.placement] ?? p.placement}
              {p.atMs !== null && p.placement !== 'before' && p.placement !== 'after' ? ` at ${formatDuration(p.atMs)}` : ''}
              {p.durationMs !== null ? ` · ${formatDuration(p.durationMs)}` : ''}
            </p>
            {p.body && <p className="mt-1 whitespace-pre-wrap break-words text-body text-ink-900">{p.body}</p>}
            {p.video && (
              <video src={p.video.src} poster={p.video.poster ?? undefined} controls playsInline preload="none" aria-label={`Piece ${p.piece}`} className="mt-1 max-h-72 w-full rounded-xl bg-surface-media" />
            )}
            {!p.body && !p.video && <p className="mt-1 text-meta text-ink-500">The clip is no longer kept.</p>}
          </li>
        ))}
      </ol>
      <p className="text-meta text-ink-500">Kept as evidence while this report is kept.</p>
    </section>
  )
}

export function ReportVideo({ reportId }: { reportId: string }) {
  const api = useAppApi()
  const [v, setV] = useState<VideoLinks | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    api.modReportVideo(reportId).then(
      (x) => live && setV(x),
      () => live && setV(null),
    )
    return () => {
      live = false
    }
  }, [api, reportId])
  if (!v) return null
  return (
    <figure className="mt-2 space-y-1" data-no-swipe>
      <video
        src={v.src}
        poster={v.poster ?? undefined}
        controls
        playsInline
        preload="none"
        aria-label="The reported video"
        className="max-h-96 w-full rounded-xl bg-surface-media"
      />
      <figcaption className="text-meta text-ink-500">The reported video. Kept as evidence while this report is kept.</figcaption>
    </figure>
  )
}
