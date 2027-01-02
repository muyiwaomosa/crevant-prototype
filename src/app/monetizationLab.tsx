import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button, PageHeader, useToast } from '../components/ui'
import { Field, Message, Spinner } from '../public/auth/AuthUi'
import { messageFor, type AdTestReport, type VideoAdReport, type VideoLabBand, type VideoLabReport, type VideoLabSettings } from './api'
import { useAppApi } from './AppApiContext'
import { useFeedbackAccess } from './feedback'
import { Lines, Note, PERIODS, Section, TARGET_PER_1000_VIEWS, TD, TH, count, day, num, rate } from './adTestResults'
import { testAdName } from './testAds'

/**
 * The founder's Monetization Lab (docs/VIDEO-MEASUREMENT.md): what videos of each length cost to deliver and what ads in them
 * could bring in, with the test ads in videos (docs/VIDEO-ADS.md) once the database has them. "Measured" is what members' plays
 * and ads added up to; "Simulated" is worked out from prices the founder assumes. No advertiser pays, and nothing is earned,
 * charged or paid.
 */

/** Below this many plays a length is worked out from the assumptions instead: a handful says nothing. */
export const ENOUGH_PLAYS = 30
/** The lengths of the ad rules (20270205000000); a database from before still has BAND_NAMES. */
export const TIER_NAMES = { 1: 'Under 3 min', 2: '3 to 7 min', 3: '8 to 14 min', 4: '15 min or more' } as const
const TIER_SECONDS = { 1: 60, 2: 300, 3: 660, 4: 1050 } as const
/** Ads a video of this length can carry: one before it, and its breaks (ops.ad_video_spots). */
export const adsIn = (seconds: number): { before: number; breaks: number } => (seconds < 180 ? { before: 0, breaks: 0 } : { before: 1, breaks: seconds < 480 ? 0 : seconds < 900 ? 1 : 2 })
export const BAND_NAMES = { 1: 'Under 1 min', 2: '1 to 5 min', 3: '5 to 10 min', 4: 'Over 10 min' } as const
/** Assumed until measured: a typical video of each length (seconds), and how big videos are today (bytes a second: 720p at 2.63 Mbps). */
export const TYPICAL_SECONDS = { 1: 30, 2: 180, 3: 450, 4: 900 } as const
export const TODAY_BYTES_PER_SECOND = 328_750
/** Where a break would go, in seconds, and the shortest video that has it (ops.video_lab_report counts the same). */
export const BREAKS = [{ at: 360, from: 480 }, { at: 720, from: 840 }] as const
/** Data included in the Supabase plan each month before any of it is billed. */
export const INCLUDED_GB = 250

export type LabRow = {
  band: VideoLabBand['band']
  measured: boolean
  /** All for 1,000 plays. Money in Canadian dollars. */
  secondsEach: number
  gb: number
  cost: number
  ads: number
  revenue: number
  creators: number
  /** Splitpost's part after delivery is paid. */
  keeps: number
  /** The CPM at which Splitpost's part just pays for delivery; null where there is no ad to pay for it. */
  breakEven: number | null
}
/** One price for a GB, in Canadian dollars. */
export const cadPerGb = (s: Pick<VideoLabSettings, 'usdPerGb' | 'cadPerUsd'>) => s.usdPerGb * s.cadPerUsd

/** Money for some ads and some data, in Canadian dollars (pure). An ad chance only pays for the part of chances that are filled. */
export function videoMoney(ads: number, gb: number, s: VideoLabSettings) {
  const revenue = (ads * (s.fill / 100) * (s.cpmCents / 100)) / 1000
  const creators = (revenue * s.creator) / 100
  const cost = gb * cadPerGb(s)
  const perDollarOfCpm = (ads * (s.fill / 100) * (1 - s.creator / 100)) / 1000
  return { revenue, creators, cost, keeps: revenue - creators - cost, breakEven: perDollarOfCpm > 0 ? cost / perDollarOfCpm : null }
}

