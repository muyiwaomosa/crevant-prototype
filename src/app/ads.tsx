import { useCallback, useEffect, useId, useRef, useState } from 'react'
import clsx from 'clsx'
import { ExternalLink, Megaphone } from 'lucide-react'
import { Card, PageHeader, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import {
  AppApiError,
  messageFor,
  type Ad,
  type AdCategory,
  type AdExclusion,
  type AdSurface,
  type AdsAdmin,
  type Advertiser,
  type Campaign,
  type CampaignLifecycle,
  type CampaignReport,
} from './api'
import { useAppApi } from './AppApiContext'
import { useFeedbackAccess } from './feedback'
import { simulatedDollars } from './split'
import { Steps, type Story } from './insights'

/**
 * Advertising (IP-7, 20261208000000). Ads are matched by simple rules the
 * member can see: a commercial category they chose, the non-sensitive topic
 * of the post being read, or nothing personal at all. Content interests,
 * follows and searches are never used. Every ad is labelled Sponsored, says
 * why it is shown, and can be hidden, marked relevant or not, or reported.
 */

function whyText(ad: Ad) {
  if (ad.match === 'preference') return `You chose "${ad.matched}" in your ad preferences.`
  if (ad.match === 'context') return `Shown with ${ad.matched} posts. Not based on anything about you.`
  return 'Not personalized: shown to members generally.'
}

/** One ad slot. Renders nothing when there is no suitable ad. */
export function AdSlot({ surface, postId }: { surface: AdSurface; postId?: string }) {
  const api = useAppApi()
  const ref = useRef<HTMLDivElement | null>(null)
  const [ad, setAd] = useState<Ad | null>(null)
  const [gone, setGone] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [why, setWhy] = useState(false)
  const viewed = useRef(false)
  const whyId = useId()

  useEffect(() => {
    let live = true
    api.adFor(surface, postId).then(
      (a) => live && setAd(a),
      () => live && setAd(null),
    )
    return () => {
      live = false
    }
  }, [api, surface, postId])

  const markViewed = useCallback(() => {
    if (!ad || viewed.current) return Promise.resolve()
    viewed.current = true
    return api.adEvent(ad.impressionId, 'view').catch(() => undefined)
  }, [api, ad])

  // A valid impression: at least half the ad visible for a second, on a page
  // the person is looking at (a hidden tab or a locked phone stops the clock).
  useEffect(() => {
    if (!ad || !ref.current) return
    if (typeof IntersectionObserver === 'undefined') {
      void markViewed()
      return
    }
    let timer: ReturnType<typeof setTimeout> | null = null
    let inView = false
    // Once this effect is cleaned up, its observer is finished: a late callback
    // from it must never start a timer that nothing would clear.
    let disposed = false
    const stop = () => {
      if (timer) clearTimeout(timer)
      timer = null
    }
    const start = () => {
      stop()
      if (!disposed && inView && document.visibilityState === 'visible') timer = setTimeout(() => void markViewed(), 1000)
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (disposed) return
        inView = e.isIntersecting && e.intersectionRatio >= 0.5
        start()
      },
      { threshold: [0.5] },
    )
    io.observe(ref.current)
    document.addEventListener('visibilitychange', start)
    return () => {
      disposed = true
      io.disconnect()
      document.removeEventListener('visibilitychange', start)
      stop()
    }
  }, [ad, markViewed])

  if (!ad || gone) return null

  async function send(kind: 'relevant' | 'not_relevant' | 'hidden' | 'hidden_advertiser' | 'reported') {
    if (!ad) return
    await markViewed()
    await api.adEvent(ad.impressionId, kind).catch(() => undefined)
    if (kind === 'hidden' || kind === 'hidden_advertiser' || kind === 'reported') setGone(true)
    else setFeedback('Thanks. This helps keep ads relevant.')
  }

  return (
    <div ref={ref} data-testid="ad" className="my-3">
      <Card className="border border-dashed border-ink-200 p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-caption font-bold uppercase tracking-wide text-ink-600">
            <Megaphone className="h-3.5 w-3.5" aria-hidden="true" /> Sponsored · {ad.shownWith ? `shown with ${ad.shownWith}'s post` : ad.advertiser}
          </p>
          <button
            type="button"
            aria-expanded={why}
            aria-controls={whyId}
            onClick={() => setWhy((w) => !w)}
            className="text-meta font-semibold text-brand-700 underline underline-offset-2"
          >
            Why this ad
          </button>
        </div>
        {why && (
          <div id={whyId} className="mt-2 rounded-xl bg-paper px-3 py-2 text-meta text-ink-700" data-testid="why-this-ad">
            <p>{whyText(ad)}</p>
            <p className="mt-1">
              Ads never use your content interests, follows, searches or anything sensitive. Change what you see in your ad preferences (Profile).
            </p>
            <button type="button" onClick={() => void send('hidden_advertiser')} className="mt-2 font-semibold text-brand-700 underline underline-offset-2">
              Don't show ads from {ad.advertiser}
            </button>
          </div>
        )}
        {ad.creativeKind === 'image' && ad.mediaUrl && (
          <img src={ad.mediaUrl} alt={ad.mediaAlt ?? ''} loading="lazy" className="mt-3 max-h-80 w-full rounded-2xl bg-ink-100 object-cover" />
        )}
        {ad.creativeKind === 'video' && ad.mediaUrl && (
          <AdVideo
            url={ad.mediaUrl}
            label={ad.mediaAlt ?? ''}
            onPlayed={() => void markViewed().then(() => api.adEvent(ad.impressionId, 'play').catch(() => undefined))}
            onEnded={() => void api.adEvent(ad.impressionId, 'complete').catch(() => undefined)}
          />
        )}
        <p className="mt-2 font-display text-subhead font-bold text-ink-900">{ad.headline}</p>
        <p className="mt-1 text-body text-ink-700">{ad.body}</p>
        <a
          href={ad.landingUrl}
          target="_blank"
          rel="noopener noreferrer sponsored"
          onClick={() => {
            void markViewed().then(() => api.adEvent(ad.impressionId, 'click').catch(() => undefined))
          }}
          className={`${buttonClass('secondary', 'sm')} mt-3`}
        >
          {ad.ctaLabel} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only"> (opens {ad.advertiser}'s site)</span>
        </a>
        {feedback ? (
          <p className="mt-3 text-meta text-ink-600" role="status">
            {feedback}
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-meta font-semibold text-ink-600">
            <button type="button" onClick={() => void send('relevant')} className="inline-flex min-h-6 items-center underline-offset-2 hover:underline">
              Relevant
            </button>
            <button type="button" onClick={() => void send('not_relevant')} className="inline-flex min-h-6 items-center underline-offset-2 hover:underline">
              Not relevant
            </button>
            <button type="button" onClick={() => void send('hidden')} className="inline-flex min-h-6 items-center underline-offset-2 hover:underline">
              Hide this ad
            </button>
            <button type="button" onClick={() => void send('reported')} className="inline-flex min-h-6 items-center underline-offset-2 hover:underline">
              Report ad
            </button>
          </div>
        )}
      </Card>
    </div>
  )
}

