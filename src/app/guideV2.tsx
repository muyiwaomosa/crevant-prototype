import clsx from 'clsx'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Check, ChevronRight, Compass, Info, Minus, PlayCircle, X } from 'lucide-react'
import type { Me, PilotSplit } from './api'
import type { LoyaltyAward } from './api/loyalty'
import { useAppApi, useMaybeMyProfile } from './AppApiContext'
import { useConnection } from './connection'
import { useEarningRules } from './earningRules'
import { firstUseSeen, markFirstUseSeen, onFirstUseChange } from './education'
import {
  CP_MILESTONES,
  FIRST_USE,
  GUIDE_COPY,
  boostMilestoneText,
  earnValues,
  ACTIVE_REACTION_LINES,
  withActiveRules,
  earningGuide,
  earningSuggestions,
  milestoneText,
  reactionAttribution,
  revisedValues,
  whyNoPointsReasons,
  whyNotDetail,
  type EarnValues,
  type Suggestion,
} from './guideCopy'
import { NavBack } from './navigation'
import { useFeaturesState } from './onboarding'
import { usePilotSplitOn } from './pilotSplit'
import { SplitpostReactionIcon, useMarkReactionTipSeen } from './reactionIcon'
import { REWARDS_RULES_HREF } from './loyaltyCopy'
import { useSay } from './recognition'
import { useTour } from './tour'
import { useRevisedEngine } from './revisedEngine'

/**
 * SP-PRODUCT-005E (guide_v2; created off, absent means off): the interactive guide and earning awareness.
 *
 *   * one tour (tour.tsx: four stops under guide_v2, offered once on Home);
 *   * the Splitpost guide (/app/guide), always reachable from My Split, Help and Settings, never a sixth tab;
 *   * contextual first-use explanations, each once, in the one seen-state store (education.tsx firstUseSeen), never
 *     while the tour is open and never one the completed tour already said;
 *   * personalized earning suggestions from what the app already loads (the member, the Clique's Boost statuses, the
 *     pilot progression), only while the engine answers;
 *   * one wording for awards ("+N Connection Points") on the toast and the card, the reason a view earned nothing;
 *   * milestone celebrations, once each, through the same polite toast as awards (no pop-up);
 *   * what earns and what earns nothing, for the engine in force (live_points; SP-PRODUCT-005I revised: the revised
 *     engine where app_my_connections says it is in force, else the earlier wording).
 * Off, or while the switches load: none of it renders and every screen is as before.
 */

export function useGuideV2On(): boolean {
  return useFeaturesState()?.guideV2 === true
}

export function useLivePointsOn(): boolean {
  return useFeaturesState()?.livePoints === true
}

/** The figures of the rules in force, the engine's where it sends them (as My Split's How to Earn reads them). */
export function useEarnValues(enabled = true): EarnValues {
  const rules = useEarningRules(enabled)
  const ctx = useConnection()
  const referral = ctx?.schedule?.find((x) => x.action === 'qualified_referral')?.general ?? null
  return earnValues({ rules, basePoints: ctx?.loyalty?.basePoints ?? null, referral })
}

// ---------------------------------------------------------------------------
// The shared seen-state store, as a hook.

export function useFirstUse(item: string): [seen: boolean, markSeen: () => void] {
  const id = useMaybeMyProfile()?.profile.id
  const [seen, setSeen] = useState(() => (id ? firstUseSeen(id, item) : true))
  useEffect(() => {
    if (!id) return
    const update = () => setSeen(firstUseSeen(id, item))
    update()
    return onFirstUseChange(update)
  }, [id, item])
  return [seen, () => id && markFirstUseSeen(id, item)]
}

// One first-use tip at a time across the app: the first to ask holds the place until it is dismissed.
let tipHolder: string | null = null

/**
 * A first-use explanation: one short line, inline and non-modal (focus is not moved), shown once per account and
 * recorded as it appears, so a reload, another tab or another card never shows it again. Never while the tour is
 * open, and never when the completed tour already explained it (`coveredByTour`).
 */
