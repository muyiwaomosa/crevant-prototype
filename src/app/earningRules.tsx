import { useConnection } from './connection'
import { useEffect, useState } from 'react'
import type { EarningRules } from './api'
import { useAppApi } from './AppApiContext'

/**
 * SP-PRODUCT-003 v3.1 Package A: "How to Earn" on My Split (my_split_tabs on). The rules IN FORCE, as the published
 * Rewards Rules (1.4-interim, docs/policies/interim-1.0/REWARDS-RULES.md) state them, with every number read from the
 * engine's own rows through app_earning_rules (20270126900000), so the explanation can never drift from what is
 * applied. No value per point, conversion rate or pilot figure: Connection Points have no cash value.
 */
export function useEarningRules(enabled = true): EarningRules | null | undefined {
  const api = useAppApi()
  const [rules, setRules] = useState<EarningRules | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    if (!enabled) return
    if (!api.earningRules) {
      setRules(null)
      return
    }
    api.earningRules().then(
      (r) => live && setRules(r),
      () => live && setRules(null),
    )
    return () => {
      live = false
    }
  }, [api, enabled])
  return rules
}

const seconds = (ms: number) => {
  const s = ms / 1000
  return `${Number.isInteger(s) ? s : s.toFixed(1)} second${s === 1 ? '' : 's'}`
}
const pct = (share: number) => `${Math.round(share * 100)}%`
const days = (hours: number) => {
  const d = hours / 24
  return Number.isInteger(d) ? `${d} day${d === 1 ? '' : 's'}` : `${hours} hours`
}
const n = (v: number) => v.toLocaleString('en-CA')

export interface EarnRule {
  key: string
  title: string
  value: string | null
  body: string[]
}

/** The rules in force as plain sentences, numbers from the server only. Exported for tests. */
export function earnRules(r: EarningRules): EarnRule[] {
  const out: EarnRule[] = []
  const l = r.loyalty
  const g = r.reading
  if (l) {
    const window = l.newContentWindowHours ? days(l.newContentWindowHours) : null
    out.push({
      key: 'clique_posts',
      title: 'New posts from your Clique',
      value: `${n(l.basePoints)}`,
      body: [
        `You earn ${n(l.basePoints)} points for each new post from a creator in your Clique that you give a qualified view.`,
        `New means published${window ? ` in the ${window} before your view` : ''}${l.requirePostAfterCliqueJoin ? ', after that creator joined your Clique' : ''}. Each post earns once, ever.`,
      ],
    })
    const bonus = l.periodicBonusIntro !== null || l.periodicBonusBoosted !== null
    if (bonus) {
      out.push({
        key: 'boost',
        title: 'Boost: coming back each week',
        value: l.periodicBonusBoosted !== null ? `+${n(l.periodicBonusBoosted)}` : null,
        body: [
          `Each week you give qualified views to at least ${pct(l.consistencyShare)} of a creator's new posts builds your Boost with them (when they post fewer than ${n(l.consistencyMinLatestPosts)} times, their latest ${n(l.consistencyMinLatestPosts)} posts count).`,
          `At Boost you earn +${n(l.periodicBonusIntro ?? 0)} points and at Boost Plus +${n(l.periodicBonusBoosted ?? 0)}, once a week per creator${l.memberBonusBudget !== null ? `, up to ${n(l.memberBonusBudget)} bonus points a week in all` : ''}.`,
        ],
      })
    }
    if (l.maxEarningCreators !== null) {
      out.push({
        key: 'slots',
        title: 'Earning slots',
        value: null,
        body: [
          `Up to ${n(l.maxEarningCreators)} creators in your Clique earn at a time.${
            l.replacementCooldownHours ? ` When you remove one, that slot cools down for ${days(l.replacementCooldownHours)} before another creator can use it.` : ''
          }`,
        ],
      })
    }
  }
  if (g) {
    out.push({
      key: 'qualified_view',
      title: 'What counts as a qualified view',
      value: null,
      body: [
        `At least ${pct(g.visibleShare)} of the post on your screen while you're using Splitpost, for at least:`,
        `Text: your reading time at ${n(g.textWordsPerSecond)} words a second, at least ${seconds(g.textFloorMs)} and at most ${seconds(g.textCapMs)}.`,
        `Photo: ${seconds(g.photoMs)}${g.photoCaptionTime ? ", or the caption's reading time if that is longer" : ''}.`,
        `Video: ${pct(g.videoRequiredShare)} of the video actually playing, at least ${seconds(g.videoMinMs)} and at most ${seconds(g.videoCapMs)}${
          g.videoMaxRate !== null ? `. Playing at up to ${n(g.videoMaxRate)}x speed counts` : ''
        }.`,
      ],
    })
  }
  out.push({
    key: 'referrals',
    title: 'Referrals',
    value: `${n(r.referralPoints)}`,
    body: [
      `A qualified referral earns ${n(r.referralPoints)} points once Splitpost approves it: someone who joins through your link, confirms they're 18 or older, verifies their email and first follows a creator other than you.`,
      'You are credited only for people you refer yourself.',
    ],
  })
  if (l?.reviewHoldDays) {
    out.push({
      key: 'reviews',
      title: 'Reviews',
      value: null,
      body: [`Points held for a review show as pending for up to ${days(l.reviewHoldDays * 24)}. A person at Splitpost decides, with a reason.`],
    })
  }
  out.push({
    key: 'creators',
    title: 'For creators',
    value: null,
    body: [
      `Simulated content advertising revenue is divided ${n(r.contentAdSplit.creatorPct)}% to the creator, ${n(r.contentAdSplit.poolPct)}% to the fan pool and ${n(r.contentAdSplit.splitpostPct)}% to Splitpost. Advertising is off during early access, so these amounts are simulated and nothing is paid.`,
    ],
  })
  return out
}