/**
 * A simple video ad: never autoplays, starts muted, with controls. Loaded into
 * a local blob link (the security headers allow media only from the app and
 * blob links), so it plays without a Production header change. A play counts
 * after 3 seconds of playback; the end counts once.
 */
function AdVideo({ url, label, onPlayed, onEnded }: { url: string; label: string; onPlayed: () => void; onEnded: () => void }) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const played = useRef(false)
  const ended = useRef(false)
  useEffect(() => {
    let live = true
    let made: string | null = null
    fetch(url)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('not ok'))))
      .then((b) => {
        if (!live) return
        made = URL.createObjectURL(b)
        setSrc(made)
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [url])
  if (failed) return null
  if (!src) return <div className="mt-3 aspect-video w-full rounded-2xl bg-ink-100" aria-hidden="true" />
  return (
    <video
      src={src}
      controls
      muted
      playsInline
      preload="metadata"
      aria-label={label}
      className="mt-3 aspect-video w-full rounded-2xl bg-surface-media"
      onTimeUpdate={(e) => {
        if (!played.current && e.currentTarget.currentTime >= 3) {
          played.current = true
          onPlayed()
        }
      }}
      onEnded={() => {
        if (!played.current) {
          played.current = true
          onPlayed()
        }
        if (!ended.current) {
          ended.current = true
          onEnded()
        }
      }}
    />
  )
}