export function FirstUseTip({ item, coveredByTour = false, icon, children }: { item: string; coveredByTour?: boolean; icon?: ReactNode; children: ReactNode }) {
  const on = useGuideV2On()
  const tour = useTour()
  const key = `guide.tip.${item}`
  const [seen, markSeen] = useFirstUse(key)
  const [shown, setShown] = useState(false)
  const tourOpen = tour?.step != null
  const covered = coveredByTour && tour?.completed === true
  const waiting = !on || tourOpen || (tour !== null && tour.completed === undefined)
  useEffect(() => {
    if (waiting || shown || seen) return
    if (covered) return markSeen()
    if (tipHolder !== null && tipHolder !== key) return
    tipHolder = key
    markSeen()
    setShown(true)
  }, [waiting, shown, seen, covered, key, markSeen])
  useEffect(
    () => () => {
      if (tipHolder === key) tipHolder = null
    },
    [key],
  )
  if (!on || !shown || tourOpen) return null
  return (
    <div className="mb-3 flex items-start gap-2.5 rounded-2xl border border-hairline bg-sp-secondary-tint px-3 py-2.5" role="note" data-testid={`first-use-${item}`}>
      <span className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true">
        {icon ?? <Info className="size-[18px]" />}
      </span>
      <p className="min-w-0 flex-1 text-meta leading-snug text-ink-900">{children}</p>
      <button
        type="button"
        onClick={() => {
          setShown(false)
          if (tipHolder === key) tipHolder = null
        }}
        className="-my-1.5 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-sp-muted hover:bg-ink-100/70 focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-accent-edge"
        data-testid={`first-use-${item}-dismiss`}
      >
        <X className="size-4" aria-hidden="true" />
        <span className="sr-only">{GUIDE_COPY.gotIt}</span>
      </button>
    </div>
  )
}

/** Test hook. */
export function resetFirstUseTipForTests() {
  tipHolder = null
}

/** Your Clique, the first visit: what a Clique earns, for the engine in force (the tour's Home stop names the Clique only). */
export function CliqueFirstUseTip() {
  const pending = useFeaturesState()?.livePointsPending === true
  const on = useGuideV2On()
  const live = useLivePointsOn()
  const values = useEarnValues(on)
  const ctx = useConnection()
  const revised = useRevisedEngine(on && live)
  // Only while the engine answers for this member: no promise of points otherwise.
  if (!on || !ctx?.loyalty) return null
  // While live_points is on, wait for the revised engine's answer so the tip (shown once) says the rules in force.
  if (pending || (live && revised === undefined)) return null
  return (
    <FirstUseTip item="clique">
      {live ? (revised?.inForce ? FIRST_USE.clique.revised(revisedValues(revised.connections)) : FIRST_USE.clique.live()) : FIRST_USE.clique.off(values)}
    </FirstUseTip>
  )
}

/** My Split, the first visit (the completed tour's last stop already said it). */
export function SplitFirstUseTip() {
  return (
    <FirstUseTip item="split" coveredByTour>
      {FIRST_USE.split}
    </FirstUseTip>
  )
}

// ---------------------------------------------------------------------------
// Personalized suggestions.

export function useEarningSuggestions(enabled: boolean): Suggestion[] | undefined {
  const api = useAppApi()
  const ctx = useConnection()
  const live = useLivePointsOn()
  const values = useEarnValues(enabled)
  const pilotOn = usePilotSplitOn()
  const revised = useRevisedEngine(enabled && live)
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  const [pilot, setPilot] = useState<PilotSplit | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    if (!enabled) return
    Promise.resolve()
      .then(() => api.me())
      .then(
        (m) => alive && setMe(m),
        () => alive && setMe(null),
      )
    return () => {
      alive = false
    }
  }, [api, enabled])
  useEffect(() => {
    let alive = true
    if (!enabled || !live || !pilotOn || !api.myPilotSplit) {
      setPilot(null)
      return
    }
    api.myPilotSplit().then(
      (p) => alive && setPilot(p),
      () => alive && setPilot(null),
    )
    return () => {
      alive = false
    }
  }, [api, enabled, live, pilotOn])
  if (!enabled || me === undefined || pilot === undefined || revised === undefined) return undefined
  return earningSuggestions({
    live,
    values,
    engine: !!ctx?.loyalty,
    earningStatus: ctx?.loyalty?.earningStatus ?? null,
    cliqueCount: me?.cliqueCount ?? null,
    postCount: me?.postCount ?? null,
    creators: ctx?.boost?.creators ?? [],
    relationships: pilot ? pilot.relationships.map((r) => ({ name: r.creator.displayName, weeksToNext: r.weeksToNext, nextPointsPerRead: r.nextPointsPerRead })) : null,
    revised:
      revised?.inForce && revised.connections
        ? {
            values: revisedValues(revised.connections),
            connections: revised.connections.relationships.map((r) => ({ name: r.name, monthsToNext: r.next?.monthsToNext ?? null, nextMultiplier: r.next?.multiplier ?? null })),
          }
        : null,
  })
}

