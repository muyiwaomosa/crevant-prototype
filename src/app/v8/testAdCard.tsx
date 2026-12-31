import { useCallback, useEffect, useRef, useState } from 'react'
import { ExternalLink, Info } from 'lucide-react'
import { Sheet } from '../../components/ui'
import { useAppApi } from '../AppApiContext'
import { useDesignV3On } from '../designV2'
import { useFeaturesState } from '../onboarding'
import { registerSessionCache } from '../sessionCaches'
import { adPlaces, adRows, adSite, firstAd, TEST_ADS, type TestAdCopy } from '../testAds'
import { useAdPreview } from './testAdPreview'
import './testAd.css'

/**
 * Test ads in the feed (ad_test; founder, Dec 30, 2026; docs/AD-TEST.md): one after every few posts on Home, and on Discover once
 * the founder turns that on (5 unless they change it), always labelled "Test ad". An ad for a real business opens its website in
 * a new tab: Splitpost stays where it was, and the site is told nothing about the member (no referrer, a plain address). What is counted: shown (some of it on screen), in view (half of it for a second),
 * tapped, scrolled on past, left some other way, hidden. Each once. The ad free group is shown none (useAdTestVisit counts
 * the visits of both groups).
 * Nothing shows until the switch is on and the database says this member can be shown them (app_ad_test). The one exception is
 * the founder's own preview (testAdPreview.ts): the same ads in the same places, and nothing about them is sent or counted.
 */
export type AdWhere = 'home' | 'discover'
export type TestAdPlace = { ad: TestAdCopy; slot: number; where: AdWhere; /** The founder's campaign, counted with where it was. */ managed: boolean; reached: () => void; hide: () => void; /** The founder's preview: nothing is sent. */ preview: boolean }
export type TestAdPlaces = {
  place: (ids: readonly string[], more: boolean) => ReadonlyMap<string, TestAdPlace>
  /** Discover's grid: by how many tiles go before it. `not`: a place already taken. */
  rows: (count: number, more: boolean, not?: number) => ReadonlyMap<number, TestAdPlace>
}

/** The last test ad seen since the app opened, on Home or Discover: the next one starts after it. */
let lastSeen: string | null = null
registerSessionCache(() => {
  lastSeen = null
})

type Pool = { ads: readonly TestAdCopy[]; first: number; managed: boolean }
const poolOf = (ads: readonly TestAdCopy[], managed: boolean, chance: number): Pool => ({ ads, managed, first: firstAd(ads.map((a) => a.id), lastSeen, chance) })