/** Profile: optional commercial preferences, separate from content interests. */
export function AdPreferences() {
  const api = useAppApi()
  const [cats, setCats] = useState<AdCategory[] | null | undefined>(undefined)
  const [hidden, setHidden] = useState<AdExclusion[]>([])
  const [error, setError] = useState<unknown>(null)
  const load = useCallback(async () => {
    try {
      const c = await api.adCategories()
      setCats(c)
      if (c) setHidden(await api.myAdExclusions())
    } catch (e) {
      setError(e)
    }
  }, [api])
  useEffect(() => {
    void load()
  }, [load])
  if (cats === null || cats === undefined) return null
  async function set(slug: string, state: 'chosen' | 'excluded' | 'none') {
    setCats((cs) => cs?.map((c) => (c.slug === slug ? { ...c, chosen: state === 'chosen', excluded: state === 'excluded' } : c)))
    try {
      await api.setAdPreference(slug, state)
    } catch (e) {
      setError(e)
      await load()
    }
  }
  return (
    <div id="ads" data-testid="ad-preferences">
      <Card className="mt-4 p-5">
        <h2 className="font-display text-lg font-bold text-ink-900">Ads and your preferences</h2>
        <p className="mt-1 text-sm text-ink-700">
          Optional. Tell us what you'd like to see offers for, or never see. Without choices, ads are not personalized. Your content interests, follows and
          searches are never used for ads, and you keep full access whatever you choose.
        </p>
        {error !== null && <Message tone="error">{messageFor(error)}</Message>}
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {cats.map((c) => (
            <li key={c.slug}>
              <label className="flex items-center justify-between gap-2 rounded-2xl bg-paper px-3 py-2 text-body text-ink-900">
                {c.label}
                <select
                  aria-label={c.label}
                  value={c.chosen ? 'chosen' : c.excluded ? 'excluded' : 'none'}
                  onChange={(e) => void set(c.slug, e.target.value as 'chosen' | 'excluded' | 'none')}
                  className="h-9 rounded-xl border border-ink-200 bg-white px-2 text-body"
                >
                  <option value="none">No preference</option>
                  <option value="chosen">Interested</option>
                  <option value="excluded">Don't show</option>
                </select>
              </label>
            </li>
          ))}
        </ul>
        {hidden.length > 0 && (
          <div className="mt-4">
            <h3 className="text-sm font-semibold text-ink-800">Ads you hid</h3>
            <ul className="mt-1 divide-y divide-ink-100 text-body">
              {hidden.map((h) => (
                <li key={h.kind + h.target} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0 truncate">{h.label ?? 'An ad'}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.removeAdExclusion(h.kind, h.target).catch(setError)
                      await load()
                    }}
                    className={buttonClass('secondary', 'sm')}
                  >
                    Show again
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <button
          type="button"
          onClick={async () => {
            await api.clearAdPreferences().catch(setError)
            await load()
          }}
          className={`${buttonClass('secondary', 'sm')} mt-4`}
        >
          Remove all ad preferences
        </button>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Founder: managed advertising.

const field = 'mt-1 block w-full rounded-2xl border border-ink-200 bg-white px-3 py-2 text-base text-ink-900'
const OBJECTIVES = [
  ['awareness', 'Awareness'],
  ['traffic', 'Website visits'],
  ['sign_ups', 'Sign-ups'],
  ['sales', 'Sales'],
] as const

function Text({ label, value, onChange, area }: { label: string; value: string; onChange: (v: string) => void; area?: boolean }) {
  return (
    <label className="block text-sm font-semibold text-ink-800">
      {label}
      {area ? (
        <textarea rows={2} value={value} onChange={(e) => onChange(e.target.value)} className={`${field} resize-none`} />
      ) : (
        <input value={value} onChange={(e) => onChange(e.target.value)} className={field} />
      )}
    </label>
  )
}

function Picks({
  legend,
  options,
  value,
  onChange,
  hint,
  counted,
}: {
  legend: string
  options: Array<{ slug: string; label: string }>
  value: string[]
  onChange: (v: string[]) => void
  /** Read with the group by screen readers (aria-describedby). */
  hint?: string
  /** Show how many are chosen, announced politely as it changes. */
  counted?: boolean
}) {
  const id = useId()
  return (
    <fieldset aria-describedby={hint || counted ? `${id}-hint` : undefined}>
      <legend className="text-sm font-semibold text-ink-800">{legend}</legend>
      {(hint || counted) && (
        <p id={`${id}-hint`} className="mt-0.5 text-meta text-ink-600">
          {hint}
          {hint && counted ? ' ' : null}
          {counted && (
            <span aria-live="polite" className="font-semibold text-ink-800">
              {value.length === 0 ? 'None chosen.' : `${value.length} chosen.`}
            </span>
          )}
        </p>
      )}
      <div className="mt-1 flex flex-wrap gap-2">
        {options.map((o) => (
          <label
            key={o.slug}
            className="flex min-h-[44px] items-center gap-1.5 rounded-full bg-paper px-3 py-1 text-meta has-[:checked]:bg-brand-50 has-[:checked]:font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-600"
          >
            <input
              type="checkbox"
              checked={value.includes(o.slug)}
              onChange={(e) => onChange(e.target.checked ? [...value, o.slug] : value.filter((x) => x !== o.slug))}
              className="h-4 w-4 accent-brand-600"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function AdvertiserForm({ admin, onSaved }: { admin: AdsAdmin; onSaved: () => Promise<void> }) {
  const api = useAppApi()
  const empty = {
    name: '',
    website: 'https://',
    offering: '',
    problem_solved: '',
    desired_outcome: '',
    customer_needs: '',
    objective: 'traffic',
    conversion_action: '',
    eligibility_notes: '',
    categories: [] as string[],
  }
  const [a, setA] = useState(empty)
  const [error, setError] = useState<unknown>(null)
  const up = (k: keyof typeof empty) => (v: string) => setA((x) => ({ ...x, [k]: v }))
  async function save() {
    setError(null)
    try {
      await api.founderSaveAdvertiser(a as Partial<Advertiser>)
      setA(empty)
      await onSaved()
    } catch (e) {
      setError(e)
    }
  }
  return (
    <Card className="space-y-3 p-5">
      <h3 className="font-display text-base font-bold text-ink-900">Onboard an advertiser</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Text label="Advertiser name" value={a.name} onChange={up('name')} />
        <Text label="Website" value={a.website} onChange={up('website')} />
        <Text label="What they sell" value={a.offering} onChange={up('offering')} area />
        <Text label="Problem it solves" value={a.problem_solved} onChange={up('problem_solved')} area />
        <Text label="Desired customer outcome" value={a.desired_outcome} onChange={up('desired_outcome')} area />
        <Text label="Customer needs it meets" value={a.customer_needs} onChange={up('customer_needs')} area />
        <label className="block text-sm font-semibold text-ink-800">
          Campaign objective
          <select aria-label="Campaign objective" value={a.objective} onChange={(e) => up('objective')(e.target.value)} className={field}>
            {OBJECTIVES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <Text label="Conversion action" value={a.conversion_action} onChange={up('conversion_action')} />
        <Text label="Eligibility limits (optional)" value={a.eligibility_notes} onChange={up('eligibility_notes')} />
      </div>
      <Picks legend="Commercial categories" options={admin.categories} value={a.categories} onChange={(v) => setA((x) => ({ ...x, categories: v }))} />
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      <button type="button" onClick={save} className={buttonClass('primary', 'sm')}>
        Save advertiser
      </button>
    </Card>
  )
}

type CampaignDraft = {
  id?: string
  advertiser_id: string
  name: string
  placement: Campaign['placement']
  categories: string[]
  context_topics: string[]
  allow_general: boolean
  starts_on: string
  ends_on: string
  daily_cap: string
  price: string
  delivery_limit: string
  headline: string
  body: string
  cta_label: string
  landing_url: string
  creative_kind: 'text' | 'image' | 'video'
  media_path: string
  media_alt: string
}

function draftOf(c: Campaign | undefined, admin: AdsAdmin): CampaignDraft {
  const today = new Date().toISOString().slice(0, 10)
  const later = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
  if (!c) {
    const approved = admin.advertisers.filter((x) => x.status === 'approved')
    return {
      advertiser_id: approved[0]?.id ?? '',
      name: '',
      placement: 'both',
      categories: [],
      context_topics: [],
      allow_general: false,
      starts_on: today,
      ends_on: later,
      daily_cap: '3',
      price: '',
      delivery_limit: '',
      headline: '',
      body: '',
      cta_label: 'Learn more',
      landing_url: 'https://',
      creative_kind: 'text',
      media_path: '',
      media_alt: '',
    }
  }
  return {
    id: c.id,
    advertiser_id: c.advertiser_id,
    name: c.name,
    placement: c.placement,
    categories: c.categories,
    context_topics: c.context_topics,
    allow_general: c.allow_general,
    starts_on: c.starts_on,
    ends_on: c.ends_on,
    daily_cap: String(c.daily_cap),
    price: c.price_cents ? (c.price_cents / 100).toFixed(2) : '',
    delivery_limit: c.delivery_limit ? String(c.delivery_limit) : '',
    headline: c.headline,
    body: c.body,
    cta_label: c.cta_label,
    landing_url: c.landing_url,
    creative_kind: c.creative_kind ?? 'text',
    media_path: c.media_path ?? '',
    media_alt: c.media_alt ?? '',
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/**
 * The ad exactly as members see it (the same card, label and button as AdSlot),
 * built from the form. Nothing is served or recorded, and its controls do nothing.
 */
export function AdPreview({
  advertiser,
  draft,
  mediaUrl,
}: {
  advertiser: string
  draft: Pick<CampaignDraft, 'placement' | 'headline' | 'body' | 'cta_label' | 'landing_url' | 'creative_kind' | 'media_alt'>
  mediaUrl: string | null
}) {
  const variants: Array<{ key: AdSurface; title: string; label: string }> = []
  if (draft.placement !== 'content') variants.push({ key: 'feed', title: 'In the Home feed', label: advertiser || 'Advertiser' })
  if (draft.placement !== 'feed') variants.push({ key: 'content', title: "Under a creator's post", label: "shown with a creator's post" })
  return (
    <div data-testid="ad-preview" aria-label="Preview as members see it" role="region" className="space-y-3">
      <p className="text-caption font-bold uppercase tracking-wide text-ink-600">Preview as members see it</p>
      <p className="text-meta text-ink-600">A preview only: nothing is served or recorded, and its buttons do nothing.</p>
      {variants.map((v) => (
        <div key={v.key} data-testid={`ad-preview-${v.key}`}>
          <p className="mb-1 text-meta font-semibold text-ink-700">{v.title}</p>
          <Card className="border border-dashed border-ink-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-caption font-bold uppercase tracking-wide text-ink-600">
                <Megaphone className="h-3.5 w-3.5" aria-hidden="true" /> Sponsored · {v.label}
              </p>
              <span className="text-meta font-semibold text-brand-700 underline underline-offset-2">Why this ad</span>
            </div>
            {draft.creative_kind === 'image' && mediaUrl && (
              <img src={mediaUrl} alt={draft.media_alt} className="mt-3 max-h-80 w-full rounded-2xl bg-ink-100 object-cover" />
            )}
            {draft.creative_kind === 'video' && mediaUrl && (
              <AdVideo url={mediaUrl} label={draft.media_alt} onPlayed={() => undefined} onEnded={() => undefined} />
            )}
            {draft.creative_kind !== 'text' && !mediaUrl && (
              <div className="mt-3 flex aspect-video w-full items-center justify-center rounded-2xl bg-ink-100 text-meta text-ink-600">Choose the file</div>
            )}
            <p className="mt-2 font-display text-subhead font-bold text-ink-900">{draft.headline || 'Headline'}</p>
            <p className="mt-1 text-body text-ink-700">{draft.body || 'Text'}</p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-meta text-ink-600">{hostOf(draft.landing_url)}</span>
              <span className={buttonClass('secondary', 'sm')} aria-hidden="true">
                {draft.cta_label || 'Learn more'} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-meta font-semibold text-ink-600" aria-hidden="true">
              <span>Relevant</span>
              <span>Not relevant</span>
              <span>Hide this ad</span>
              <span>Report ad</span>
            </div>
          </Card>
        </div>
      ))}
    </div>
  )
}

function CampaignForm({
  admin,
  campaign,
  onSaved,
  onCancel,
  withLimit = true,
}: {
  admin: AdsAdmin
  /** A saved draft or paused campaign to edit (live campaigns are locked; ended ones are final). */
  campaign?: Campaign
  /** The database enforces a delivery limit (20261231920000); before it the field would be dropped on save, so it isn't shown. */
  withLimit?: boolean
  onSaved: () => Promise<void>
  onCancel?: () => void
}) {
  const api = useAppApi()
  const approved = admin.advertisers.filter((x) => x.status === 'approved' || x.id === campaign?.advertiser_id)
  const [c, setC] = useState<CampaignDraft>(() => draftOf(campaign, admin))
  const [error, setError] = useState<unknown>(null)
  const editing = !!campaign
  const up = (k: keyof CampaignDraft) => (v: string) => setC((x) => ({ ...x, [k]: v }))
  async function save() {
    setError(null)
    try {
      if (!c.advertiser_id) throw new AppApiError('advertiser_not_approved')
      const { price, daily_cap, delivery_limit, ...rest } = c
      const limit = delivery_limit.trim() === '' ? null : Number(delivery_limit)
      if (limit !== null && (!Number.isInteger(limit) || limit < 1)) throw new AppApiError('invalid_request')
      await api.founderSaveCampaign({
        ...rest,
        daily_cap: Number(daily_cap) || 3,
        price_cents: Math.round(Number(price || 0) * 100),
        ...(withLimit ? { delivery_limit: limit } : {}),
      } as Partial<Campaign>)
      if (!editing) setC(draftOf(undefined, admin))
      await onSaved()
    } catch (e) {
      setError(e)
    }
  }
  const advertiser = admin.advertisers.find((x) => x.id === c.advertiser_id)?.name ?? ''
  const mediaUrl = c.creative_kind !== 'text' && c.media_path ? api.adCreativeUrl(c.media_path) : null
  return (
    <div data-testid={editing ? 'campaign-edit' : 'campaign-new'}>
      <Card className="p-5">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-3">
            <h3 className="font-display text-base font-bold text-ink-900">{editing ? `Edit ${campaign.name}` : 'New campaign'}</h3>
            {editing && (
              <p className="text-meta text-ink-600">
                Saved {campaign.status === 'paused' ? 'paused' : 'as a draft'}. Live campaigns are locked: pause one to edit it.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-semibold text-ink-800">
                Advertiser (approved)
                <select
                  aria-label="Advertiser (approved)"
                  value={c.advertiser_id}
                  disabled={editing}
                  onChange={(e) => up('advertiser_id')(e.target.value)}
                  className={field}
                >
                  {approved.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              <Text label="Campaign name" value={c.name} onChange={up('name')} />
              <label className="block text-sm font-semibold text-ink-800">
                Placement
                <select aria-label="Placement" value={c.placement} onChange={(e) => up('placement')(e.target.value)} className={field}>
                  <option value="both">With creators' posts and in the feed</option>
                  <option value="content">With creators' posts (shared revenue)</option>
                  <option value="feed">In the feed (Splitpost revenue)</option>
                </select>
              </label>
              <Text label="Starts (YYYY-MM-DD)" value={c.starts_on} onChange={up('starts_on')} />
              <Text label="Ends (YYYY-MM-DD)" value={c.ends_on} onChange={up('ends_on')} />
              <Text label="Daily cap per member (1 to 3)" value={c.daily_cap} onChange={up('daily_cap')} />
              {withLimit && <Text label="Delivery limit (ads served in total, optional)" value={c.delivery_limit} onChange={up('delivery_limit')} />}
              <Text label="Simulated price ($)" value={c.price} onChange={up('price')} />
              <Text label="Headline" value={c.headline} onChange={up('headline')} />
              <Text label="Text" value={c.body} onChange={up('body')} area />
              <Text label="Button label" value={c.cta_label} onChange={up('cta_label')} />
              <Text label="Landing page" value={c.landing_url} onChange={up('landing_url')} />
              <label className="block text-sm font-semibold text-ink-800">
                Creative
                <select aria-label="Creative" value={c.creative_kind} onChange={(e) => up('creative_kind')(e.target.value)} className={field}>
                  <option value="text">Text only</option>
                  <option value="image">Image</option>
                  <option value="video">Simple video (MP4)</option>
                </select>
              </label>
              {c.creative_kind !== 'text' && (
                <>
                  <label className="block text-sm font-semibold text-ink-800">
                    File (uploaded to the ad-creatives bucket)
                    <select
                      aria-label="File (uploaded to the ad-creatives bucket)"
                      value={c.media_path}
                      onChange={(e) => up('media_path')(e.target.value)}
                      className={field}
                    >
                      <option value="">Choose a file</option>
                      {(admin.creatives ?? [])
                        .filter((f) => (c.creative_kind === 'video' ? f.type === 'video/mp4' : (f.type ?? '').startsWith('image/')))
                        .map((f) => (
                          <option key={f.path} value={f.path}>
                            {f.path}
                          </option>
                        ))}
                    </select>
                  </label>
                  <Text label="Text alternative (what the image or video shows)" value={c.media_alt} onChange={up('media_alt')} />
                </>
              )}
            </div>
            {withLimit && (
              <p className="text-meta text-ink-600">
                Delivery limit: serving stops once this many ads have been served in total. Leave it empty for no total limit (dates, the daily cap and
                pausing still apply).
              </p>
            )}
            {c.creative_kind !== 'text' && (
              <p className="text-meta text-ink-600">
                Upload the file in Supabase, Storage, ad-creatives (JPEG, PNG or WebP, or MP4 up to 8 MB), then choose it here. A campaign can't be published
                until its file is there.
              </p>
            )}
            <Picks
              legend="Commercial categories (choose one or more)"
              hint="Approved categories only; sensitive ones are never offered. A member sees the ad if they chose any of these, and counts once however many they chose."
              counted
              options={admin.categories}
              value={c.categories}
              onChange={(v) => setC((x) => ({ ...x, categories: v }))}
            />
            <Picks
              legend="Content topics for contextual ads (never faith or health)"
              options={admin.topics}
              value={c.context_topics}
              onChange={(v) => setC((x) => ({ ...x, context_topics: v }))}
            />
            <label className="flex items-center gap-2 text-sm text-ink-800">
              <input
                type="checkbox"
                checked={c.allow_general}
                onChange={(e) => setC((x) => ({ ...x, allow_general: e.target.checked }))}
                className="h-4 w-4 accent-brand-600"
              />
              Allow a non-personalized fallback when nothing matches
            </label>
            {error !== null && <Message tone="error">{messageFor(error)}</Message>}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={save} className={buttonClass('primary', 'sm')}>
                {editing ? 'Save changes' : 'Save campaign (as draft)'}
              </button>
              {onCancel && (
                <button type="button" onClick={onCancel} className={buttonClass('secondary', 'sm')}>
                  Cancel
                </button>
              )}
            </div>
          </div>
          <AdPreview advertiser={advertiser} draft={c} mediaUrl={mediaUrl} />
        </div>
      </Card>
    </div>
  )
}

/** How a campaign's status reads in the Control Center: active is Live, completed is Ended. */
export function campaignState(c: Pick<Campaign, 'status' | 'ends_on'>, today = new Date().toISOString().slice(0, 10)) {
  if (c.status === 'completed') return { label: 'Ended', tone: 'ended' as const }
  if (c.status === 'draft') return { label: 'Draft', tone: 'draft' as const }
  if (c.status === 'paused') return { label: 'Paused', tone: 'paused' as const }
  if (c.ends_on < today) return { label: 'Ended (dates passed)', tone: 'ended' as const }
  return { label: 'Live', tone: 'live' as const }
}
const STATUS_WORD: Record<Campaign['status'], string> = { draft: 'Draft', active: 'Live', paused: 'Paused', completed: 'Ended' }

function StatusChip({ c }: { c: Pick<Campaign, 'status' | 'ends_on'> }) {
  const s = campaignState(c)
  return (
    <span
      data-testid="campaign-status"
      className={clsx(
        'ml-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption font-bold',
        s.tone === 'live' && 'bg-sp-secondary-tint text-sp-secondary-text',
        s.tone === 'paused' && 'bg-spark-50 text-spark-700',
        s.tone === 'draft' && 'bg-ink-100 text-ink-700',
        s.tone === 'ended' && 'border border-ink-300 text-ink-700',
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {s.label}
    </span>
  )
}

/** Served ads against the delivery limit (actual), or the count alone when there is no limit. */
export function deliveryText(served: number, limit: number | null | undefined) {
  if (!limit) return `${served.toLocaleString('en-US')} served · no total limit`
  const pctDone = Math.min(100, Math.round((served / limit) * 100))
  return `${served.toLocaleString('en-US')} / ${limit.toLocaleString('en-US')} served · ${pctDone}%`
}

function Delivery({ served, limit }: { served: number; limit: number | null | undefined }) {
  const pctDone = limit ? Math.min(100, Math.round((served / limit) * 100)) : null
  return (
    <div data-testid="campaign-delivery" className="mt-2">
      {pctDone !== null && (
        <div
          role="progressbar"
          aria-label="Delivery against the limit"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pctDone}
          className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-ink-100"
        >
          <div className="h-full rounded-full bg-brand-600" style={{ width: `${pctDone}%` }} />
        </div>
      )}
      <p className="mt-1 text-meta tabular-nums text-ink-700">
        {deliveryText(served, limit)}
        {limit && served >= limit ? ' · limit reached, no longer served' : ''}
      </p>
    </div>
  )
}

/** recorded: the database keeps a status log with the reason (20261231920000); before it the reason isn't stored. */
function CampaignActions({ c, onDone, onEdit, recorded = true }: { c: Campaign; onDone: () => Promise<void>; onEdit: () => void; recorded?: boolean }) {
  const api = useAppApi()
  const [ending, setEnding] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<unknown>(null)
  const reasonId = useId()
  async function set(status: Campaign['status'], why: string) {
    setError(null)
    try {
      await api.founderSetCampaignStatus(c.id, status, why)
      setEnding(false)
      setReason('')
      await onDone()
    } catch (e) {
      setError(e)
    }
  }
  if (c.status === 'completed') return <p className="mt-2 text-meta text-ink-600">Ended. An ended campaign can't be changed or restarted.</p>
  const sr = <span className="sr-only">{` ${c.name}`}</span>
  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-2">
        {c.status === 'draft' && (
          <button type="button" onClick={() => set('active', 'Published from the Control Center')} className={buttonClass('primary', 'sm')}>
            Publish{sr}
          </button>
        )}
        {c.status === 'active' && (
          <button type="button" onClick={() => set('paused', 'Paused from the Control Center')} className={buttonClass('secondary', 'sm')}>
            Pause{sr}
          </button>
        )}
        {c.status === 'paused' && (
          <button type="button" onClick={() => set('active', 'Resumed from the Control Center')} className={buttonClass('primary', 'sm')}>
            Resume{sr}
          </button>
        )}
        {c.status !== 'active' && (
          <button type="button" onClick={onEdit} className={buttonClass('secondary', 'sm')}>
            Edit{sr}
          </button>
        )}
        <button type="button" aria-expanded={ending} onClick={() => setEnding((x) => !x)} className={clsx(buttonClass('secondary', 'sm'), 'text-danger')}>
          End{sr}
        </button>
      </div>
      {c.status === 'active' && <p className="mt-1 text-meta text-ink-600">Live campaigns are locked. Pause to edit.</p>}
      {ending && (
        <div className="mt-2 space-y-2 rounded-2xl bg-paper p-3" role="group" aria-label={`End ${c.name}`}>
          <p className="text-meta font-semibold text-ink-800">Ending is final: the campaign stops serving and can't be restarted or edited. Reports stay.</p>
          <label htmlFor={reasonId} className="block text-sm font-semibold text-ink-800">
            {recorded ? 'Reason (recorded)' : 'Reason'}
          </label>
          <input id={reasonId} value={reason} onChange={(e) => setReason(e.target.value)} className={field} />
          <button type="button" disabled={reason.trim() === ''} onClick={() => set('completed', reason)} className={buttonClass('danger', 'sm')}>
            End campaign{sr}
          </button>
        </div>
      )}
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
    </div>
  )
}

function History({ events }: { events: CampaignLifecycle['events'] }) {
  if (events.length === 0) return null
  return (
    <details className="mt-2 text-meta text-ink-700">
      <summary className="cursor-pointer font-semibold text-ink-800">Status history</summary>
      <ol className="mt-1 space-y-0.5" data-testid="campaign-history">
        {events.map((e, i) => (
          <li key={i}>
            {new Date(e.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}: {e.from ? `${STATUS_WORD[e.from]} → ` : ''}
            {STATUS_WORD[e.to]} by {e.by}. {e.reason}
          </li>
        ))}
      </ol>
    </details>
  )
}

const few = (n: number | null) => (n === null ? 'fewer than 10' : String(n))

/** Advertiser intelligence: what happened, what it means, what to do next (aggregate only). */
export function campaignStory(r: CampaignReport): Story {
  const ctr = (n: { impressions: number; clicks: number }) => (n.impressions > 0 ? n.clicks / n.impressions : null)
  const happened =
    r.impressions === 0
      ? 'No valid impressions yet.'
      : `${r.impressions} valid impressions and ${r.clicks} outbound clicks${r.ctr === null ? '' : ` (${(r.ctr * 100).toFixed(1)}% click-through)`}; ${r.verifiedConversions} verified conversions.`
  const pref = ctr(r.byMatch.preference)
  const gen = ctr(r.byMatch.general)
  const negative = r.notRelevant + r.hidden + r.reported
  let means: string
  if (r.byMatch.preference.impressions < 100 || (r.byMatch.general.impressions < 100 && r.byMatch.context.impressions < 100))
    means = 'Too few impressions yet to compare preference-based and other delivery; treat differences as noise.'
  else if (pref !== null && gen !== null)
    means = `Preference-based delivery clicked at ${(pref * 100).toFixed(1)}% against ${(gen * 100).toFixed(1)}% when not personalized.`
  else means = 'Delivery is mostly one kind so far.'
  if (r.impressions > 0 && negative / r.impressions > 0.05)
    means += ` ${negative} members found it not relevant, hid it or reported it: more than 5% of impressions.`
  const next =
    r.impressions > 0 && negative / r.impressions > 0.05
      ? 'Review the creative and categories with the advertiser before extending the campaign.'
      : r.verifiedConversions === 0 && r.clicks > 0
        ? 'Ask the advertiser for their conversion report so it can be verified.'
        : r.eligibleAudience === null
          ? 'The audience who chose these categories is still small; consider contextual topics or a non-personalized fallback.'
          : 'Keep the campaign running and compare again next week.'
  return { happened, means, next }
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-2xl bg-card p-3">
      <p className="font-display text-title font-bold tabular-nums text-ink-900">{value}</p>
      <p className="text-meta text-ink-600">{label}</p>
    </div>
  )
}

function ReportView({ campaign, limit }: { campaign: Campaign; limit: number | null }) {
  const api = useAppApi()
  const [r, setR] = useState<CampaignReport | null>(null)
  const [month, setMonth] = useState(() => {
    const d = new Date()
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 7)
  })
  const [conv, setConv] = useState('')
  const [selfConv, setSelfConv] = useState('')
  const [note, setNote] = useState('')
  const [net, setNet] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const load = useCallback(async () => setR(await api.founderCampaignReport(campaign.id)), [api, campaign.id])
  useEffect(() => {
    void load().catch(setError)
  }, [load])
  if (!r) return <Spinner label="Loading the report…" />
  const rows: Array<[string, string]> = [
    ['Eligible audience (chose a matching category)', few(r.eligibleAudience)],
    ['Reach', few(r.reach)],
    ['Valid impressions', String(r.impressions)],
    ['Outbound clicks', String(r.clicks)],
    ['Click-through rate', r.ctr === null ? 'n/a' : `${(r.ctr * 100).toFixed(1)}%`],
    ['Verified conversions', String(r.verifiedConversions)],
    ['Self-reported conversions (not verified)', r.selfReportedConversions === null ? 'none recorded' : String(r.selfReportedConversions)],
    ['Relevant / not relevant', `${r.relevant} / ${r.notRelevant}`],
    ['Hidden / reported', `${r.hidden} / ${r.reported}`],
    ['By preference (impressions, clicks)', `${r.byMatch.preference.impressions}, ${r.byMatch.preference.clicks}`],
    ['By context (impressions, clicks)', `${r.byMatch.context.impressions}, ${r.byMatch.context.clicks}`],
    ['Not personalized (impressions, clicks)', `${r.byMatch.general.impressions}, ${r.byMatch.general.clicks}`],
    ...(r.byCategory ?? []).map(
      (b) =>
        [
          `Chose ${b.label} (impressions, clicks)`,
          `${b.impressions === null ? 'fewer than 10' : b.impressions}, ${b.clicks === null ? 'fewer than 10' : b.clicks}`,
        ] as [string, string],
    ),
    ['With creators’ posts / in the feed', `${r.contentImpressions} / ${r.feedImpressions}`],
    ['Delivery (ads served)', deliveryText(r.served, limit)],
    ...(r.creativeKind === 'video' ? ([['Video plays (3 s) / completions', `${r.videoPlays} / ${r.videoCompletions}`]] as Array<[string, string]>) : []),
    ['Advertiser satisfaction', r.advertiserSatisfaction === null ? 'not recorded' : `${r.advertiserSatisfaction} of 5`],
  ]
  async function act(f: () => Promise<string>) {
    setError(null)
    setMsg(null)
    try {
      setMsg(await f())
      await load()
    } catch (e) {
      setError(e)
    }
  }
  return (
    <div className="mt-3 space-y-3 rounded-2xl bg-paper p-4" data-testid="campaign-report">
      <p className="text-meta font-semibold text-ink-700">Actual observations, aggregate only. Groups under 10 are withheld; nothing identifies a member.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="campaign-tiles">
        <Tile value={String(r.impressions)} label="Valid impressions" />
        <Tile value={few(r.reach)} label="Unique reach" />
        <Tile value={String(r.clicks)} label="Outbound clicks" />
        <Tile value={r.ctr === null ? 'n/a' : `${(r.ctr * 100).toFixed(1)}%`} label="Click-through rate" />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-2xl bg-card p-3" data-testid="campaign-delivery-report">
          <p className="font-display text-base font-bold text-ink-900">Delivery</p>
          <Delivery served={r.served} limit={limit} />
          <p className="mt-1 text-meta text-ink-600">Served ads, counted when shown (actual). Valid impressions need half the ad on screen for a second.</p>
        </div>
        {r.creativeKind === 'video' && (
          <div className="rounded-2xl bg-card p-3" data-testid="campaign-video">
            <p className="font-display text-base font-bold text-ink-900">Video engagement</p>
            <p className="mt-1 text-meta tabular-nums text-ink-700">
              {r.videoPlays} plays (3 seconds) · {r.videoCompletions} watched to the end
              {r.videoPlays > 0 ? ` · ${Math.round((r.videoCompletions / r.videoPlays) * 100)}% of plays` : ''}
            </p>
          </div>
        )}
      </div>
      <Steps story={campaignStory(r)} />
      <button
        type="button"
        className={buttonClass('secondary', 'sm')}
        onClick={() => {
          const body = [
            'metric,value',
            ...rows.map(([k, v]) => `"${k}","${v}"`),
            `"Revenue recorded (simulated)","${simulatedDollars(r.simulatedRevenueCents)}"`,
          ].join('\n')
          const url = URL.createObjectURL(new Blob([body], { type: 'text/csv' }))
          const a = document.createElement('a')
          a.href = url
          a.download = `campaign-${campaign.name}.csv`
          a.click()
          setTimeout(() => URL.revokeObjectURL(url), 1000)
        }}
      >
        Export report (CSV)
      </button>
      <dl className="grid gap-2 text-body sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt className="text-caption text-ink-600">{k}</dt>
            <dd className="font-semibold tabular-nums text-ink-900">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block text-sm font-semibold text-ink-800">
          Month
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={field} />
        </label>
        <Text label="Verified conversions" value={conv} onChange={setConv} />
        <Text label="How they were verified" value={note} onChange={setNote} />
        <Text label="Self-reported by the advertiser (optional)" value={selfConv} onChange={setSelfConv} />
      </div>
      <button
        type="button"
        className={buttonClass('secondary', 'sm')}
        onClick={() =>
          act(
            async () => (
              await api.founderRecordConversions(campaign.id, `${month}-01`, Number(conv), note, selfConv.trim() === '' ? null : Number(selfConv)),
              'Conversions recorded.'
            ),
          )
        }
      >
        Record verified conversions
      </button>
      <div className="rounded-2xl border border-dashed border-spark-300 bg-card p-3" data-testid="campaign-simulated">
        <p className="flex items-center gap-2 font-display text-base font-bold text-ink-900">
          Revenue attribution{' '}
          <span className="rounded-full bg-spark-100 px-2 py-0.5 text-caption font-bold uppercase tracking-wide text-spark-700">Simulated</span>
        </p>
        <dl className="mt-1 text-body">
          <div className="flex justify-between gap-2">
            <dt className="text-ink-700">Revenue recorded (simulated)</dt>
            <dd className="font-semibold tabular-nums text-ink-900">{simulatedDollars(r.simulatedRevenueCents)}</dd>
          </div>
        </dl>
        <p className="mt-1 text-meta text-ink-600">
          Simulated for the pilot: no money moves and nothing is paid. Attributing a finished month splits it by valid impressions: the share shown with
          creators' posts goes into those creators' simulated split (My Split), the feed share to Splitpost.
        </p>
        <div className="grid gap-2 sm:grid-cols-3">
          <Text label="Simulated net revenue for the month ($)" value={net} onChange={setNet} />
        </div>
        <button
          type="button"
          className={buttonClass('secondary', 'sm')}
          onClick={() =>
            act(async () => {
              const x = await api.founderAttributeCampaignRevenue(campaign.id, `${month}-01`, Math.round(Number(net) * 100))
              return `Attributed: ${simulatedDollars(x.contentCents)} to creators' content (shared), ${simulatedDollars(x.feedCents)} to the feed (Splitpost). Simulated.`
            })
          }
        >
          Attribute simulated revenue
        </button>
      </div>
      {msg && <Message tone="success">{msg}</Message>}
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
    </div>
  )
}

export function AdsManagePage() {
  const api = useAppApi()
  const { founder } = useFeedbackAccess()
  const [admin, setAdmin] = useState<AdsAdmin | null | undefined>(undefined)
  const [demand, setDemand] = useState<Array<{ category: string; label: string; members: number | null }>>([])
  const [open, setOpen] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [lifecycle, setLifecycle] = useState<Record<string, CampaignLifecycle>>({})
  // Whether the database has the ads lifecycle (20261231920000): the delivery limit and the recorded status log.
  const [hasLifecycle, setHasLifecycle] = useState(false)
  const [error, setError] = useState<unknown>(null)
  // Approving confirms the Advertising Policy (founder decision, Nov 25), advertiser by advertiser.
  const [policyOk, setPolicyOk] = useState<Record<string, boolean>>({})
  const load = useCallback(async () => {
    try {
      const a = await api.founderAds()
      setAdmin(a)
      if (a) {
        setDemand(await api.founderAdDemand())
        // Delivery against the limit and the status history (20261231920000); nothing before it.
        const l = await api.founderAdsLifecycle().catch(() => null)
        setLifecycle(Object.fromEntries((l ?? []).map((x) => [x.campaign_id, x])))
        setHasLifecycle(l !== null)
      }
    } catch (e) {
      setError(e)
    }
  }, [api])
  useEffect(() => {
    if (founder) void load()
  }, [load, founder])
  if (!founder) return <Message tone="info">Only the founder can see this.</Message>
  if (error !== null && admin === undefined) return <Message tone="error">{messageFor(error)}</Message>
  if (admin === undefined) return <Spinner label="Loading advertising…" />
  if (admin === null) return <Message tone="info">Advertising isn't available on this database yet.</Message>
  async function act(f: () => Promise<void>) {
    setError(null)
    try {
      await f()
      await load()
    } catch (e) {
      setError(e)
    }
  }
  return (
    <>
      <PageHeader title="Advertising" subtitle="Founder only. Managed onboarding, campaigns and aggregate reports. Money is simulated during the pilot." />
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      <h2 className="mb-2 mt-2 font-display text-lg font-bold text-ink-900">Advertisers</h2>
      <ul className="mb-3 space-y-2" aria-label="Advertisers">
        {admin.advertisers.map((a) => (
          <li key={a.id}>
            <Card className="p-4 text-body">
              <p className="font-semibold text-ink-900">
                {a.name} <span className="ml-1 text-caption font-bold uppercase text-ink-600">{a.status}</span>
              </p>
              {a.requested_by_username && <p className="text-meta font-semibold text-brand-800">Requested by @{a.requested_by_username} from their account</p>}
              <p className="mt-1 text-ink-700">
                {a.offering}. Solves: {a.problem_solved}. Outcome: {a.desired_outcome}.
              </p>
              {a.status === 'pending' && (
                <label className="mt-2 flex gap-2 text-meta leading-snug text-ink-800">
                  <input
                    type="checkbox"
                    checked={!!policyOk[a.id]}
                    onChange={(e) => setPolicyOk((p) => ({ ...p, [a.id]: e.target.checked }))}
                    className="mt-0.5 h-5 w-5 shrink-0"
                  />
                  <span>
                    Meets the Advertising Policy: no deceptive financial claims, get-rich-quick schemes, guaranteed returns or predatory products, and not a
                    regulated financial product (those wait for legal review).<span className="sr-only">{` ${a.name}`}</span>
                  </span>
                </label>
              )}
              {a.status === 'pending' && (
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={!policyOk[a.id]}
                    onClick={() =>
                      act(() =>
                        api.founderReviewAdvertiser(
                          a.id,
                          true,
                          'Meets the Advertising Policy (no deceptive financial claims, get-rich-quick schemes, guaranteed returns, predatory or regulated financial products)',
                        ),
                      )
                    }
                    className={buttonClass('primary', 'sm')}
                  >
                    Approve<span className="sr-only">{` ${a.name}`}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => act(() => api.founderReviewAdvertiser(a.id, false, 'Does not meet the Advertising Policy'))}
                    className={buttonClass('secondary', 'sm')}
                  >
                    Decline<span className="sr-only">{` ${a.name}`}</span>
                  </button>
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>
      <AdvertiserForm admin={admin} onSaved={load} />
      <h2 className="mb-2 mt-6 font-display text-lg font-bold text-ink-900">Campaigns</h2>
      <ul className="mb-3 space-y-2" aria-label="Campaigns">
        {admin.campaigns.map((c) => {
          const life = lifecycle[c.id]
          const limit = life ? life.delivery_limit : (c.delivery_limit ?? null)
          return (
            <li key={c.id} data-testid="campaign-row">
              <Card className="p-4 text-body">
                <p className="font-semibold text-ink-900">
                  {c.name} · {c.advertiser} <StatusChip c={c} />
                </p>
                <p className="mt-1 text-ink-700">
                  {c.headline} · {c.placement === 'both' ? 'posts and feed' : c.placement === 'content' ? "creators' posts" : 'feed'} · {c.starts_on} to{' '}
                  {c.ends_on} · {c.creative_kind === 'image' ? 'Image' : c.creative_kind === 'video' ? 'Video' : 'Text'}
                </p>
                {c.categories.length > 0 && (
                  <p className="mt-1 text-meta text-ink-600">
                    Categories: {c.categories.map((slug) => admin.categories.find((k) => k.slug === slug)?.label ?? slug).join(', ')}
                  </p>
                )}
                {life && <Delivery served={life.served} limit={limit} />}
                <CampaignActions c={c} onDone={load} onEdit={() => setEditing(editing === c.id ? null : c.id)} recorded={hasLifecycle} />
                <div className="mt-2">
                  <button
                    type="button"
                    aria-expanded={open === c.id}
                    onClick={() => setOpen(open === c.id ? null : c.id)}
                    className={buttonClass('secondary', 'sm')}
                  >
                    Report<span className="sr-only">{` for ${c.name}`}</span>
                  </button>
                </div>
                {life && <History events={life.events} />}
                {open === c.id && <ReportView campaign={c} limit={limit} />}
              </Card>
              {editing === c.id && c.status !== 'active' && c.status !== 'completed' && (
                <div className="mt-2">
                  <CampaignForm
                    key={c.id}
                    admin={admin}
                    campaign={c}
                    withLimit={hasLifecycle}
                    onSaved={async () => {
                      setEditing(null)
                      await load()
                    }}
                    onCancel={() => setEditing(null)}
                  />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <CampaignForm admin={admin} onSaved={load} withLimit={hasLifecycle} />
      <h2 className="mb-2 mt-6 font-display text-lg font-bold text-ink-900">Commercial demand</h2>
      <Card className="p-4">
        <p className="text-meta text-ink-600">Members who chose each category. Under 10 is withheld.</p>
        <ul className="mt-2 grid gap-1 text-body sm:grid-cols-2" data-testid="ad-demand">
          {demand.map((d) => (
            <li key={d.category} className="flex justify-between gap-2">
              <span>{d.label}</span>
              <span className="tabular-nums text-ink-700">{few(d.members)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}
