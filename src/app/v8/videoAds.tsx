import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { ExternalLink, Info } from 'lucide-react'
import { Sheet } from '../../components/ui'
import type { Post, VideoAdPlan } from '../api'
import { useAppApi } from '../AppApiContext'
import { useFeaturesState } from '../onboarding'
import { registerSessionCache } from '../sessionCaches'
import { adSite, firstAd, type VideoAdCopy } from '../testAds'
import { useAdPreview } from './testAdPreview'
import { outLink } from './testAdCard'

/**
 * Test ads in videos (ad_test_video; founder, Dec 31, 2026; docs/VIDEO-ADS.md). The database says where they go in a video and which
 * (app_ad_video): before it, and at whole minutes in it. They only ever start because the member chose to play the video, or because
 * playback they chose reached that minute; never for a video Home plays by itself, a reaction or the member's own.
 *
 * The video is paused under the ad and carries on from the same moment after it. An ad that can't play, or an answer that never
 * comes, is passed over: a member never waits for an ad. The video completion (videoSession.ts) only sees the video pause.
 */
export const SKIP_AFTER = 5
/** Longer than this before an ad plays, and the video goes on without it. */
export const AD_WAIT_MS = 6000
/** In view while playing for this long is a viewable one (seconds). */
const VIEWED_AFTER = 2
/** This much of the video after an ad means they went on with it (seconds). */
const WENT_ON_AFTER = 10
/** No ads in anything shorter: the database's rule, checked here so shorter videos never ask. */
const SHORTEST_MS = 180_000

type Mark = 'start' | 'view' | 'finish' | 'skip' | 'click' | 'hide' | 'went_on' | 'fail'

/** Each video's plan and the places already used, until the app closes: going to the post and back never brings an ad twice. */
type Kept = { plan: VideoAdPlan | null; done: Set<number> }
const kept = new Map<string, Kept>()
let lastAd: string | null = null
registerSessionCache(() => {
  kept.clear()
  lastAd = null
})

export type VideoAds = {
  /** The member chose to play it: true when an ad comes first (the video is paused, and plays by itself afterwards). */
  before: () => boolean
  /** The video moved on. */
  onTime: (v: HTMLVideoElement) => void
  onSeek: (v: HTMLVideoElement) => void
  onEnded: () => void
  /** The ad on screen, for <VideoAd>. */
  now: { key: string; ad: VideoAdCopy } | null
  mark: (what: Mark, seconds?: number) => void
  done: (how: 'finish' | 'skip' | 'hide' | 'fail', seconds?: number) => void
  preview: boolean
  /** The moments in the video (seconds) where an ad is still to come. */
  breaks: number[]
}

