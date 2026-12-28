import clsx from 'clsx'
import { Card } from '../components/ui'
import { BOOST_STATUS_LABELS, type BoostStatus, type EarningStatus, type LoyaltySummary } from './api/loyalty'
import { slotNotEarningLine } from './loyaltyCopy'

/**
 * SP-MVP-EXT-001 round 3 (stream L): behind the clique_loyalty switch, the six
 * Connection levels give way to three Boost statuses, one per Clique creator:
 * Connected, Boost and Boost Plus. Read from app_loyalty_summary only; with the
 * switch off (or before 20270110000000, as on member Production today) the
 * summary is null and every surface keeps the level display exactly as it
 * was. Historical level records are never changed: only what is shown.
 *
 * No value is shown here: how much a Points boost adds comes from the
 * configuration in force, which the founder has not approved.
 */
export type BoostView = {
  /** Each Clique creator's Boost status, by creator id. */
  byCreator: ReadonlyMap<string, BoostStatus>
  creators: Array<{ creator: string; name: string; status: BoostStatus; earning: boolean; nextSlotAt: string | null; enjoyed: number | null; needed: number | null }>
  earningStatus: EarningStatus
  earningStatusExplanation: string
  earningStatusReviewBy: string | null
}

export function toBoostView(s: LoyaltySummary | null | undefined): BoostView | null {
  if (!s) return null
  const creators = s.creators.map((c) => ({
    creator: c.creator,
    name: c.displayName ?? c.username ?? 'A Clique creator',
    status: c.progress?.status ?? ('building' as BoostStatus),
    earning: c.earning,
    nextSlotAt: c.nextSlotAt,
    enjoyed: c.progress?.thisPeriod?.enjoyed ?? null,
    needed: c.progress?.thisPeriod?.needed ?? null,
  }))
  return {
    byCreator: new Map(creators.map((c) => [c.creator, c.status])),
    creators,
    earningStatus: s.earningStatus,
    earningStatusExplanation: s.earningStatusExplanation,
    earningStatusReviewBy: s.earningStatusReviewBy,
  }
}

/** What each status means, in the founder's terms, without numbers (the values are not approved). */
export const BOOST_STATUS_HINTS: Readonly<Record<BoostStatus, string>> = {
  building: 'Enjoy their new posts this week to start a weekly Points boost.',
  introductory: 'You get a weekly Points boost while you keep up with their new posts.',
  boosted: 'Your biggest weekly Points boost, for keeping up week after week.',
}

export function BoostStatusPill({ status, testId = 'boost-status' }: { status: BoostStatus; testId?: string }) {
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-caption font-bold',
        status === 'boosted' ? 'bg-sp-accent text-on-accent-2' : status === 'introductory' ? 'bg-brand-50 text-brand-800' : 'bg-ink-100 text-ink-700',
      )}
      data-testid={testId}
      data-status={status}
    >
      {BOOST_STATUS_LABELS[status]}
    </span>
  )
}

/** My Split: the member's Boost status with each Clique creator (replaces the six levels while clique_loyalty is on). */
export function BoostStatusSection({ view }: { view: BoostView }) {
  return (
    <section id="journey" aria-labelledby="boost-status-title" className="scroll-mt-20" data-testid="split-boost-status">
      <h2 id="boost-status-title" className="mb-2 mt-2 font-display text-lg font-bold text-ink-900">
        Boost status
      </h2>
      <p className="mb-2 text-sm text-ink-500">
        Your Boost status is with each creator in your Clique: Connected, Boost or Boost Plus. It grows as you keep up with their new posts.
      </p>
      {view.earningStatus !== 'earning' && (
        <p className="mb-2 rounded-2xl bg-paper px-3 py-2 text-sm text-ink-700" data-testid="boost-earning-status" data-status={view.earningStatus}>
          {view.earningStatusExplanation}
          {view.earningStatusReviewBy && (
            <span className="block text-caption text-ink-500" data-testid="boost-earning-review-by">
              We will review this by {new Date(view.earningStatusReviewBy).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}.
            </span>
          )}
        </p>
      )}
      {view.creators.length === 0 ? (
        <Card className="p-5">
          <p className="m-0 text-sm text-ink-700" data-testid="boost-status-empty">
            Add creators to your Clique to earn Connection Points and build a Boost status with each of them.
          </p>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-ink-100">
            {view.creators.map((c) => (
              <li key={c.creator} className="flex items-start gap-3 px-5 py-3 text-body" data-testid="boost-status-creator" data-creator={c.creator}>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-ink-900">{c.name}</span>
                  <span className="block text-meta text-ink-600">
                    {c.earning ? BOOST_STATUS_HINTS[c.status] : c.nextSlotAt ? slotNotEarningLine(c.nextSlotAt) /* L6: the date itself, R11 */ : 'Beyond your earning Clique slots.'}
                  </span>
                </span>
                <BoostStatusPill status={c.status} />
              </li>
            ))}
          </ul>
        </Card>
      )}
      <p className="mt-2 text-caption text-sp-muted">Boost status is recognition only. Connection Points are not money and have no cash value.</p>
    </section>
  )
}
