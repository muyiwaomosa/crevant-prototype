import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card, PageHeader, useToast } from '../components/ui'
import { Field, Message, Spinner } from '../public/auth/AuthUi'
import { messageFor, type AdTestGroup, type AdTestReport, type AdTestSettings } from './api'
import { useAppApi } from './AppApiContext'
import { useFeedbackAccess } from './feedback'
import { EVERY_MAX, EVERY_MIN, testAdName } from './testAds'
import { useAdPreview } from './v8/testAdPreview'

/**
 * The founder's results and settings of the test ads (ad_test; docs/AD-TEST.md). Two parts, never mixed: "Measured" is what
 * members did; "Simulated" is worked out from prices and shares the founder assumes. Nothing is earned, charged or paid.
 */
export const PERIODS = [7, 30, 90] as const
/** What 1,000 valid content views should bring in, in Canadian dollars (founder, Dec 30, 2026). */
export const TARGET_PER_1000_VIEWS = 10
/** Below this many viewable ads, one or two clicks move the rate too much to go by. */
const ENOUGH = 1000

export const count = (n: number) => n.toLocaleString('en-CA')
const money = (n: number) => `CA$${n.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const rate = (part: number, of: number) => (of > 0 ? `${((100 * part) / of).toFixed(1)}%` : 'None yet')
const each = (n: number, of: number, digits = 1) => (of > 0 ? (n / of).toFixed(digits) : 'None yet')
export const day = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })
const time = (seconds: number) => `${Math.floor(seconds / 60)}m ${String(Math.round(seconds % 60)).padStart(2, '0')}s`

export type AdModel = { perThousand: number; /** The price that reaches the target; null while nothing happened to price. */ needed: number | null }
/**
 * What 1,000 valid content views would bring in (pure): paid per 1,000 viewable ads (CPM), or paid per click (CPC). Two
 * separate ways to be paid, never added up. Only views of members who are shown ads count. Null until there are some.
 */
export function adMoney(r: Pick<AdTestReport, 'viewed' | 'clicks' | 'contentViewsAds'>, cpm: number, cpc: number): { adsPer1000: number; clicksPer1000: number; cpm: AdModel; cpc: AdModel } | null {
  if (r.contentViewsAds <= 0) return null
  const adsPer1000 = (1000 * r.viewed) / r.contentViewsAds
  const clicksPer1000 = (1000 * r.clicks) / r.contentViewsAds
  return {
    adsPer1000,
    clicksPer1000,
    cpm: { perThousand: (adsPer1000 * cpm) / 1000, needed: adsPer1000 > 0 ? (TARGET_PER_1000_VIEWS * 1000) / adsPer1000 : null },
    cpc: { perThousand: clicksPer1000 * cpc, needed: clicksPer1000 > 0 ? TARGET_PER_1000_VIEWS / clicksPer1000 : null },
  }
}

/** Whether the database has the test ads (founder only there). */
function useAdTestThere() {
  const api = useAppApi()
  const [there, setThere] = useState(false)
  useEffect(() => {
    let live = true
    api.founderAdTest?.(30).then(
      (r) => live && setThere(r != null),
      () => {},
    )
    return () => {
      live = false
    }
  }, [api])
  return there
}

/** Control Center's way in: only once the database has the test ads. */
export function AdTestLink() {
  if (!useAdTestThere()) return null
  return (
    <Link to="/app/control/ad-test" className="rounded-full bg-brand-50 px-3 py-1.5 text-brand-800">
      Ad test
    </Link>
  )
}

/** Control Center: the founder's own preview of the test ads on Home (v8/testAdPreview.ts). Changes nothing for anyone else. */
export function AdPreviewPanel() {
  const there = useAdTestThere()
  const { state, founder, set } = useAdPreview()
  if (!there || !founder) return null
  const on = state === 'on'
  return (
    <Card className="p-5">
      <div data-testid="ad-preview-panel">
        <div className="flex items-center justify-between gap-3">
          <h2 id="ad-preview-name" className="font-display text-lg font-extrabold text-ink-900">
            Preview test ads
          </h2>
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-labelledby="ad-preview-name"
            aria-describedby="ad-preview-what"
            onClick={() => set(!on)}
            className={`flex h-[30px] w-[50px] flex-none rounded-full p-[3px] ${on ? 'justify-end bg-brand-600' : 'justify-start bg-ink-300'}`}
          >
            <span className="size-6 rounded-full bg-white shadow-[0_1px_2px_rgb(23_47_112/.25)]" />
          </button>
        </div>
        <p id="ad-preview-what" className="mt-2 text-body text-ink-700">
          Shows you the test ads on your own Home, on Discover and in videos of 3 minutes or more, on this device only, with any that still wait for a business&apos;s permission. No member sees them because of this, nothing you do with them is counted, and
          no other switch changes.
        </p>
        {on && (
          <Link to="/app" className="mt-3 inline-flex min-h-11 items-center font-semibold text-brand-800 underline">
            See them on Home
          </Link>
        )}
      </div>
    </Card>
  )
}

export function AdTestPage() {
  const { founder } = useFeedbackAccess()
  if (!founder) return <Message tone="info">Only the founder can see this.</Message>
  return <Results />
}

function Results() {
  const api = useAppApi()
  const [days, setDays] = useState<number>(30)
  const [r, setR] = useState<AdTestReport | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const [again, setAgain] = useState(0)
  const reload = useCallback(() => setAgain((n) => n + 1), [])
  useEffect(() => {
    let live = true
    setError(null)
    ;(api.founderAdTest?.(days) ?? Promise.resolve(null)).then(
      (x) => live && setR(x),
      (e) => live && setError(e),
    )
    return () => {
      live = false
    }
  }, [api, days, again])
  return (
    <div className="space-y-4" data-testid="ad-test-results">
      <PageHeader title="Ad test" subtitle="What people do when a test ad shows up." />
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
      {error !== null ? <Message tone="error">{messageFor(error)}</Message> : r === undefined ? <Spinner label="Loading the results…" /> : r === null ? <Message tone="info">The ad test isn&apos;t ready here yet.</Message> : <Report r={r} reload={reload} />}
    </div>
  )
}

/** The part a figure belongs to, said on every card: what happened, or what would. */
const Kind = ({ simulated = false }: { simulated?: boolean }) => (
  <span className={`inline-block px-2 py-0.5 text-xs font-bold ${simulated ? 'bg-spark-400 text-on-accent-2' : 'bg-accent-2 text-on-accent-2'}`}>{simulated ? 'Simulated' : 'Measured'}</span>
)
export function Section({ title, simulated, testId, children }: { title: string; simulated?: boolean; testId: string; children: ReactNode }) {
  return (
    <Card className="p-5">
      <div data-testid={testId}>
        <Kind simulated={simulated} />
        <h2 className="mt-1 font-display text-lg font-extrabold text-ink-900">{title}</h2>
        {children}
      </div>
    </Card>
  )
}
export function Lines({ rows }: { rows: Array<readonly [string, string, string?]> }) {
  return (
    <dl className="mt-2 divide-y divide-hairline text-body text-ink-900">
      {rows.map(([label, value, note]) => (
        <div key={label} className="flex justify-between gap-3 py-2">
          <dt>
            {label}
            {note && <span className="block text-meta text-ink-700">{note}</span>}
          </dt>
          <dd className="shrink-0 font-bold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
export const Note = ({ children }: { children: ReactNode }) => <p className="mt-3 text-meta text-ink-700">{children}</p>
export const TH = ({ children, first }: { children: ReactNode; first?: boolean }) => (
  <th scope="col" className={`py-2 font-semibold ${first ? '' : 'pl-2 text-right'}`}>
    {children}
  </th>
)
export const TD = ({ children }: { children: ReactNode }) => <td className="whitespace-nowrap py-2 pl-2 text-right">{children}</td>

function Report({ r, reload }: { r: AdTestReport; reload: () => void }) {
  return (
    <>
      {!r.on && <Message tone="info">Test ads are switched off. Nothing on this page turns them on: that is in Control Center, Operational switches, once the new privacy notice is live.</Message>}
      {r.viewed > 0 && r.viewed < ENOUGH && <Message tone="info">Early days: wait for about {count(ENOUGH)} ads in view before you go by these numbers.</Message>}

      <Section title="How the ads did" testId="ad-test-totals">
        <Lines
          rows={[
            ['Impressions', count(r.shown), 'Any part of an ad came on screen'],
            ['Viewable impressions', count(r.viewed), 'At least half of it on screen for a second'],
            ['Members reached', count(r.members), 'Had at least one ad in view'],
            ['Ads per member', each(r.viewed, r.members), 'Viewable impressions for each member reached'],
            ['Clicks', count(r.clicks)],
            ['Click rate (CTR)', rate(r.clicks, r.viewed), 'Clicks out of viewable impressions'],
          ]}
        />
        {r.byAd !== null && <Note>Which ad and which place did best is in Ad campaigns.</Note>}
        <Note>Your own visits, testers and Splitpost&apos;s accounts are never counted.</Note>
      </Section>

      <Section title="Each ad" testId="ad-test-each">
        {r.byAd === null || r.byAd.length === 0 ? (
          <p className="mt-2 text-body text-ink-700">Shown once at least 10 members have had an ad in view, so nobody can be picked out.</p>
        ) : (
          <table className="mt-2 w-full text-body text-ink-900">
            <caption className="sr-only">Viewable impressions, clicks, click rate and hide rate of each ad</caption>
            <thead>
              <tr className="text-left text-meta text-ink-700">
                <TH first>Ad</TH>
                <TH>In view</TH>
                <TH>Clicks</TH>
                <TH>CTR</TH>
                <TH>Hid</TH>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {r.byAd.map((a) => (
                <tr key={a.ad} className="border-t border-hairline">
                  <td className="py-2">{testAdName(a.ad)}</td>
                  <TD>{count(a.viewed)}</TD>
                  <TD>{count(a.clicks)}</TD>
                  <TD>{rate(a.clicks, a.viewed)}</TD>
                  <TD>{rate(a.hidden, a.viewed)}</TD>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="Do ads push people away?" testId="ad-test-away">
        <Lines
          rows={[
            ['Hid the ad', rate(r.hidden, r.viewed)],
            ['Left Splitpost at the ad', rate(r.abandoned, r.settled), 'Nothing more within 30 minutes of seeing the ad'],
            ['Scrolled on past it', rate(r.passed, r.viewed)],
          ]}
        />
        <Note>People also leave when there is no ad, so read this next to the ad free group below.</Note>
      </Section>

      <Section title="Content views next to ads" testId="ad-test-views">
        <Lines
          rows={[
            ['Valid content views', count(r.contentViews), 'The first time a member sees a post by someone else'],
            ['By members who are shown ads', count(r.contentViewsAds)],
            ['Viewable ads per 1,000 of those', r.contentViewsAds > 0 ? count(Math.round((1000 * r.viewed) / r.contentViewsAds)) : 'None yet'],
          ]}
        />
        <Note>Seeing the same post again isn&apos;t a new content view, but an ad beside it can be seen again. So this can run higher than one ad in every {r.settings.every} posts.</Note>
      </Section>

      <Compare r={r} />
      <Simulation r={r} reload={reload} />
      <Test r={r} reload={reload} />
    </>
  )
}

function Compare({ r }: { r: AdTestReport }) {
  const g = r.groups
  const row = (label: string, of: (x: AdTestGroup) => string) => g && ([label, of(g.ads), of(g.control)] as const)
  const rows = g
    ? [
        row('Members', (x) => count(x.members))!,
        row('Visits each', (x) => each(x.visits, x.members))!,
        row('Average visit', (x) => (x.visits > 0 ? time(x.seconds / x.visits) : 'None yet'))!,
        row('Content views each', (x) => each(x.views, x.members))!,
        row('Likes, comments, reposts and saves each', (x) => each(x.actions, x.members))!,
        row('Came back the next day', (x) => rate(x.day1Back, x.day1Due))!,
        row('Came back in week two', (x) => rate(x.day7Back, x.day7Due))!,
      ]
    : []
  return (
    <Section title="With ads and without" testId="ad-test-groups">
      {r.settings.control === 0 ? (
        <p className="mt-2 text-body text-ink-700">There is no ad free group right now, so everyone is shown ads. Set one up at the bottom of this page.</p>
      ) : g === null ? (
        <p className="mt-2 text-body text-ink-700">Shown once both groups have at least 10 members.</p>
      ) : (
        <table className="mt-2 w-full text-body text-ink-900">
          <caption className="sr-only">Members who are shown ads next to members who are not</caption>
          <thead>
            <tr className="text-left text-meta text-ink-700">
              <TH first>For each member</TH>
              <TH>With ads</TH>
              <TH>Ad free</TH>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map(([label, a, b]) => (
              <tr key={label} className="border-t border-hairline">
                <th scope="row" className="py-2 text-left font-normal">{label}</th>
                <TD>{a}</TD>
                <TD>{b}</TD>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Note>
        {r.settings.control > 0 && r.controlSince ? `Running since ${day(r.controlSince)}. ` : ''}Members are put in a group by chance. With small groups, a gap can be luck: a few hundred members in each
        makes it worth trusting.
      </Note>
    </Section>
  )
}

/** A typed number within bounds, or null. */
export const num = (v: string, min: number, max: number, whole = false) => {
  const n = v.trim() === '' ? NaN : Number(v)
  return Number.isFinite(n) && n >= min && n <= max && (!whole || Number.isInteger(n)) ? n : null
}

function useSave(r: AdTestReport, reload: () => void) {
  const api = useAppApi()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const save = async (change: Partial<AdTestSettings>) => {
    if (busy || !api.founderAdTestSave) return
    setBusy(true)
    try {
      await api.founderAdTestSave({ ...r.settings, ...change })
      toast({ tone: 'success', title: 'Saved' })
      reload()
    } catch (e) {
      toast({ tone: 'danger', title: "That couldn't be saved", body: messageFor(e) })
    }
    setBusy(false)
  }
  return { busy, save }
}

function Simulation({ r, reload }: { r: AdTestReport; reload: () => void }) {
  const s = r.settings
  const [cpm, setCpm] = useState(String(s.cpmCents / 100))
  const [cpc, setCpc] = useState(String(s.cpcCents / 100))
  const [creator, setCreator] = useState(String(s.creator))
  const [pool, setPool] = useState(String(s.fanPool))
  const { busy, save } = useSave(r, reload)
  const v = { cpm: num(cpm, 0, 1000), cpc: num(cpc, 0, 100), creator: num(creator, 0, 100, true), pool: num(pool, 0, 100, true) }
  const good = v.cpm !== null && v.cpc !== null && v.creator !== null && v.pool !== null && v.creator + v.pool <= 100
  const m = good ? adMoney(r, v.cpm!, v.cpc!) : null
  const splitpost = good ? 100 - v.creator! - v.pool! : 0
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (good) void save({ cpmCents: Math.round(v.cpm! * 100), cpcCents: Math.round(v.cpc! * 100), creator: v.creator!, fanPool: v.pool! })
  }
  const rows: Array<readonly [string, (x: AdModel, price: number) => string]> = [
    ['Price you assume', (_x, price) => money(price)],
    ['1,000 content views bring in', (x) => money(x.perThousand)],
    [`Price needed for ${money(TARGET_PER_1000_VIEWS)}`, (x) => (x.needed === null ? 'None yet' : money(x.needed))],
    [`Creators, ${v.creator}%`, (x) => money((x.perThousand * (v.creator ?? 0)) / 100)],
    ...(v.pool ? [[`Fan pool, ${v.pool}%`, (x: AdModel) => money((x.perThousand * (v.pool ?? 0)) / 100)] as const] : []),
    [`Splitpost, ${splitpost}%`, (x) => money((x.perThousand * splitpost) / 100)],
  ]
  return (
    <Section title="If these were real ads" simulated testId="ad-test-money">
      <p className="mt-1 text-body text-ink-700">Change any number and the table follows. No advertiser, no payment and no payout is involved, and this changes nothing in members&apos; points or rewards.</p>
      <form className="mt-3 grid grid-cols-2 gap-3" onSubmit={submit}>
        <Field id="adt-cpm" label="Per 1,000 ads (CPM)" type="number" inputMode="decimal" min={0} max={1000} step="0.01" value={cpm} onChange={(e) => setCpm(e.target.value)} />
        <Field id="adt-cpc" label="Per click (CPC)" type="number" inputMode="decimal" min={0} max={100} step="0.01" value={cpc} onChange={(e) => setCpc(e.target.value)} />
        <Field id="adt-creator" label="Creators, %" type="number" inputMode="numeric" min={0} max={100} step="1" value={creator} onChange={(e) => setCreator(e.target.value)} />
        <Field id="adt-pool" label="Fan pool, %" type="number" inputMode="numeric" min={0} max={100} step="1" value={pool} onChange={(e) => setPool(e.target.value)} />
        <div className="col-span-2">
          <Button type="submit" disabled={!good || busy}>
            Keep these numbers
          </Button>
        </div>
      </form>
      {!good ? (
        <p role="alert" className="mt-3 text-body text-ink-900">
          Prices can&apos;t be below zero, and the creators&apos; and fan pool shares can&apos;t add up to more than 100%.
        </p>
      ) : m === null ? (
        <p className="mt-3 text-body text-ink-700">The table fills in once members have seen content while the test is on.</p>
      ) : (
        <table className="mt-4 w-full text-body text-ink-900" data-testid="ad-test-table">
          <caption className="sr-only">Simulated revenue for 1,000 content views, paid per 1,000 ads or paid per click</caption>
          <thead>
            <tr className="text-left text-meta text-ink-700">
              <TH first>In Canadian dollars</TH>
              <TH>Paid per 1,000 ads</TH>
              <TH>Paid per click</TH>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map(([label, of]) => (
              <tr key={label} className="border-t border-hairline">
                <th scope="row" className="py-2 text-left font-normal">{label}</th>
                <TD>{of(m.cpm, v.cpm!)}</TD>
                <TD>{of(m.cpc, v.cpc!)}</TD>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Note>An advertiser pays one way or the other, so don&apos;t add the two together. People tap a made up ad out of curiosity, so real click numbers may differ.</Note>
    </Section>
  )
}

function Test({ r, reload }: { r: AdTestReport; reload: () => void }) {
  const [every, setEvery] = useState(String(r.settings.every))
  const [control, setControl] = useState(String(r.settings.control))
  const { busy, save } = useSave(r, reload)
  const e1 = num(every, EVERY_MIN, EVERY_MAX, true)
  const c1 = num(control, 0, 50, true)
  return (
    <Card className="p-5">
      <form
        data-testid="ad-test-settings"
        onSubmit={(e) => {
          e.preventDefault()
          if (e1 !== null && c1 !== null) void save({ every: e1, control: c1 })
        }}
      >
        <h2 className="font-display text-lg font-extrabold text-ink-900">How the test runs</h2>
        <div className="mt-3 space-y-3">
          <Field id="adt-every" label="One ad after this many posts" hint={`From ${EVERY_MIN} to ${EVERY_MAX}.`} type="number" inputMode="numeric" min={EVERY_MIN} max={EVERY_MAX} step="1" value={every} onChange={(e) => setEvery(e.target.value)} />
          <Field id="adt-control" label="Members kept ad free, %" hint="From 0 to 50. 0 means no ad free group." type="number" inputMode="numeric" min={0} max={50} step="1" value={control} onChange={(e) => setControl(e.target.value)} />
        </div>
        {c1 !== null && c1 !== r.settings.control && (
          <p role="status" className="mt-3 text-body text-ink-900">
            {c1 === 0 ? 'This ends the comparison: everyone is shown ads.' : 'This starts a new comparison: members are put into groups again, by chance.'}
          </p>
        )}
        <div className="mt-3">
          <Button type="submit" disabled={busy || e1 === null || c1 === null}>
            Save
          </Button>
        </div>
        <Note>
          {r.everySince ? `One ad after every ${r.settings.every} posts since ${day(r.everySince)}. ` : ''}Results before and after a change are added together, so give a new setting its own period.
        </Note>
      </form>
    </Card>
  )
}