/** My Split: the one entry to the guide, with the member's next step when there is one. Nothing while guide_v2 is off. */
export function GuideEntry() {
  const on = useGuideV2On()
  const suggestions = useEarningSuggestions(on)
  if (!on) return null
  const next = suggestions?.[0]
  return (
    <Link
      to="/app/guide"
      className="mb-2 flex min-h-12 items-center gap-3 rounded-[18px] border border-hairline bg-card px-3 py-2 transition-colors duration-150 ease-out hover:bg-ink-50 focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-accent-edge"
      data-testid="guide-entry"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-sp-secondary-tint text-brand-600" aria-hidden="true">
        <Compass className="size-[18px]" />
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="text-body font-semibold text-ink-900">{GUIDE_COPY.entry}</span>
        <span className="truncate text-meta text-sp-muted" data-testid="guide-entry-hint">
          {next ? `Next: ${next.title}` : GUIDE_COPY.entryHint}
        </span>
      </span>
      <ChevronRight className="size-[18px] shrink-0 text-ink-400" aria-hidden="true" />
    </Link>
  )
}

/** Help, Settings and Your account: one row to the guide (it holds the tour replay and the welcome cards). */
export function GuideRow({ className, testId = 'guide-row' }: { className?: string; testId?: string }) {
  return (
    <Link to="/app/guide" className={clsx('flex min-h-14 items-center gap-3 px-5 py-3 hover:bg-ink-50', className)} data-testid={testId}>
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700" aria-hidden="true">
        <Compass className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body font-semibold text-ink-900">{GUIDE_COPY.title}</span>
        <span className="block text-meta text-ink-600">{GUIDE_COPY.entryHint}</span>
      </span>
      <ChevronRight className="size-4 text-ink-400" aria-hidden="true" />
    </Link>
  )
}

// ---------------------------------------------------------------------------
// The guide page.

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} id={id} className="scroll-mt-20 grid gap-2" data-testid={`guide-${id}`}>
      <h2 id={`${id}-title`} className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
        {title}
      </h2>
      {children}
    </section>
  )
}

const LIST = 'm-0 grid list-none divide-y divide-hairline rounded-[18px] border border-hairline bg-card p-0'

