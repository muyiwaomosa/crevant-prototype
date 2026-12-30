import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, PageHeader } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import { messageFor, type AdTestReport } from './api'
import { useAppApi } from './AppApiContext'
import { useFeedbackAccess } from './feedback'
import { testAdName } from './testAds'

/**
 * The founder's results of the test ads (ad_test; docs/AD-TEST.md). What people did is real; the money is worked out from
 * prices the founder can compare, and nothing is earned, charged or paid.
 */
const PERIODS = [7, 30, 90] as const
/** What Splitpost would like 1,000 views to bring in, and the creators' share of it (founder, Dec 30, 2026). */
export const TARGET_PER_1000_VIEWS = 10
export const CREATOR_SHARE = 0.5
const PRICES = [3, 6, 10] as const
/** Below this many ads seen, one or two clicks move the rate too much to go by. */
const ENOUGH = 1000

const count = (n: number) => n.toLocaleString('en-CA')
const money = (n: number) => `$${n.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const rate = (part: number, of: number) => (of > 0 ? `${((100 * part) / of).toFixed(1)}%` : 'None yet')

/** What 1,000 post views would bring in at each price per 1,000 ads, and the price that reaches the target. Null until there is both. */
export function adMoney(r: Pick<AdTestReport, 'seen' | 'postViews'>): { adsPerView: number; needed: number; rows: Array<{ price: number; perThousand: number; creators: number }> } | null {
  if (r.seen <= 0 || r.postViews <= 0) return null
  const adsPerView = r.seen / r.postViews
  const needed = TARGET_PER_1000_VIEWS / adsPerView
  const row = (price: number) => ({ price, perThousand: price * adsPerView, creators: price * adsPerView * CREATOR_SHARE })
  return { adsPerView, needed, rows: PRICES.map(row) }
}

/** Control Center's way in: only once the database has the test ads. */
export function AdTestLink() {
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
  if (!there) return null
  return (
    <Link to="/app/control/ad-test" className="rounded-full bg-brand-50 px-3 py-1.5 text-brand-800">
      Ad test
    </Link>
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
  }, [api, days])
  return (
    <div className="space-y-4" data-testid="ad-test-results">
      <PageHeader title="Ad test" subtitle="What people do when an ad shows up on Home." />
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
      {error !== null ? <Message tone="error">{messageFor(error)}</Message> : r === undefined ? <Spinner label="Loading the results…" /> : r === null ? <Message tone="info">The ad test isn&apos;t ready here yet.</Message> : <Report r={r} />}
    </div>
  )
}

function Report({ r }: { r: AdTestReport }) {
  const m = adMoney(r)
  return (
    <>
      {!r.on && (
        <Message tone="info">Test ads are switched off. Turn them on in Control Center, Operational switches, once the new privacy notice is live.</Message>
      )}
      {r.seen > 0 && r.seen < ENOUGH && (
        <Message tone="info">Early days: wait for about {count(ENOUGH)} ads seen before you go by these numbers.</Message>
      )}
      <dl className="grid grid-cols-3 gap-2" data-testid="ad-test-totals">
        {(
          [
            ['Ads seen', count(r.seen)],
            ['Clicks', count(r.clicks)],
            ['Rate', rate(r.clicks, r.seen)],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="bg-brand-50 p-3">
            <dt className="text-meta text-ink-700">{label}</dt>
            <dd className="mt-1 font-display text-xl font-extrabold tabular-nums text-ink-900">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-meta text-ink-700">
        From {count(r.members)} {r.members === 1 ? 'member' : 'members'}. Your own visits, testers and Splitpost&apos;s accounts aren&apos;t counted.
      </p>

      <Card className="p-5">
        <h2 className="font-display text-lg font-extrabold text-ink-900">If these were real ads</h2>
        {m === null ? (
          <p className="mt-2 text-body text-ink-700">This fills in once people have seen some test ads.</p>
        ) : (
          <>
            <p className="mt-1 text-body text-ink-700">
              People saw {count(r.seen)} ads across {count(r.postViews)} post views: about {count(Math.round(m.adsPerView * 1000))} ads for every 1,000 views.
            </p>
            <table className="mt-3 w-full text-body text-ink-900" data-testid="ad-test-money">
              <caption className="sr-only">What 1,000 views would bring in at different ad prices</caption>
              <thead>
                <tr className="text-left text-meta text-ink-700">
                  <th scope="col" className="py-2 pr-2 font-semibold">Advertisers pay, per 1,000 ads</th>
                  <th scope="col" className="py-2 pr-2 text-right font-semibold">1,000 views bring in</th>
                  <th scope="col" className="py-2 text-right font-semibold">Creators&apos; half</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {m.rows.map((x) => (
                  <tr key={x.price} className="border-t border-hairline">
                    <td className="py-2">{money(x.price)}</td>
                    <td className="py-2 text-right">{money(x.perThousand)}</td>
                    <td className="py-2 text-right">{money(x.creators)}</td>
                  </tr>
                ))}
                <tr className="border-t border-hairline bg-brand-50 font-bold" data-testid="ad-test-target">
                  <td className="py-2">{money(m.needed)}</td>
                  <td className="py-2 text-right">{money(TARGET_PER_1000_VIEWS)}</td>
                  <td className="py-2 text-right">{money(TARGET_PER_1000_VIEWS * CREATOR_SHARE)}</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-3 text-meta text-ink-700">
              The last row is the price it would take to reach your target of {money(TARGET_PER_1000_VIEWS)} per 1,000 views. The prices are examples, not offers, and no
              money is involved. A post view counts once for each person and post.
            </p>
          </>
        )}
      </Card>

      <Card className="p-5">
        <h2 className="font-display text-lg font-extrabold text-ink-900">Do ads push people away?</h2>
        <dl className="mt-2 divide-y divide-hairline text-body text-ink-900" data-testid="ad-test-away">
          {(
            [
              ['Kept scrolling after an ad', rate(r.passed, r.seen)],
              ['Hid an ad', rate(r.hidden, r.seen)],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3 py-2">
              <dt>{label}</dt>
              <dd className="font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card className="p-5">
        <h2 className="font-display text-lg font-extrabold text-ink-900">Each test ad</h2>
        {r.byAd === null || r.byAd.length === 0 ? (
          <p className="mt-2 text-body text-ink-700">Shown once at least 10 members have seen test ads, so nobody can be picked out.</p>
        ) : (
          <table className="mt-2 w-full text-body text-ink-900" data-testid="ad-test-each">
            <caption className="sr-only">Seen, clicks and click rate for each test ad</caption>
            <thead>
              <tr className="text-left text-meta text-ink-700">
                <th scope="col" className="py-2 font-semibold">Ad</th>
                <th scope="col" className="py-2 text-right font-semibold">Seen</th>
                <th scope="col" className="py-2 text-right font-semibold">Clicks</th>
                <th scope="col" className="py-2 text-right font-semibold">Rate</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {r.byAd.map((a) => (
                <tr key={a.ad} className="border-t border-hairline">
                  <td className="py-2">{testAdName(a.ad)}</td>
                  <td className="py-2 text-right">{count(a.seen)}</td>
                  <td className="py-2 text-right">{count(a.clicks)}</td>
                  <td className="py-2 text-right">{rate(a.clicks, a.seen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  )
}