export function useVideoAds(ref: RefObject<HTMLVideoElement | null>, post: Post, can: boolean): VideoAds {
  const api = useAppApi()
  const on = useFeaturesState()?.adTestVideo === true
  const { state } = useAdPreview()
  const preview = state === 'on'
  const length = post.media?.kind === 'video' ? post.media.durationMs : 0
  const asks = can && length >= SHORTEST_MS && !!api.adVideo && (preview || (state === 'off' && on && !post.isMine))
  const key = `${preview ? 'preview:' : ''}${post.id}`
  const [now, setNow] = useState<{ id: string; ad: VideoAdCopy; full: boolean } | null>(null)
  const nowRef = useRef(now)
  // The plan is kept outside React: its arrival draws the marks (VideoAdMarks).
  const [, arrived] = useState(0)
  nowRef.current = now
  // Each step waits for the one before, so nothing is marked on a row that isn't there yet.
  const line = useRef<Promise<void>>(Promise.resolve())
  const at = useRef(0)
  /** After an ad: how much of the video has played since. */
  const after = useRef<{ id: string; played: number } | null>(null)

  useEffect(() => {
    if (!asks || kept.has(key)) return
    const k: Kept = { plan: null, done: new Set() }
    kept.set(key, k)
    api.adVideo!(post.id, preview).then(
      (p) => {
        k.plan = p
        arrived((n) => n + 1)
      },
      () => {
        // Asked again the next time this video is on screen.
        kept.delete(key)
      },
    )
  }, [api, asks, key, post.id, preview])

  const send = useCallback(
    (id: string, what: Mark, seconds?: number) => {
      if (preview) return
      line.current = line.current.then(() => api.adVideoMark?.(id, what, seconds))
    },
    [api, preview],
  )
  const start = (spot: number): boolean => {
    const v = ref.current
    const k = kept.get(key)
    if (!asks || !v || !k?.plan || k.done.has(spot) || k.plan.spots[spot] === undefined || k.plan.ads.length === 0) return false
    k.done.add(spot)
    const ad = k.plan.ads[firstAd(k.plan.ads.map((a) => a.id), lastAd, Math.random())]
    lastAd = ad.id
    const id = crypto.randomUUID()
    const full = leaveFullScreen(v)
    v.pause()
    after.current = null
    if (!preview) line.current = line.current.then(() => api.adVideoShown?.(id, post.id, ad.id, spot))
    setNow({ id, ad, full })
    return true
  }
  const wentOn = () => {
    if (!after.current) return
    send(after.current.id, 'went_on')
    after.current = null
  }

  const plan = asks ? kept.get(key) : undefined
  return {
    breaks: plan?.plan?.ads.length ? plan.plan.spots.flatMap((m, i) => (i > 0 && !plan.done.has(i) ? [m * 60] : [])) : [],
    before: () => {
      // Something else (a headset, the keyboard) pressed play under the ad: the ad stays.
      if (nowRef.current) {
        ref.current?.pause()
        return true
      }
      return start(0)
    },
    onTime: (v) => {
      const from = at.current
      const moved = v.currentTime - from
      at.current = v.currentTime
      if (nowRef.current || moved <= 0 || moved > 2 * Math.max(1, v.playbackRate || 1)) return
      if (after.current && (after.current.played += moved) >= WENT_ON_AFTER) wentOn()
      const spots = kept.get(key)?.plan?.spots ?? []
      for (let i = 1; i < spots.length; i++) if (from < spots[i] * 60 && v.currentTime >= spots[i] * 60 && start(i)) return
    },
    onSeek: (v) => {
      at.current = v.currentTime
    },
    onEnded: wentOn,
    now: now && { key: now.id, ad: now.ad },
    mark: (what, seconds) => now && send(now.id, what, seconds),
    done: (how, seconds) => {
      const was = nowRef.current
      if (!was) return
      nowRef.current = null
      send(was.id, how, seconds)
      if (how === 'hide') kept.forEach((k) => k.plan && (k.plan = { ...k.plan, ads: k.plan.ads.filter((a) => a.id !== was.ad.id) }))
      setNow(null)
      if (how !== 'fail') after.current = { id: was.id, played: 0 }
      const v = ref.current
      if (!v) return
      at.current = v.currentTime
      // Only a tap can bring the full screen back.
      if (was.full && how === 'skip') enterFullScreen(v)
      const p = v.play()
      // The browser wants a tap: the video waits, with its own play button.
      if (p && typeof p.catch === 'function') p.catch(() => {})
    },
    preview,
  }
}

