import { useCallback, useEffect, useRef, useState } from 'react'
import { Info } from 'lucide-react'
import { Sheet } from '../../components/ui'
import { useAppApi } from '../AppApiContext'
import { useDesignV3On } from '../designV2'
import { useFeaturesState } from '../onboarding'
import { adPlaces, TEST_ADS, type TestAdCopy } from '../testAds'
import './testAd.css'

/**
 * Test ads in the feed (ad_test; founder, Dec 30, 2026; docs/AD-TEST.md): one after every 5 posts on Home, always labelled
 * "Test ad". What is counted: seen (half of it on screen for a second), tapped, scrolled on past, hidden. Each once.
 * Nothing shows until the switch is on and the database says this member can be shown them (app_ad_test).
 */
export type TestAdPlace = { ad: TestAdCopy; slot: number; reached: () => void; hide: () => void }
export type TestAdPlaces = { place: (ids: readonly string[], more: boolean) => ReadonlyMap<string, TestAdPlace> }

const NOBODY: ReadonlyMap<string, TestAdPlace> = new Map()

/** Home's test ads, or null while they are off for this member. `before`: the posts above the list (their Clique's new ones). */
export function useTestAds(before: number): TestAdPlaces | null {
  const api = useAppApi()
  const v3 = useDesignV3On()
  const on = useFeaturesState()?.adTest === true && v3 && !!api.adTest && !!api.adTestSeen && !!api.adTestMark
  const [pool, setPool] = useState<readonly TestAdCopy[] | null>(null)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  // A different first ad each visit, so none of them is always the one people see first.
  const [turn] = useState(() => Math.floor(Math.random() * TEST_ADS.length))
  const kept = useRef(new Set<string>())
  useEffect(() => {
    if (!on) return setPool(null)
    let live = true
    api.adTest!().then(
      (s) => live && setPool(s && TEST_ADS.filter((a) => !s.hidden.includes(a.id))),
      () => {},
    )
    return () => {
      live = false
    }
  }, [api, on])
  if (!on || !pool || pool.length === 0) return null
  return {
    place(ids, more) {
      const places = adPlaces(ids, before, kept.current, more)
      if (places.length === 0) return NOBODY
      const out = new Map<string, TestAdPlace>()
      places.forEach((id, i) => {
        const ad = pool[(turn + i) % pool.length]
        // Hidden just now: it goes everywhere, and the others keep their places.
        if (hidden.has(ad.id)) return
        out.set(id, { ad, slot: i + 1, reached: () => kept.current.add(id), hide: () => setHidden((h) => new Set(h).add(ad.id)) })
      })
      return out
    },
  }
}

export function TestAd({ place }: { place: TestAdPlace }) {
  const api = useAppApi()
  const { ad, slot } = place
  const ref = useRef<HTMLElement>(null)
  const [id] = useState(() => crypto.randomUUID())
  const [open, setOpen] = useState<'tapped' | 'why' | null>(null)
  const seen = useRef<Promise<void> | null>(null)
  const passed = useRef(false)
  const reached = useRef(place.reached)
  reached.current = place.reached

  const markSeen = useCallback(() => (seen.current ??= api.adTestSeen!(id, ad.id, slot)), [api, id, ad.id, slot])
  // Tapping or hiding one means it was seen, however quickly.
  const mark = (what: 'click' | 'hide') => void markSeen().then(() => api.adTestMark!(id, what))

  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    let timer: ReturnType<typeof setTimeout> | undefined
    let half = false
    let done = false
    const clock = () => {
      clearTimeout(timer)
      if (!done && half && !seen.current && document.visibilityState === 'visible') timer = setTimeout(() => void markSeen(), 1000)
    }
    const io = new IntersectionObserver(
      (entries) => {
        const e = entries[entries.length - 1]
        if (done || !e) return
        if (e.isIntersecting) reached.current()
        half = e.isIntersecting && e.intersectionRatio >= 0.5
        clock()
        // Left over the top after being seen: they scrolled on.
        if (!e.isIntersecting && e.boundingClientRect.height > 0 && e.boundingClientRect.bottom <= 0 && seen.current && !passed.current) {
          passed.current = true
          void seen.current.then(() => api.adTestMark!(id, 'pass'))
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
    }
  }, [api, id, markSeen])

  return (
    <aside ref={ref} className="v8ta" aria-label={`Test ad: ${ad.name}`} data-testid="test-ad" data-ad={ad.id} data-slot={slot}>
      <div className="v8ta-head">
        <p className="v8ta-who">
          <b>{ad.name}</b>
          <span>{ad.line}</span>
        </p>
        <span className="v8ta-tag">Test ad</span>
      </div>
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
      <div className="v8ta-foot">
        <button type="button" onClick={() => setOpen('why')}>
          <Info aria-hidden="true" /> Why am I seeing this?
        </button>
        <button
          type="button"
          onClick={() => {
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
            Nothing is for sale here, and {ad.name} is made up. We&apos;re finding out how ads feel on Splitpost before we show any real ones.
          </p>
          <p>
            We count how often test ads are seen, tapped, scrolled past and hidden. Everyone gets the same ads: nothing about you chooses them. They never earn or
            cost points.
          </p>
          <button type="button" className="v8ta-go" onClick={() => setOpen(null)}>
            Back to Home
          </button>
        </div>
      </Sheet>
    </aside>
  )
}