/** 1,000 plays of each length (pure): from the plays so far once there are enough, from the assumptions until then. */
export function labRow(b: VideoLabBand, s: VideoLabSettings, tiers = false): LabRow {
  const measured = b.plays >= ENOUGH_PLAYS
  let secondsEach: number
  let gb: number
  let ads: number
  if (measured) {
    secondsEach = b.watched / b.plays
    gb = (1000 * b.bytes) / b.plays / 1e9
    ads = (1000 * (b.beforeAds + b.breakAds)) / b.plays
  } else {
    const length = (tiers ? TIER_SECONDS : TYPICAL_SECONDS)[b.band]
    const share = s.watch / 100
    secondsEach = length * share
    gb = (1000 * secondsEach * (b.fileSeconds > 0 ? b.fileBytes / b.fileSeconds : TODAY_BYTES_PER_SECOND)) / 1e9
    // The assumed share of people is still there at each break. (Before the ad rules: one before a video of 5 minutes or more.)
    const { before, breaks } = tiers ? adsIn(length) : { before: length >= 300 ? 1 : 0, breaks: BREAKS.filter((x) => length >= x.from).length }
    ads = 1000 * (before + share * breaks)
  }
  return { band: b.band, measured, secondsEach, gb, ads, ...videoMoney(ads, gb, s) }
}

