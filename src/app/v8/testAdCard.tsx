import { useCallback, useEffect, useRef, useState } from 'react'
import { Info } from 'lucide-react'
import { Sheet } from '../../components/ui'
import { useAppApi } from '../AppApiContext'
import { useDesignV3On } from '../designV2'
import { useFeaturesState } from '../onboarding'
import { adPlaces, PESA_ADS, PESA_READY, TEST_ADS, type TestAdCopy } from '../testAds'
import { useAdPreview } from './testAdPreview'
import './testAd.css'

/**
 * Test ads in the feed (ad_test; founder, Dec 30, 2026; docs/AD-TEST.md): one after every few posts on Home (5 unless the founder
 * changes it), always labelled "Test ad". What is counted: shown (some of it on screen), in view (half of it for a second),
 * tapped, scrolled on past, left some other way, hidden. Each once. The ad free group is shown none (useAdTestVisit counts
 * the visits of both groups).
 * Nothing shows until the switch is on and the database says this member can be shown them (app_ad_test). The one exception is
 * the founder's own preview (testAdPreview.ts): the same ads in the same places, and nothing about them is sent or counted.
 */
export type TestAdPlace = { ad: TestAdCopy; slot: number; reached: () => void; hide: () => void; /** The founder's preview: nothing is sent. */ preview: boolean }
export type TestAdPlaces = { place: (ids: readonly string[], more: boolean) => ReadonlyMap<string, TestAdPlace> }

const NOBODY: ReadonlyMap<string, TestAdPlace> = new Map()

/** Home's test ads, or null while they are off for this member. `before`: the posts above the list (their Clique's new ones). */
export function useTestAds(before: number): TestAdPlaces | null {
  const api = useAppApi()
  const switchedOn = useFeaturesState()?.adTest === true
  const v3 = useDesignV3On()
  const { state } = useAdPreview()
  const preview = state === 'on' && v3 && !!api.founderAdTest
  const on = state === 'off' && switchedOn && v3 && !!api.adTest && !!api.adTestShown && !!api.adTestMark
  const [pool, setPool] = useState<readonly TestAdCopy[] | null>(null)
  const [every, setEvery] = useState(5)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  // A different first ad each visit, so none of them is always the one people see first.
  const [turn] = useState(() => Math.floor(Math.random() * TEST_ADS.length))
  const kept = useRef(new Set<string>())
  useEffect(() => {
    setPool(null)
    if (!on && !preview) return
    let live = true
    if (preview) {
      // Founder only in the database too: anyone else is refused here, and sees nothing. Read only.
      api.founderAdTest!(7).then(
        (r) => {
          if (!live || !r) return
          setEvery(r.settings.every)
          setPool(PESA_READY ? PESA_ADS : TEST_ADS)
        },
        () => {},
      )
      return () => {
        live = false
      }
    }
    api.adTest!().then(
      async (s) => {
        const policy = PESA_READY && s?.show ? await api.myPolicyStatus().catch(() => null) : null
        const ads = policy?.required?.privacy === '1.9-interim' && policy.outstanding.length === 0 ? PESA_ADS : TEST_ADS
        if (!live) return
        setEvery(s?.every ?? 5)
        setPool(s?.show ? ads.filter((a) => !s.hidden.includes(a.id)) : null)
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [api, on, preview])
  if ((!on && !preview) || !pool || pool.length === 0) return null
  return {
    place(ids, more) {
      const places = adPlaces(ids, before, kept.current, more, every)
      if (places.length === 0) return NOBODY
      const out = new Map<string, TestAdPlace>()
      places.forEach((id, i) => {
        const ad = pool[(turn + i) % pool.length]
        // Hidden just now: it goes everywhere, and the others keep their places.
        if (hidden.has(ad.id)) return
        out.set(id, { ad, slot: i + 1, preview, reached: () => kept.current.add(id), hide: () => setHidden((h) => new Set(h).add(ad.id)) })
      })
      return out
    },
  }
}

export function TestAd({ place }: { place: TestAdPlace }) {
  const api = useAppApi()
  const { ad, slot, preview } = place
  const ref = useRef<HTMLElement>(null)
  const [id] = useState(() => crypto.randomUUID())
  const [open, setOpen] = useState<'tapped' | 'why' | null>(null)
  // Each step waits for the one before, so nothing is marked on a row that isn't there yet.
  const line = useRef<Promise<void> | null>(null)
  const viewed = useRef(false)
  const went = useRef(false)
  const reached = useRef(place.reached)
  reached.current = place.reached

  const shown = useCallback(() => (preview ? Promise.resolve() : (line.current ??= api.adTestShown!(id, ad.id, slot))), [api, id, ad.id, slot, preview])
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
  }, [mark, shown])

  return (
    <aside ref={ref} className="v8ta" aria-label={`Test ad: ${ad.name}`} data-testid="test-ad" data-ad={ad.id} data-slot={slot}>
      <div className="v8ta-head">
        <p className="v8ta-who">
          <b>{ad.name}</b>
          <span>{ad.line}</span>
        </p>
        <span className="v8ta-tag">Test ad</span>
      </div>
      {ad.pesa ? (
        <>
          <p>Independent test ad. No sponsorship or endorsement by pesa.</p>
          {ad.video ? (
            <video aria-label={ad.line} controls playsInline muted preload="none" poster={ad.image} src={ad.video} style={{ width: '100%' }} />
          ) : (
            <a href="https://www.pesa.co/" target="_blank" rel="noopener noreferrer" onClick={() => mark('click')}>
              <img src={ad.image} alt={ad.alt + ' — visit pesa.co in a new tab'} loading="lazy" style={{ width: '100%' }} />
            </a>
          )}
          <a className="v8ta-go" href="https://www.pesa.co/" target="_blank" rel="noopener noreferrer" onClick={() => mark('click')}>
            {ad.button} (new tab)
          </a>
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
          <p>
            {ad.pesa ? 'This independent test opens pesa.co in a new tab. Their privacy practices apply there.' : <>Nothing is for sale here, and {ad.name} is made up. We&apos;re finding out how ads feel on Splitpost before we show any real ones.</>}
          </p>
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
            Back to Home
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