type OldFullScreen = HTMLVideoElement & { webkitDisplayingFullscreen?: boolean; webkitExitFullscreen?: () => void; webkitEnterFullscreen?: () => void }
function leaveFullScreen(el: HTMLVideoElement): boolean {
  const v = el as OldFullScreen
  if (document.fullscreenElement === v) {
    void document.exitFullscreen().catch(() => {})
    return true
  }
  if (!v.webkitDisplayingFullscreen) return false
  v.webkitExitFullscreen?.()
  return true
}
function enterFullScreen(el: HTMLVideoElement) {
  const v = el as OldFullScreen
  try {
    if (v.requestFullscreen) void v.requestFullscreen().catch(() => {})
    else v.webkitEnterFullscreen?.()
  } catch {
    // It plays where it is.
  }
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** The last seconds before an ad, when the video says so. */
const SOON = 5

/**
 * Where the ads are (founder, Jan 1, 2027: "a ticker or sign to know where the ads show up"): a slim line along the foot of a video
 * the member chose to play, filled as it plays, with a yellow mark at each ad still to come. Paused, a label gives the times; the
 * last 5 seconds count down. The browser draws its own timeline, which can't be marked, and its full screen shows only the video.
 */
export function VideoAdMarks({ video, breaks, lengthMs, chosen }: { video: HTMLVideoElement | null; breaks: number[]; lengthMs: number; /** The member chose to play it. */ chosen: () => boolean }) {
  const [, moved] = useState(0)
  useEffect(() => {
    if (!video) return
    const draw = () => moved((n) => n + 1)
    const on = ['play', 'pause', 'timeupdate', 'seeked', 'ended', 'loadedmetadata'] as const
    for (const e of on) video.addEventListener(e, draw)
    return () => {
      for (const e of on) video.removeEventListener(e, draw)
    }
  }, [video])
  if (!video || breaks.length === 0 || !chosen()) return null
  const total = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : lengthMs / 1000
  const at = video.currentTime
  const next = breaks.find((b) => b > at)
  const left = next === undefined ? Infinity : Math.ceil(next - at)
  const word = video.paused ? (video.ended ? null : `${breaks.length > 1 ? 'Ads' : 'Ad'} at ${breaks.map(clock).join(' and ')}`) : left <= SOON ? `Ad in ${left}` : null
  return (
    <>
      {word && (
        <span className="pointer-events-none absolute left-2 top-2 z-[2] inline-flex items-center gap-1.5 bg-black/70 px-2 py-1 text-caption font-semibold tabular-nums text-white" data-testid="video-ad-soon">
          <span className="size-2 bg-lp-saffron" aria-hidden="true" />
          {word}
        </span>
      )}
      <span className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-1 bg-black/45" aria-hidden="true" data-testid="video-ad-marks">
        <span className="absolute inset-y-0 left-0 bg-white/80" style={{ width: `${Math.min(100, (at / total) * 100)}%` }} />
        {breaks.map((b) => (
          <span key={b} className="absolute inset-y-0 w-2 -translate-x-1/2 bg-lp-saffron" style={{ left: `${(b / total) * 100}%` }} data-at={b} />
        ))}
      </span>
    </>
  )
}

/** One test ad over the player: labelled, with its link all the way through, and Skip after 5 seconds of it. */
export function VideoAd({ ads, ad, sound }: { ads: VideoAds; ad: VideoAdCopy; /** The video's own sound is on. */ sound: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const ref = useRef<HTMLVideoElement>(null)
  const [t, setT] = useState(0)
  const [total, setTotal] = useState(0)
  const [why, setWhy] = useState(false)
  const adsRef = useRef(ads)
  adsRef.current = ads
  const marked = useRef({ start: false, view: false })
  const wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** Plays only while it is on screen, on a page that is showing, with nothing open over it. */
  const held = useRef({ away: false, open: false })
  held.current.open = why

  const play = useCallback(() => {
    const v = ref.current
    if (!v || held.current.away || held.current.open || document.visibilityState !== 'visible') return
    const p = v.play()
    if (p && typeof p.catch === 'function')
      p.catch((e: unknown) => {
        // Paused again before it started (scrolled away): not a failure.
        if ((e as { name?: string })?.name === 'AbortError') return
        if (v.muted) return adsRef.current.done('fail')
        v.muted = true
        void v.play().catch(() => adsRef.current.done('fail'))
      })
  }, [])

  useEffect(() => {
    const v = ref.current
    const el = box.current
    if (!v || !el) return
    v.muted = !sound
    wait.current = setTimeout(() => !marked.current.start && adsRef.current.done('fail'), AD_WAIT_MS)
    play()
    const page = () => (document.visibilityState === 'visible' ? play() : v.pause())
    document.addEventListener('visibilitychange', page)
    const io =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (es) => {
              const e = es[es.length - 1]
              if (!e) return
              held.current.away = e.intersectionRatio < 0.5
              if (held.current.away) v.pause()
              else play()
            },
            { threshold: [0, 0.5] },
          )
    io?.observe(el)
    return () => {
      clearTimeout(wait.current)
      document.removeEventListener('visibilitychange', page)
      io?.disconnect()
      v.pause()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (why) ref.current?.pause()
    else if (marked.current.start) play()
  }, [why, play])

  const left = Math.max(0, Math.ceil(SKIP_AFTER - t))
  const canSkip = left === 0
  const link = ad.url
    ? { ...outLink(ad.url), onClick: () => ads.mark('click'), onAuxClick: (e: React.MouseEvent) => e.button === 1 && ads.mark('click') }
    : null
  return (
    <div ref={box} className="absolute inset-0 z-20 bg-black text-white" role="region" aria-label={`Test ad: ${ad.name}`} data-testid="video-ad" data-ad={ad.id}>
      <video
        ref={ref}
        src={ad.video}
        className="h-full w-full object-contain"
        playsInline
        preload="auto"
        aria-label={ad.alt}
        onPlaying={() => {
          if (marked.current.start) return
          marked.current.start = true
          clearTimeout(wait.current)
          ads.mark('start')
        }}
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setTotal(e.currentTarget.duration)}
        onTimeUpdate={(e) => {
          const s = e.currentTarget.currentTime
          setT(s)
          if (s >= VIEWED_AFTER && !marked.current.view) {
            marked.current.view = true
            ads.mark('view')
          }
        }}
        onEnded={() => ads.done('finish')}
        onError={() => ads.done('fail')}
        data-testid="video-ad-player"
      />
      <div className="absolute right-0 top-0 flex items-center">
        <span className="bg-black/70 px-2 py-1 text-caption font-semibold tabular-nums">
          Test ad{total > 0 && <span aria-hidden="true"> · {clock(Math.max(0, total - t))}</span>}
        </span>
        <button type="button" onClick={() => setWhy(true)} aria-label="Why am I seeing this?" title="Why am I seeing this?" className="grid size-11 place-items-center">
          <span className="grid size-7 place-items-center bg-black/70">
            <Info className="size-4" aria-hidden="true" />
          </span>
        </button>
      </div>
      {/* Slim to look at, so the ad's own words stay clear on a phone; 44px to tap. */}
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 px-1.5">
        {link ? (
          <a {...link} className="flex h-11 items-end pb-1.5" data-testid="video-ad-link">
            <span className="inline-flex h-8 items-center gap-1.5 bg-white px-3 text-sm font-bold text-black">
              {ad.button}
              <ExternalLink className="size-4" aria-hidden="true" />
            </span>
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : (
          <span />
        )}
        <button
          type="button"
          aria-disabled={!canSkip}
          onClick={() => canSkip && ads.done('skip', Math.round(t))}
          className="flex h-11 items-end pb-1.5"
          data-testid="video-ad-skip"
        >
          <span className={`inline-flex h-8 items-center px-3 text-sm font-bold tabular-nums ${canSkip ? 'bg-black/80 ring-1 ring-inset ring-white/70' : 'bg-black/60 text-white/90'}`}>{canSkip ? 'Skip ad' : `Skip in ${left}`}</span>
        </button>
      </div>
      <Sheet open={why} onClose={() => setWhy(false)} testId="video-ad-about" title="Why am I seeing this?">
        <div className="space-y-3 text-body text-ink-900">
          {ad.url ? (
            <p>
              This is a test. {ad.name} is a real business, but it isn&apos;t paying Splitpost, and it hasn&apos;t sponsored or endorsed it. The button opens {adSite(ad.url)} in a new tab. We
              don&apos;t tell them who you are; like any website, it sees your device&apos;s internet address and has its own privacy rules.
            </p>
          ) : (
            <p>Nothing is for sale here, and {ad.name} is made up. We&apos;re finding out how ads feel on Splitpost before we show any real ones.</p>
          )}
          {ads.preview && (
            <p>
              <b>This is your preview.</b> Only you can see it, and nothing you do here is counted. Members read:
            </p>
          )}
          <p>
            We count how often test ads are watched, tapped and skipped, and whether people go on with the video. We don&apos;t keep which video it was. Nothing about you chooses the ads, and they
            never earn or cost points.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" onClick={() => setWhy(false)} className="min-h-11 bg-accent px-4 text-sm font-bold text-on-accent">
              Back to the ad
            </button>
            <button type="button" onClick={() => ads.done('hide')} className="min-h-11 px-4 text-sm font-semibold text-ink-900 underline">
              Don&apos;t show me this one
            </button>
          </div>
        </div>
      </Sheet>
    </div>
  )
}