/** The test ads of Home or Discover, or null while they are off there for this member. `before`: the posts above the list (their Clique's new ones). */
export function useTestAds(before: number, where: AdWhere = 'home'): TestAdPlaces | null {
  const api = useAppApi()
  const switchedOn = useFeaturesState()?.adTest === true
  const v3 = useDesignV3On()
  const { state } = useAdPreview()
  const preview = state === 'on' && v3 && !!api.founderAdTest
  const on = state === 'off' && switchedOn && v3 && !!api.adTest && !!api.adTestShown && !!api.adTestMark
  const [pool, setPool] = useState<Pool | null>(null)
  const [every, setEvery] = useState(5)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  // A different first ad each visit, so none of them is always the one people see first.
  const [chance] = useState(() => Math.random())
  const kept = useRef(new Set<string>())
  useEffect(() => {
    setPool(null)
    if (!on && !preview) return
    let live = true
    if (preview) {
      // Founder only in the database too: anyone else is refused here, and sees nothing. Read only.
      // The ads that are on, and a real business's that wait for its permission: this is where the founder sees them first.
      Promise.all([api.founderAdTest!(7), api.founderAdCampaigns?.(7) ?? null]).then(
        ([r, c]) => {
          if (!live || !r) return
          setEvery(r.settings.every)
          if (c) setPool(poolOf(c.campaigns.filter((a) => a.imageReady && (a.enabled || !a.madeUp)).map((a) => a.copy), true, chance))
          else if (where === 'home') setPool(poolOf(TEST_ADS, false, chance))
        },
        () => {},
      )
      return () => {
        live = false
      }
    }
    api.adTest!().then(
      (s) => {
        if (!live) return
        setEvery(s?.every ?? 5)
        const there = s?.show === true && (where === 'home' || s.discover === true)
        setPool(there ? poolOf((s.ads ?? TEST_ADS).filter((a) => !s.hidden.includes(a.id)), !!s.ads, chance) : null)
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [api, on, preview, where, chance])
  if ((!on && !preview) || !pool || pool.ads.length === 0) return null
  const fill = <K,>(places: readonly K[], reached: (at: K) => void): ReadonlyMap<K, TestAdPlace> => {
    const out = new Map<K, TestAdPlace>()
    places.forEach((at, i) => {
      const ad = pool.ads[(pool.first + i) % pool.ads.length]
      // Hidden just now: it goes everywhere, and the others keep their places.
      if (hidden.has(ad.id)) return
      out.set(at, { ad, slot: i + 1, where, managed: pool.managed, preview, reached: () => reached(at), hide: () => setHidden((h) => new Set(h).add(ad.id)) })
    })
    return out
  }
  return {
    place: (ids, more) => fill(adPlaces(ids, before, kept.current, more, every), (id) => kept.current.add(id)),
    rows: (count, more, not) => fill(adRows(count, more, every, not), () => {}),
  }
}

/** A link out: a new tab, so Splitpost stays where it was; no referrer and no handle on this page. */
export const outLink = (href: string) => ({ href, target: '_blank', rel: 'noopener noreferrer', referrerPolicy: 'no-referrer' as const })

export function TestAd({ place }: { place: TestAdPlace }) {
  const api = useAppApi()
  const { ad, slot, preview, where, managed } = place
  const ref = useRef<HTMLElement>(null)
  const [id] = useState(() => crypto.randomUUID())
  const [open, setOpen] = useState<'tapped' | 'why' | null>(null)
  // Each step waits for the one before, so nothing is marked on a row that isn't there yet.
  const line = useRef<Promise<void> | null>(null)
  const viewed = useRef(false)
  const went = useRef(false)
  const reached = useRef(place.reached)
  reached.current = place.reached

  const shown = useCallback(() => (preview ? Promise.resolve() : (line.current ??= managed ? api.adTestShown!(id, ad.id, slot, where) : api.adTestShown!(id, ad.id, slot))), [api, id, ad.id, slot, preview, managed, where])
  const mark = useCallback(
    (what: 'view' | 'click' | 'pass' | 'stay' | 'hide') => {
      if (what === 'view') viewed.current = true
      if (preview) return
      line.current = shown().then(() => api.adTestMark!(id, what))
    },
    [api, id, shown, preview],
  )

  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    let timer: ReturnType<typeof setTimeout> | undefined
    let half = false
    let done = false
    const clock = () => {
      clearTimeout(timer)
      if (!done && half && !viewed.current && document.visibilityState === 'visible') timer = setTimeout(() => mark('view'), 1000)
    }
    const io = new IntersectionObserver(
      (entries) => {
        const e = entries[entries.length - 1]
        if (done || !e) return
        if (e.isIntersecting) {
          reached.current()
          lastSeen = ad.id
          void shown()
        }
        half = e.isIntersecting && e.intersectionRatio >= 0.5
        clock()
        // Off screen after being in view: over the top means they scrolled on; under the bottom, that they went back up.
        if (!e.isIntersecting && e.boundingClientRect.height > 0 && viewed.current && !went.current && document.visibilityState === 'visible') {
          went.current = true
          mark(e.boundingClientRect.bottom <= 0 ? 'pass' : 'stay')
        }
      },
      { threshold: [0, 0.5] },
    )
    io.observe(el)
    document.addEventListener('visibilitychange', clock)
    return () => {
      done = true
      clearTimeout(timer)
      io.disconnect()
      document.removeEventListener('visibilitychange', clock)
      // Gone while the app is still open: they went to another screen. (Closing the app never gets here.)
      if (viewed.current && !went.current) {
        went.current = true
        mark('stay')
      }
    }
  }, [mark, shown, ad.id])

  return (
    <aside ref={ref} className="v8ta" aria-label={`Test ad: ${ad.name}`} data-testid="test-ad" data-ad={ad.id} data-slot={slot}>
      <div className="v8ta-head">
        <p className="v8ta-who">
          <b>{ad.name}</b>
          <span>{ad.line}</span>
        </p>
        <span className="v8ta-tag">Test ad</span>
      </div>
      {ad.url ? (
        <>
          {/* The picture goes where the button goes; people using a keyboard or a screen reader get the one link. */}
          <a className="v8ta-pic" tabIndex={-1} aria-hidden="true" {...outLink(ad.url)} onClick={() => mark('click')} onAuxClick={(e) => e.button === 1 && mark('click')}>
            <img src={ad.image} alt="" loading="lazy" />
          </a>
          <a className="v8ta-go" {...outLink(ad.url)} onClick={() => mark('click')} onAuxClick={(e) => e.button === 1 && mark('click')}>
            {ad.button}
            <ExternalLink aria-hidden="true" />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
          <p className="v8ta-note">Independent test ad. Not sponsored or endorsed by {ad.name}.</p>
        </>
      ) : (
        <>
          <img src={ad.image} alt={ad.alt} loading="lazy" style={ad.focus ? { objectPosition: ad.focus } : undefined} />
          <button
            type="button"
            className="v8ta-go"
            onClick={() => {
              mark('click')
              setOpen('tapped')
            }}
          >
            {ad.button}
          </button>
        </>
      )}
      <div className="v8ta-foot">
        <button type="button" onClick={() => setOpen('why')}>
          <Info aria-hidden="true" /> Why am I seeing this?
        </button>
        <button
          type="button"
          onClick={() => {
            went.current = true
            mark('hide')
            place.hide()
          }}
        >
          Hide<span className="sr-only"> this test ad</span>
        </button>
      </div>
      <Sheet open={open !== null} onClose={() => setOpen(null)} testId="test-ad-about" title={open === 'why' ? 'Why am I seeing this?' : 'This was a test ad'}>
        <div className="v8ta-about">
          {ad.url ? (
            <p>
              This is a test. {ad.name} is a real business, but it isn&apos;t paying Splitpost. The button opens {adSite(ad.url)} in a new tab. We don&apos;t tell them who
              you are; like any website, it sees your device&apos;s internet address and has its own privacy rules.
            </p>
          ) : (
            <p>
              Nothing is for sale here, and {ad.name} is made up. We&apos;re finding out how ads feel on Splitpost before we show any real ones.
            </p>
          )}
          {preview && (
            <p>
              <b>This is your preview.</b> Only you can see it, and nothing you do here is counted. Members read:
            </p>
          )}
          <p>
            We count how often test ads are seen, tapped, scrolled past and hidden, and how long Splitpost is open. Nothing about you chooses the ads. They never
            earn or cost points.
          </p>
          <button type="button" className="v8ta-go" onClick={() => setOpen(null)}>
            {where === 'home' ? 'Back to Home' : 'Back to Discover'}
          </button>
        </div>
      </Sheet>
    </aside>
  )
}

/** How often an open visit is reported, and how long away makes the next one new. */
export const VISIT_EVERY_MS = 30_000
export const VISIT_GAP_MS = 30 * 60_000

/**
 * While the test is on for this member (in either group): how long Splitpost is open on screen, so the ad free group can be
 * compared. Seconds only, never what was looked at. Nothing at all is counted otherwise.
 */
export function useAdTestVisit() {
  const api = useAppApi()
  const { state } = useAdPreview()
  const on = useFeaturesState()?.adTest === true && state === 'off' && !!api.adTest && !!api.adTestVisit
  useEffect(() => {
    if (!on) return
    let stop = () => {}
    let live = true
    api.adTest!().then(
      (s) => {
        if (!live || !s) return
        let id = crypto.randomUUID()
        let sum = 0
        let from = document.visibilityState === 'visible' ? Date.now() : 0
        let left = Date.now()
        const send = () => void api.adTestVisit!(id, Math.round((sum + (from ? Date.now() - from : 0)) / 1000))
        const change = () => {
          if (document.visibilityState === 'visible') {
            if (from) return
            if (Date.now() - left >= VISIT_GAP_MS) {
              id = crypto.randomUUID()
              sum = 0
            }
            from = Date.now()
          } else if (from) {
            left = Date.now()
            sum += left - from
            from = 0
          }
          send()
        }
        if (from) send()
        const tick = setInterval(() => from && send(), VISIT_EVERY_MS)
        document.addEventListener('visibilitychange', change)
        stop = () => {
          clearInterval(tick)
          document.removeEventListener('visibilitychange', change)
        }
      },
      () => {},
    )
    return () => {
      live = false
      stop()
    }
  }, [api, on])
}

export function AdTestVisit() {
  useAdTestVisit()
  return null
}