export function GuidePage({ fallback }: { fallback: ReactNode }) {
  const f = useFeaturesState()
  const on = f?.guideV2 === true
  const live = f?.livePoints === true
  const tour = useTour()
  const ctx = useConnection()
  const values = useEarnValues(on)
  const suggestions = useEarningSuggestions(on)
  const revisedState = useRevisedEngine(on && live)
  if (f === undefined) return null
  if (!on) return <>{fallback}</>
  // With live_points on, the guide waits for the revised engine's answer (never the superseded wording first).
  if (f?.livePointsPending === true || (live && revisedState === undefined)) return null
  const revised = live && revisedState?.inForce ? revisedValues(revisedState.connections) : null
  const active = ctx?.active?.earning ? ctx.active : null
  const guide = withActiveRules(earningGuide(live, values, revised), active)
  const attribution = reactionAttribution(live, revised !== null)
  const reactions = active && !live ? { ...attribution, lines: ACTIVE_REACTION_LINES } : attribution
  const total = ctx?.loyalty ? (ctx.loyalty.lifetime ?? ctx.loyalty.balance) : null
  return (
    <div className="grid gap-5" data-testid="guide-page" data-engine={revised ? 'revised' : live ? 'live_points' : 'current'}>
      <div>
        <NavBack parent="/app/split">
          <Link to="/app/split" className="mb-3 inline-flex items-center gap-1 text-body font-semibold text-brand-700">
            <ChevronRight className="size-4 rotate-180" aria-hidden="true" /> My Split
          </Link>
        </NavBack>
        <h1 className="font-display text-title-lg font-extrabold leading-[1.05] tracking-[-0.01em] text-ink-900">{GUIDE_COPY.title}</h1>
        <p className="mt-1 text-sm text-ink-500">{GUIDE_COPY.subtitle}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {tour && (
            <button
              type="button"
              onClick={tour.start}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-brand-600 px-4 text-sm font-semibold text-paper hover:bg-brand-500 focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-accent-edge"
              data-testid="guide-replay-tour"
            >
              <Compass className="size-4" aria-hidden="true" /> {GUIDE_COPY.replay}
            </button>
          )}
          <Link
            to="/app/welcome"
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-sp-secondary-tint px-4 text-sm font-semibold text-brand-600 hover:bg-sp-secondary/40"
            data-testid="guide-welcome"
          >
            <PlayCircle className="size-4" aria-hidden="true" /> {GUIDE_COPY.welcome}
          </Link>
        </div>
      </div>

      {suggestions && suggestions.length > 0 && (
        <Section id="for-you" title={GUIDE_COPY.forYou}>
          <ul className={LIST}>
            {suggestions.map((s) => (
              <li key={s.key} data-testid="guide-suggestion" data-key={s.key}>
                <Link to={s.to} className="flex min-h-14 items-center gap-3 px-3.5 py-2.5 hover:bg-ink-50">
                  <span className="grid min-w-0 flex-1">
                    <b className="text-body font-semibold text-ink-900">{s.title}</b>
                    <span className="text-meta text-sp-muted">{s.body}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-ink-400" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section id="earns" title={GUIDE_COPY.earns}>
        <ul className={LIST}>
          {guide.earns.map((r) => (
            <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3.5 py-3" data-testid="guide-earns-rule" data-key={r.key}>
              <span className="grid min-w-0">
                <b className="text-body font-semibold text-ink-900">{r.title}</b>
                <span className="text-meta text-ink-700">{r.body}</span>
              </span>
              <span className="rounded-full bg-sp-secondary-tint px-2.5 py-1 text-caption font-bold tabular-nums text-sp-secondary-text" aria-hidden="true">
                {r.value}
              </span>
            </li>
          ))}
        </ul>
        {guide.tiers && (
          <div className="grid gap-2 rounded-[18px] bg-sp-secondary-tint px-3.5 py-3" data-testid="guide-tiers">
            <b className="text-body font-semibold text-ink-900">{GUIDE_COPY.tiers}</b>
            <ol className="m-0 grid list-none gap-1 p-0">
              {guide.tiers.map((t) => (
                <li key={t.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 text-meta" data-testid="guide-tier">
                  <span className="min-w-0 text-ink-900">
                    <span className="font-semibold">{t.name}</span> <span className="text-ink-600">· {t.months}</span>
                  </span>
                  <span className="font-bold tabular-nums text-sp-secondary-text">{t.multiplier}</span>
                </li>
              ))}
            </ol>
            {guide.tiersNote && (
              <p className="m-0 text-caption text-ink-700" data-testid="guide-tiers-note">
                {guide.tiersNote}
              </p>
            )}
          </div>
        )}
      </Section>

      <Section id="nothing" title={GUIDE_COPY.nothing}>
        <ul className="m-0 grid list-none gap-1.5 p-0">
          {guide.nothing.map((line) => (
            <li key={line} className="flex items-center gap-2 text-meta text-ink-700" data-testid="guide-nothing-line">
              <Minus className="size-4 shrink-0 text-sp-muted" aria-hidden="true" />
              {line}
            </li>
          ))}
        </ul>
        <p className="m-0 text-caption text-sp-muted" data-testid="guide-pilot-note">
          {guide.note}
        </p>
      </Section>

      <Section id="reactions" title={GUIDE_COPY.reactions}>
        <div className="flex items-start gap-3 rounded-[18px] border border-hairline bg-card px-3.5 py-3">
          <SplitpostReactionIcon className="mt-0.5 size-6" />
          <div className="grid min-w-0 gap-1">
            <b className="text-body font-semibold text-ink-900" data-testid="guide-reactions-lead">
              {reactions.lead}
            </b>
            {reactions.lines.map((l) => (
              <p key={l} className="m-0 text-meta text-ink-700" data-testid="guide-reactions-line">
                {l}
              </p>
            ))}
          </div>
        </div>
      </Section>

      <Section id="why" title={GUIDE_COPY.why}>
        <details className="group rounded-[18px] border border-hairline bg-card px-3.5 py-2.5">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 text-meta font-semibold text-ink-900">
            The usual reasons
            <ChevronRight className="size-4 text-ink-400 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <ul className="m-0 mt-1 grid list-disc gap-1 pb-1 pl-5 text-meta text-ink-700">
            {whyNoPointsReasons().map((r) => (
              <li key={r.key} data-testid="guide-why-reason" data-key={r.key}>
                {r.text}
              </li>
            ))}
          </ul>
        </details>
      </Section>

      {total !== null && (
        <Section id="milestones" title={GUIDE_COPY.milestones}>
          <ol className="m-0 flex list-none flex-wrap gap-2 p-0">
            {CP_MILESTONES.map((m) => {
              const reached = total >= m
              return (
                <li
                  key={m}
                  className={clsx(
                    'inline-flex items-center gap-1 rounded-full px-3 py-1 text-caption font-bold tabular-nums',
                    reached ? 'bg-sp-secondary-tint text-sp-secondary-text' : 'border border-hairline text-sp-muted',
                  )}
                  data-testid="guide-milestone"
                  data-reached={reached ? 'true' : 'false'}
                >
                  {reached && <Check className="size-3.5" aria-hidden="true" />}
                  {m.toLocaleString('en-US')} CP<span className="sr-only">{reached ? ', reached' : ', not reached yet'}</span>
                </li>
              )
            })}
          </ol>
        </Section>
      )}

      <a
        href={REWARDS_RULES_HREF}
        target="_blank"
        rel="noreferrer"
        className="inline-flex min-h-10 items-center gap-1 justify-self-start text-meta font-semibold text-brand-700 underline underline-offset-2"
        data-testid="guide-rules-link"
      >
        {GUIDE_COPY.rules}
        <ArrowUpRight className="size-4" aria-hidden="true" />
      </a>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Why a view earned nothing (on the post card's loyalty line).

/** The card's short reason, tappable to the server's full explanation and the guide. */
export function WhyNoPoints({ award, short }: { award: LoyaltyAward; short: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const detail = whyNotDetail(award)
  if (!detail) return <span>{short}</span>
  return (
    <span className="grid gap-0.5" data-testid="why-no-points">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-6 items-center gap-1 text-left underline decoration-dotted underline-offset-2"
        data-testid="why-no-points-toggle"
      >
        {short}
        <Info className="size-3.5 shrink-0" aria-hidden="true" />
      </button>
      <span id={id} hidden={!open} data-testid="why-no-points-detail">
        {detail}{' '}
        <Link to="/app/guide#why" className="font-semibold text-brand-700 underline underline-offset-2">
          How points work
        </Link>
      </span>
    </span>
  )
}

// ---------------------------------------------------------------------------
// Milestones: once each, in the polite toast awards already use (no pop-up, nothing to dismiss).

export function GuideMoments() {
  const on = useGuideV2On()
  return on ? <MilestoneWatcher /> : null
}

function MilestoneWatcher() {
  const id = useMaybeMyProfile()?.profile.id
  const ctx = useConnection()
  const tour = useTour()
  const say = useSay()
  const live = useLivePointsOn()
  // The tour's practice stop explains React with Splitpost: once a member has seen it, the React icon's own first-use
  // tip (reactionIcon.tsx, its own record) never repeats it.
  const markReactionTip = useMarkReactionTipSeen()
  const stop = tour && tour.step !== null ? (tour.steps[tour.step]?.key ?? null) : null
  useEffect(() => {
    if (stop === 'engage') markReactionTip()
    // markReactionTip is a new function each render; the stop decides.
  }, [stop]) // eslint-disable-line react-hooks/exhaustive-deps
  const total = ctx?.loyalty ? (ctx.loyalty.lifetime ?? ctx.loyalty.balance) : null
  const quiet = tour?.step != null || ctx?.paused === true
  useEffect(() => {
    if (!id || total === null || quiet) return
    // The first reading only records what was already reached: a celebration is for a milestone crossed from now on.
    const baseline = !firstUseSeen(id, 'guide.milestones.cp')
    const crossed = CP_MILESTONES.filter((m) => total >= m && !firstUseSeen(id, `guide.milestone.cp.${m}`))
    for (const m of crossed) markFirstUseSeen(id, `guide.milestone.cp.${m}`)
    if (baseline) return markFirstUseSeen(id, 'guide.milestones.cp')
    const top = crossed[crossed.length - 1]
    if (top !== undefined) {
      const t = milestoneText(top)
      say(t.title, t.detail)
    }
  }, [id, total, quiet, say])
  const creators = live ? null : (ctx?.boost?.creators ?? null)
  const statusKey = creators?.map((c) => `${c.creator}:${c.status}`).join('|') ?? null
  useEffect(() => {
    if (!id || !creators || quiet) return
    const baseline = !firstUseSeen(id, 'guide.milestones.boost')
    let celebrate: { name: string; status: 'introductory' | 'boosted' } | null = null
    for (const c of creators) {
      const reached: Array<'introductory' | 'boosted'> = c.status === 'boosted' ? ['introductory', 'boosted'] : c.status === 'introductory' ? ['introductory'] : []
      for (const s of reached) {
        const key = `guide.milestone.boost.${c.creator}.${s}`
        if (firstUseSeen(id, key)) continue
        markFirstUseSeen(id, key)
        if (!celebrate || s === 'boosted') celebrate = { name: c.name, status: s }
      }
    }
    if (baseline) return markFirstUseSeen(id, 'guide.milestones.boost')
    if (celebrate) {
      const t = boostMilestoneText(celebrate.name, celebrate.status)
      say(t.title, t.detail)
    }
    // statusKey stands for the creators' statuses.
  }, [id, statusKey, quiet, say]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}