export const DOES_NOT_EARN = 'Liking, saving, commenting, reposting or sharing a post; following; joining a Clique; publishing; and viewing or clicking an ad don’t earn points.'
/** While active points count (active_points): comments and adding to a Clique do earn. */
export const DOES_NOT_EARN_ACTIVE = 'Liking, saving, reposting or sharing a post; following; publishing; and viewing or clicking an ad don’t earn points.'

export function HowToEarn({ rules }: { rules: EarningRules | null | undefined }) {
  const active = useConnection()?.active?.earning === true
  if (rules === undefined) return <p className="text-meta text-ink-500">Loading the rules in force…</p>
  if (rules === null)
    return (
      <p className="rounded-[18px] border border-dashed border-ink-200 p-4 text-sm text-ink-600" data-testid="split-earn-unavailable">
        The earning rules can't be shown right now. The Rewards Rules explain how points are earned.
      </p>
    )
  const items = earnRules(rules)
  return (
    <section aria-labelledby="split-earn-title" className="grid gap-3" data-testid="split-earn">
      <h2 id="split-earn-title" className="font-display text-subhead font-extrabold tracking-[-0.01em] text-ink-900">
        How to earn Connection Points
      </h2>
      {rules.rewardsPaused && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-meta text-amber-900" data-testid="split-earn-paused">
          Earning is paused right now. Points you already have are never touched by a pause.
        </p>
      )}
      <ol className="m-0 grid list-none divide-y divide-hairline rounded-[16px] border border-hairline bg-card p-0">
        {items.map((it) => (
          <li key={it.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 px-3.5 py-3" data-testid="split-earn-rule" data-rule={it.key}>
            <div className="grid min-w-0 gap-1">
              <b className="text-body font-semibold text-ink-900">{it.title}</b>
              {it.body.map((b, i) => (
                <p key={i} className="m-0 text-meta text-ink-700">
                  {b}
                </p>
              ))}
            </div>
            {it.value && (
              <span className="grid justify-items-center text-center" data-testid="split-earn-value">
                <b className="font-display text-title font-extrabold leading-none tabular-nums text-spark-700">{it.value}</b>
                <span className="text-caption font-semibold uppercase tracking-[0.08em] text-sp-muted">points</span>
              </span>
            )}
          </li>
        ))}
      </ol>
      <p className="m-0 text-meta text-ink-700" data-testid="split-earn-not">
        {active ? DOES_NOT_EARN_ACTIVE : DOES_NOT_EARN}
      </p>
      <p className="m-0 text-caption text-ink-500" data-testid="split-earn-versions">
        Rules in force{rules.loyalty ? `: ${rules.loyalty.version}` : ''}
        {rules.reading ? `, ${rules.reading.version}` : ''}. Connection Points have no cash value.
      </p>
    </section>
  )
}