const money = (n: number) => `${n < -0.004 ? '−' : ''}$${Math.abs(n).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const data = (gb: number) => `${gb.toLocaleString('en-CA', { maximumFractionDigits: gb < 10 ? 2 : 0 })} GB`
const mins = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

/** Control Center's way in: only once the database has it. */
export function MonetizationLabLink() {
  const api = useAppApi()
  const [there, setThere] = useState(false)
  useEffect(() => {
    let live = true
    api.founderVideoLab?.(30).then(
      (r) => live && setThere(r != null),
      () => {},
    )
    return () => {
      live = false
    }
  }, [api])
  if (!there) return null
  return (
    <Link to="/app/control/monetization-lab" className="rounded-full bg-brand-50 px-3 py-1.5 text-brand-800">
      Monetization Lab
    </Link>
  )
}

export function MonetizationLabPage() {
  const { founder } = useFeedbackAccess()
  if (!founder) return <Message tone="info">Only the founder can see this.</Message>
  return <Lab />
}

function Lab() {
  const api = useAppApi()
  const [days, setDays] = useState<number>(30)
  const [r, setR] = useState<VideoLabReport | null | undefined>(undefined)
  const [ads, setAds] = useState<{ video: VideoAdReport | null; feed: AdTestReport | null }>({ video: null, feed: null })
  const [error, setError] = useState<unknown>(null)
  const [again, setAgain] = useState(0)
  const reload = useCallback(() => setAgain((n) => n + 1), [])
  useEffect(() => {
    let live = true
    setError(null)
    ;(api.founderVideoLab?.(days) ?? Promise.resolve(null)).then(
      (x) => live && setR(x),
      (e) => live && setError(e),
    )
    // The ads are extra: without them the rest of the lab stands.
    const none = () => null
    void Promise.all([(api.founderAdVideo?.(days) ?? Promise.resolve(null)).catch(none), (api.founderAdTest?.(days) ?? Promise.resolve(null)).catch(none)]).then(([video, feed]) => live && setAds({ video, feed }))
    return () => {
      live = false
    }
  }, [api, days, again])
  return (
    <div className="space-y-4" data-testid="monetization-lab">
      <PageHeader title="Monetization Lab" subtitle="What videos cost to deliver, and what ads in them could bring in." />
      <div role="group" aria-label="Period" className="flex gap-2">
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={p === days}
            onClick={() => setDays(p)}
            className={`min-h-11 px-4 text-sm font-semibold ${p === days ? 'bg-accent text-on-accent' : 'bg-paper text-ink-700'}`}
          >
            {p} days
          </button>
        ))}
      </div>
      {error !== null ? <Message tone="error">{messageFor(error)}</Message> : r === undefined ? <Spinner label="Loading the lab…" /> : r === null ? <Message tone="info">The Monetization Lab isn&apos;t ready here yet.</Message> : <Report r={r} ads={ads} reload={reload} />}
    </div>
  )
}

function Report({ r, ads, reload }: { r: VideoLabReport; ads: { video: VideoAdReport | null; feed: AdTestReport | null }; reload: () => void }) {
  const s = r.settings
  const [f, setF] = useState({ cpm: String(s.cpmCents / 100), fill: String(s.fill), creator: String(s.creator), watch: String(s.watch), usd: String(s.usdPerGb), cad: String(s.cadPerUsd), date: s.rateDate })
  const v = { cpm: num(f.cpm, 0, 1000), fill: num(f.fill, 0, 100, true), creator: num(f.creator, 0, 100, true), watch: num(f.watch, 1, 100, true), usd: num(f.usd, 0, 10), cad: num(f.cad, 0.5, 3) }
  const good = Object.values(v).every((x) => x !== null) && /^\d{4}-\d{2}-\d{2}$/.test(f.date)
  // The figures follow what is typed; while something typed can't be used, the saved numbers stand.
  const now: VideoLabSettings = good ? { cpmCents: Math.round(v.cpm! * 100), fill: v.fill!, creator: v.creator!, watch: v.watch!, usdPerGb: v.usd!, cadPerUsd: v.cad!, rateDate: f.date } : s
  return (
    <>
      {!r.on && <Message tone="info">Video measurement is switched off, so nothing new is counted. Turn it on in Control Center, Operational switches.</Message>}
      <Watched r={r} />
      {ads.video && <VideoAdsShown v={ads.video} reload={reload} />}
      <PerThousand r={r} s={now} />
      <SoFar r={r} s={now} />
      {ads.video && <Together r={r} video={ads.video} feed={ads.feed} s={now} />}
      <Assumptions f={f} setF={setF} s={now} good={good} reload={reload} />
    </>
  )
}

function Heads({ tiers }: { tiers: boolean }) {
  return (
    <>
      {([1, 2, 3, 4] as const).map((b) => (
        <TH key={b}>{(tiers ? TIER_NAMES : BAND_NAMES)[b]}</TH>
      ))}
    </>
  )
}

function Watched({ r }: { r: VideoLabReport }) {
  const rows: Array<readonly [string, (b: VideoLabBand) => string]> = [
    ['Plays', (b) => count(b.plays)],
    ['Chosen by the member', (b) => count(b.chosen)],
    ['Watched, each play', (b) => (b.plays > 0 ? mins(b.watched / b.plays) : 'None')],
    ['Watched, chosen plays', (b) => (b.chosen > 0 ? mins(b.watchedChosen / b.chosen) : 'None')],
    ['Data used, estimated', (b) => data(b.bytes / 1e9)],
    ['Published videos', (b) => count(b.videos)],
  ]
  return (
    <Section title="How long people watch" testId="lab-watched">
      <Table caption="Plays, watch time and data used, by video length" tiers={r.tiers === true} rows={rows.map(([label, of]) => [label, r.bands.map(of)])} />
      <Note>
        {r.since ? `Counted since ${day(`${r.since}T12:00:00`)}. ` : ''}Times are minutes and seconds. A play is a second or more; plays nobody chose are Home playing by itself. Your own plays, testers and Splitpost&apos;s accounts are left out here: {count(r.team.plays)}{' '}
        {r.team.plays === 1 ? 'play' : 'plays'}, {data(r.team.bytes / 1e9)}.
      </Note>
    </Section>
  )
}

function Table({ caption, rows, tiers, head = 'Video length' }: { caption: string; rows: Array<readonly [string, string[]]>; tiers: boolean; head?: string }) {
  return (
    <div className="mt-2 overflow-x-auto" role="region" aria-label={caption} tabIndex={0}>
      <table className="w-full text-meta text-ink-900">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-left text-ink-700">
            <TH first>{head}</TH>
            <Heads tiers={tiers} />
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map(([label, cells]) => (
            <tr key={label} className="border-t border-hairline">
              <th scope="row" className="py-2 text-left font-normal">
                {label}
              </th>
              {cells.map((c, i) => (
                <TD key={i}>{c}</TD>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function PerThousand({ r, s }: { r: VideoLabReport; s: VideoLabSettings }) {
  const tiers = r.tiers === true
  const rows = r.bands.map((b) => labRow(b, s, tiers))
  const best = rows.reduce((a, b) => (b.keeps > a.keeps ? b : a), rows[0])
  const lines: Array<readonly [string, (x: LabRow) => string]> = [
    ['Based on', (x) => (x.measured ? 'Plays' : 'A guess')],
    ['Watched, each play', (x) => mins(x.secondsEach)],
    ['Data used', (x) => data(x.gb)],
    ['Chances to show an ad', (x) => count(Math.round(x.ads))],
    ['Ads bring in', (x) => money(x.revenue)],
    [`Creators, ${s.creator}%`, (x) => money(x.creators)],
    ['Delivery cost', (x) => money(x.cost)],
    ['Splitpost keeps', (x) => money(x.keeps)],
    ['Break even CPM', (x) => (x.breakEven === null ? 'No ads' : money(x.breakEven))],
  ]
  return (
    <Section title="What 1,000 plays would make" simulated testId="lab-thousand">
      <p className="mt-1 text-body text-ink-700">In Canadian dollars. No advertiser, payment or payout is involved.</p>
      <Table caption="Simulated revenue, delivery cost and what Splitpost keeps for 1,000 plays, by video length" tiers={tiers} rows={lines.map(([label, of]) => [label, rows.map(of)])} />
      {best && best.keeps > 0 && (
        <p className="mt-3 text-body text-ink-900" data-testid="lab-best">
          Splitpost keeps the most on videos of {(tiers ? TIER_NAMES : BAND_NAMES)[best.band].toLowerCase()}: {money(best.keeps)} for 1,000 plays.
        </p>
      )}
      <Note>
        Break even CPM is what 1,000 ads would have to pay for Splitpost&apos;s part to cover delivery. Videos under {tiers ? 3 : 5} minutes carry no video ads, so here they only cost money; ads between posts are on the Ad test page. &quot;A guess&quot; uses your numbers
        below, until a length has {ENOUGH_PLAYS} plays.
      </Note>
    </Section>
  )
}

function SoFar({ r, s }: { r: VideoLabReport; s: VideoLabSettings }) {
  const sum = (of: (b: VideoLabBand) => number) => r.bands.reduce((n, b) => n + of(b), 0)
  const before = sum((b) => b.beforeAds)
  const breaks = sum((b) => b.breakAds)
  const gb = sum((b) => b.bytes) / 1e9
  const team = r.team.bytes / 1e9
  const m = videoMoney(before + breaks, gb + team, s)
  return (
    <Section title="This period, added up" simulated testId="lab-total">
      <Lines
        rows={[
          ['Data used, estimated', data(gb + team), 'Everyone, you and testers too'],
          ['Delivery at full price', money(m.cost), `Your Supabase plan includes ${INCLUDED_GB} GB a month, so your bill can be less, or nothing`],
          ['Chances for an ad before a video', count(before)],
          ['Chances for an ad during a video', count(breaks)],
          ['Ads would have brought in', money(m.revenue)],
          [`Creators, ${s.creator}%`, money(m.creators)],
          ['Splitpost would have kept', money(m.keeps), 'After creators and delivery'],
        ]}
      />
      <Note>Compare the data used with the usage page in Supabase once a month. Pictures, page loads and storing the files are not in this estimate.</Note>
    </Section>
  )
}

const SPOT_NAMES = { 0: 'Before the video', 1: 'During the video' } as const

/** What the test ads in videos did, and how often they come. */
function VideoAdsShown({ v, reload }: { v: VideoAdReport; reload: () => void }) {
  const api = useAppApi()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [copy, setCopy] = useState<ReadonlyMap<string, string>>(new Map())
  useEffect(() => {
    let live = true
    api.founderAdCampaigns?.(7).then(
      (c) => live && c && setCopy(new Map(c.campaigns.map((x) => [x.ad, `${x.name}: ${x.headline}`]))),
      () => {},
    )
    return () => {
      live = false
    }
  }, [api])
  const save = async (s: VideoAdReport['settings']) => {
    if (busy || !api.founderAdVideoSave) return
    setBusy(true)
    try {
      await api.founderAdVideoSave(s)
      toast({ tone: 'success', title: 'Saved' })
      reload()
    } catch (x) {
      toast({ tone: 'danger', title: "That couldn't be saved", body: messageFor(x) })
    }
    setBusy(false)
  }
  const counts = (label: string, c: VideoAdReport['bySpot'][number] | VideoAdReport['byAd'][number]) => [label, [count(c.started), rate(c.finished, c.started), rate(c.skipped, c.started), count(c.clicks), rate(c.clicks, c.started)]] as const
  const rows = [...v.bySpot.map((c) => counts(SPOT_NAMES[c.spot], c)), ...[...v.byAd].sort((a, b) => b.clicks / b.started - a.clicks / a.started).map((c) => counts(copy.get(c.ad) ?? testAdName(c.ad), c))]
  return (
    <Section title="Ads in videos" testId="lab-video-ads">
      <p className="mt-1 text-body text-ink-700" data-testid="lab-video-ads-state">
        {v.on ? (v.ready > 0 ? `On, with ${count(v.ready)} ${v.ready === 1 ? 'ad' : 'ads'} that ${v.ready === 1 ? 'has' : 'have'} a video.` : 'On, but no ad that is on has a video, so none shows.') : 'Off. Turn them on in Control Center, Operational switches, Test ads in videos.'}
      </p>
      <Lines
        rows={[
          ['Shown', count(v.shown)],
          ['Played', count(v.started), v.failed > 0 ? `${count(v.failed)} couldn't, and the video went straight on` : undefined],
          ['In view for 2 seconds', count(v.viewed), 'Viewable'],
          ['Members reached', count(v.members), v.members > 0 ? `${(v.started / v.members).toFixed(1)} times each` : undefined],
          ['Watched to the end', rate(v.finished, v.started)],
          ['Skipped', rate(v.skipped, v.started), v.skipped > 0 ? `After ${Math.round(v.skippedAt)} seconds on average` : undefined],
          ['Clicks to the website', count(v.clicks)],
          ['Click rate', rate(v.clicks, v.viewed), 'Of viewable ads'],
          ['Left before the ad played', rate(v.leftBefore, v.settled)],
          ['Left during the ad', rate(v.leftDuring, v.settled)],
          ['Left right after the ad', rate(v.leftAfter, v.settled), 'Didn\'t go on with the video for 10 seconds'],
          ['Hidden', count(v.hidden)],
        ]}
      />
      {rows.length > 0 && (
        <div className="mt-3 overflow-x-auto" role="region" aria-label="Ads in videos by place and by ad" tabIndex={0}>
          <table className="w-full text-meta text-ink-900">
            <caption className="sr-only">Ads in videos by place and by ad, best click rate first</caption>
            <thead>
              <tr className="text-left text-ink-700">
                <TH first>Place or ad</TH>
                {['Played', 'To the end', 'Skipped', 'Clicks', 'CTR'].map((h) => (
                  <TH key={h}>{h}</TH>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map(([label, cells]) => (
                <tr key={label} className="border-t border-hairline">
                  <th scope="row" className="py-2 text-left font-normal">
                    {label}
                  </th>
                  {cells.map((c, i) => (
                    <TD key={i}>{c}</TD>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-4 grid grid-cols-2 gap-3">
        {(
          [
            ['Videos with ads', v.settings.oneIn, [1, 2, 3, 5, 10], (n: number) => (n === 1 ? 'Every one' : `1 in ${n}`), (n: number) => ({ ...v.settings, oneIn: n })],
            ['Ads during a video', v.settings.breaks, [2, 1, 0], (n: number) => (n === 2 ? 'Up to 2' : n === 1 ? 'Only 1' : 'None'), (n: number) => ({ ...v.settings, breaks: n })],
          ] as const
        ).map(([label, value, options, name, next]) => (
          <label key={label} className="block text-sm font-semibold text-ink-900">
            {label}
            <select className="mt-1.5 min-h-[50px] w-full border border-ink-200 bg-paper px-3.5 text-base font-normal text-ink-900" value={value} disabled={busy} onChange={(e) => void save(next(Number(e.target.value)))}>
              {[...new Set([...options, value])].map((n) => (
                <option key={n} value={n}>
                  {name(n)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <Note>
        One before a video of 3 minutes or more, one more from 8 minutes and two more from 15. Members in the ad free group see none. {v.since ? `Counted since ${day(v.since)}; ` : ''}your own views and testers are left out, and each place and ad shows here from 10
        members.
      </Note>
    </Section>
  )
}

export type AllAds = { feed: number; video: number; revenue: number; creators: number; cost: number; keeps: number; /** For 1,000 valid content views of members who are shown ads; null before there are any. */ perThousand: number | null }
/** The ads that were really shown, at the assumed prices (pure): feed ads at the Ad test page's CPM and shares, video ads at the lab's. */
export function allAds(r: VideoLabReport, video: Pick<VideoAdReport, 'viewed' | 'bytes'>, feed: Pick<AdTestReport, 'viewed' | 'contentViewsAds' | 'settings'> | null, s: VideoLabSettings): AllAds {
  const inFeed = feed ? (feed.viewed * feed.settings.cpmCents) / 100_000 : 0
  const inVideo = (video.viewed * s.cpmCents) / 100_000
  const creators = (inFeed * (feed?.settings.creator ?? 0)) / 100 + (inVideo * s.creator) / 100
  const cost = ((r.bands.reduce((n, b) => n + b.bytes, 0) + r.team.bytes + video.bytes) / 1e9) * cadPerGb(s)
  const revenue = inFeed + inVideo
  return { feed: inFeed, video: inVideo, revenue, creators, cost, keeps: revenue - creators - cost, perThousand: feed && feed.contentViewsAds > 0 ? (1000 * revenue) / feed.contentViewsAds : null }
}

function Together({ r, video, feed, s }: { r: VideoLabReport; video: VideoAdReport; feed: AdTestReport | null; s: VideoLabSettings }) {
  const a = allAds(r, video, feed, s)
  return (
    <Section title="The ads people really saw" simulated testId="lab-together">
      <p className="mt-1 text-body text-ink-700">If every test ad in view this period had been paid for, in Canadian dollars.</p>
      <Lines
        rows={[
          ['Ads between posts', money(a.feed), feed ? `${count(feed.viewed)} in view, at CA$${(feed.settings.cpmCents / 100).toFixed(2)} for 1,000` : 'No feed ad results here'],
          ['Ads in videos', money(a.video), `${count(video.viewed)} in view, at CA$${(s.cpmCents / 100).toFixed(2)} for 1,000`],
          ['Together', money(a.revenue)],
          ['For 1,000 valid content views', a.perThousand === null ? 'No views yet' : money(a.perThousand), `The goal is CA$${TARGET_PER_1000_VIEWS}`],
          ['Creators', money(a.creators)],
          ['Delivery cost', money(a.cost), 'Every video, and the ads themselves'],
          ['Splitpost keeps', money(a.keeps), a.revenue > 0 ? `${Math.round((100 * a.keeps) / a.revenue)}% of what ads bring in` : 'After creators and delivery'],
        ]}
      />
      <Note>Prices and shares for ads between posts are on the Ad test page; the ones for videos are below. A valid content view is the first time a member sees a post by someone else.</Note>
    </Section>
  )
}

type Form = { cpm: string; fill: string; creator: string; watch: string; usd: string; cad: string; date: string }
function Assumptions({ f, setF, s, good, reload }: { f: Form; setF: (f: Form) => void; s: VideoLabSettings; good: boolean; reload: () => void }) {
  const api = useAppApi()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!good || busy || !api.founderVideoLabSave) return
    setBusy(true)
    try {
      await api.founderVideoLabSave(s)
      toast({ tone: 'success', title: 'Saved' })
      reload()
    } catch (x) {
      toast({ tone: 'danger', title: "That couldn't be saved", body: messageFor(x) })
    }
    setBusy(false)
  }
  const field = (key: keyof Form, label: string, more: { min?: number; max?: number; step?: string; hint?: string; type?: string } = {}) => (
    <Field id={`lab-${key}`} label={label} type={more.type ?? 'number'} inputMode={more.type ? undefined : 'decimal'} min={more.min} max={more.max} step={more.step} hint={more.hint} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
  )
  return (
    <Section title="The numbers behind it" simulated testId="lab-assumptions">
      <p className="mt-1 text-body text-ink-700">Change any of them and the tables follow. They pay, charge and switch on nothing.</p>
      <form className="mt-3 grid grid-cols-2 items-end gap-3" onSubmit={(e) => void submit(e)}>
        {field('cpm', '1,000 video ads pay, CA$', { min: 0, max: 1000, step: '0.01' })}
        {field('fill', 'Chances with an ad, %', { min: 0, max: 100, step: '1' })}
        {field('creator', 'Creators, %', { min: 0, max: 100, step: '1' })}
        {field('watch', 'Guess: video watched, %', { min: 1, max: 100, step: '1' })}
        {field('usd', 'Delivery of 1 GB, US$', { min: 0, max: 10, step: '0.0001' })}
        {field('cad', 'One US dollar in CA$', { min: 0.5, max: 3, step: '0.0001' })}
        {field('date', 'Exchange rate from', { type: 'date' })}
        <p className="col-span-2 text-body text-ink-900" data-testid="lab-conversion">
          US${s.usdPerGb} × {s.cadPerUsd} = CA${cadPerGb(s).toFixed(4)} for each GB.
        </p>
        <div className="col-span-2">
          <Button type="submit" disabled={!good || busy}>
            Keep these numbers
          </Button>
        </div>
      </form>
      {!good && (
        <p role="alert" className="mt-3 text-body text-ink-900">
          One of these numbers can&apos;t be used, so the tables show the last ones you kept.
        </p>
      )}
      <Note>US$0.09 for each GB is Supabase&apos;s price after the included data. The exchange rate starts at the Bank of Canada&apos;s for December 30, 2026; put in a newer one whenever you like. 100% of chances with an ad is the best case: real advertisers fill fewer.</Note>
    </Section>
  )
}
