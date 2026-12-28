import clsx from 'clsx'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronDown, ChevronRight, ChevronUp, Compass, PlayCircle } from 'lucide-react'
import { Card, PageHeader } from '../components/ui'
import type { Me, MyDetails, MyPoints, Topic } from './api'
import { useAppApi, useMyProfile } from './AppApiContext'
import { useLoad } from './components'
import { useProgressContext } from './journey'
import { HowPointsWork, useConnection } from './connection'
import { HomeTourEntry, useLaunchTour } from './tour'
import { ContactSupportCard, SendFeedbackLink } from './feedback'
import { useDesignV2On } from './designV2'
import { SampleCreatorsHelpLink } from './sampleCreators'
import { NavBack } from './navigation'
import { GuideRow, useGuideV2On } from './guideV2'

/**
 * Getting started and your goals (unified guidance, Nov 28).
 *
 * One compact component at the top of Home holds both: the getting-started
 * checklist, ticked off only from what the server reports, and a summary of
 * both independent qualifications (supporter earnings and creator earnings,
 * named by what they unlock, never as an identity). The member can minimize it to one line that
 * still shows their goal progress, and expand it again at any time; nothing
 * is hidden for good. Qualification progress never waits for the checklist,
 * and nobody has to publish to pursue the supporter journey: the first post is
 * optional. Once every required step is done, the checklist retires from Home
 * and stays under Profile, Help & getting started. Minimized and tour state are
 * remembered on this device only (approved for the MVP).
 */

export type GuideStep = { key: string; title: string; body: string; to?: string; cta?: string; done: boolean; optional?: boolean }

export function gettingStartedSteps(input: {
  interest: { slug: string; label: string } | null
  followingCount: number
  cliqueCount: number
  postCount: number
  contributed: boolean | null
  profileDone: boolean | null
  cliqueTarget?: number | null
}): GuideStep[] {
  const { interest, followingCount, cliqueCount, postCount, contributed, profileDone, cliqueTarget } = input
  const steps: GuideStep[] = [
    {
      key: 'follow',
      title: 'Follow 3 people you value',
      body: interest
        ? `Start with people who post about ${interest.label}. Their new posts appear on Home, newest first.`
        : 'Their new posts appear on Home, newest first.',
      to: interest ? `/app/discover?face=creators&interest=${encodeURIComponent(interest.slug)}` : '/app/discover?face=creators',
      cta: interest ? `Discover ${interest.label}` : 'Discover people',
      done: followingCount >= 3,
    },
    {
      key: 'clique',
      title: 'Add a creator to your Clique',
      body: `Following someone doesn’t add them to your Clique: you choose who’s closest, and their posts come first.${
        cliqueTarget ? ` The supporter earnings goal counts ${cliqueTarget} creators in your Clique; this is the first.` : ''
      }`,
      to: '/app/clique',
      cta: 'Your Clique',
      done: cliqueCount > 0,
    },
  ]
  if (contributed !== null)
    steps.push({
      key: 'support',
      title: 'Support a post you value',
      body: 'Leave a thoughtful comment, save it or share it. It helps the creator grow, and it is recognized in My Split.',
      to: '/app/discover',
      cta: 'Find a post',
      done: contributed,
    })
  steps.push({
    key: 'post',
    title: 'Publish your first post',
    body: 'Optional: supporter earnings never need a post. The goals toward creator earnings start here, and your post goes into your followers’ Home feeds.',
    to: '/app/new',
    cta: 'Create a post',
    done: postCount > 0,
    optional: true,
  })
  if (profileDone !== null)
    steps.push({
      key: 'profile',
      title: 'Complete your profile',
      body: 'Add a short bio or your interests, so people know what you post about and Discover can suggest the right people.',
      to: '/app/profile?edit=1',
      cta: 'Edit profile',
      done: profileDone,
    })
  return steps
}

/** Whether the checklist is finished: every step that isn't optional is done. */
export function checklistComplete(steps: GuideStep[]) {
  return steps.every((s) => s.done || s.optional)
}

/** The checklist as the server sees the member now. Undefined while loading. */
export function useGettingStarted(): GuideStep[] | undefined {
  const api = useAppApi()
  const ctx = useProgressContext()
  const me = useLoad<Me>(() => api.me(), [api])
  const details = useLoad<MyDetails | null>(() => api.myDetails().catch(() => null), [api])
  const points = useLoad<MyPoints | null>(() => api.myPoints().catch(() => null), [api])
  const topics = useLoad<Topic[]>(async () => (await api.topics().catch(() => null)) ?? [], [api])
  // Rules 1.1 (UX-00): no supporter goals while the one-currency economy is on.
  const unified = useConnection()?.progress?.unifiedEconomy === true
  if (!me.data || details.data === undefined || points.data === undefined) return undefined
  const slug = details.data?.topics[0]
  const label = slug ? topics.data?.find((t) => t.slug === slug)?.label : undefined
  const p = ctx?.progress
  const cliqueTarget = p && p.enabled && !unified ? (p.consumer.steps.find((s) => s.metric === 'clique_creators')?.target ?? null) : null
  return gettingStartedSteps({
    interest: slug && label ? { slug, label } : null,
    followingCount: me.data.followingCount,
    cliqueCount: me.data.cliqueCount,
    postCount: me.data.postCount,
    contributed: points.data ? points.data.recognized + points.data.redeemableApproved + points.data.redeemablePending > 0 : null,
    profileDone: details.data ? Boolean(details.data.bio?.trim()) || details.data.topics.length > 0 : null,
    cliqueTarget,
  })
}

function guideKey(id: string) {
  return `splitpost.guide.${id}`
}

function readMinimized(id: string) {
  try {
    const v = window.localStorage.getItem(guideKey(id))
    if (v) return v === 'min'
    // Members who hid the old first steps or goal strip start minimized, never hidden.
    return window.localStorage.getItem(`splitpost.first-steps.${id}`) === 'hidden' || window.localStorage.getItem(`splitpost.goalstrip.${id}`) !== null
  } catch {
    return false
  }
}

/** The checklist itself, shared by Home and Help & getting started. */
export function Checklist({ steps }: { steps: GuideStep[] }) {
  return (
    <ol className="space-y-3" data-testid="getting-started-steps">
      {steps.map((step, i) => (
        <li key={step.key} className="flex gap-3" data-done={step.done ? 'true' : 'false'} data-testid={`guide-step-${step.key}`}>
          <span
            className={clsx('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold', step.done ? 'bg-success text-white' : 'bg-brand-50 text-brand-700')}
            aria-hidden="true"
          >
            {step.done ? <Check className="h-4 w-4" strokeWidth={3} /> : i + 1}
          </span>
          <div className="min-w-0">
            <p className={clsx('font-semibold', step.done ? 'text-ink-500 line-through' : 'text-ink-900')}>
              {step.title}
              {step.optional && !step.done && <span className="ml-1.5 rounded-full bg-ink-100 px-2 py-0.5 text-caption font-bold text-ink-700 no-underline">Optional</span>}
              {step.done && <span className="sr-only"> (done)</span>}
            </p>
            {!step.done && <p className="text-sm text-ink-600">{step.body}</p>}
            {!step.done && step.to && step.cta && (
              <Link to={step.to} className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline">
                {step.cta}
              </Link>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}

function Bar({ done, total }: { done: number; total: number }) {
  return (
    <span className="block h-1.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
      <span className="block h-full rounded-full bg-brand-600" style={{ width: `${total > 0 ? Math.round((100 * done) / total) : 0}%` }} />
    </span>
  )
}

/**
 * Home: the getting-started checklist, until every required step is done;
 * then it is gone from Home (it stays under Help & getting started). It
 * minimizes to one line. SP-UX-001 UX-09: Home keeps exactly one progress
 * element, the Connection Score chip, so the checklist carries no bar and the
 * goals stay in My Split.
 */
export function HomeGuide() {
  const { profile } = useMyProfile()
  const steps = useGettingStarted()
  const [minimized, setMinimized] = useState(() => readMinimized(profile.id))
  if (!steps) return null
  const complete = checklistComplete(steps)
  const doneCount = steps.filter((s) => s.done).length
  if (complete) return null
  function set(min: boolean) {
    try {
      window.localStorage.setItem(guideKey(profile.id), min ? 'min' : 'open')
    } catch {
      // Remembered for this visit only.
    }
    setMinimized(min)
  }
  if (minimized)
    return (
      <section className="mb-4" aria-label="Getting started" data-testid="home-guide" data-state="minimized">
        <button
          type="button"
          onClick={() => set(false)}
          aria-expanded={false}
          className="flex min-h-11 w-full items-center gap-3 rounded-full bg-card px-4 py-2.5 text-left shadow-card ring-1 ring-hairline"
        >
          <span className="line-clamp-2 min-w-0 flex-1 text-meta font-semibold leading-snug text-ink-900">
            Getting started {doneCount} of {steps.length}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-meta font-semibold text-brand-700">
            Show <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>
      </section>
    )
  return (
    <section className="mb-4" aria-labelledby="home-guide-title" data-testid="home-guide" data-state="open">
      <Card className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 id="home-guide-title" className="font-display text-lg font-bold text-ink-900">
              Getting started
            </h2>
            <p className="mt-0.5 text-meta text-ink-600">
              {doneCount} of {steps.length} done. Ticked off from what you actually do.
            </p>
          </div>
          <button type="button" onClick={() => set(true)} aria-expanded={true} className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full px-2 py-1 text-meta font-semibold text-ink-600 hover:text-ink-900">
            Minimize <ChevronUp className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-4">
          <Checklist steps={steps} />
        </div>
      </Card>
    </section>
  )
}

/**
 * The official welcome post (UX-004-07): built by another workstream. This is
 * its slot on Home, first in the onboarding sequence after the welcome
 * screens: welcome screens, then the welcome post, then the getting-started
 * guide with personalized next actions, then progress in My Split. Renders
 * nothing until that post exists.
 */
export function WelcomePostSlot() {
  return null
}

/**
 * Home's onboarding: the welcome post slot and, only when a tour started
 * from Help or Settings was left part way, "Resume the tour". SP-ACT-001
 * R1.10: Home no longer invites a new member to take the tour (it is in
 * Help, Settings and Your account). Since SP-UX-001 r2 the
 * getting-started checklist is no longer on Home: it lives under Help &
 * getting started (HelpPage), and HomeGuide is kept for reuse.
 */
export function HomeOnboarding() {
  return (
    <div data-testid="home-onboarding">
      <WelcomePostSlot />
      <HomeTourEntry />
    </div>
  )
}

/** Profile, Help & getting started: the checklist (kept after it leaves Home), the tour and the five welcome screens. */
export function HelpPage() {
  // SP-PRODUCT-004 (design_v2): Contact support at the foot of Help.
  const v2 = useDesignV2On()
  const steps = useGettingStarted()
  const done = steps ? steps.filter((s) => s.done).length : 0
  return (
    <>
      {/* SP-UX-002 v1.3 (ux13_navigation): Help is opened from Settings, so Back goes there (not "Your profile"). */}
      <NavBack parent="/app/settings">
        <Link to="/app/profile" className="mb-3 inline-flex items-center gap-1 text-body font-semibold text-brand-700">
          <ChevronRight className="h-4 w-4 rotate-180" aria-hidden="true" /> Your profile
        </Link>
      </NavBack>
      <PageHeader title="Help & getting started" subtitle="Your first steps, a quick tour of the app, and how Splitpost works." />
      <section aria-labelledby="help-steps" data-testid="help-getting-started">
        <Card className="p-5">
          <h2 id="help-steps" className="font-display text-lg font-bold text-ink-900">
            Getting started
          </h2>
          {!steps ? (
            <p className="mt-2 text-sm text-ink-600">Loading your first steps…</p>
          ) : (
            <>
              <p className="mt-0.5 text-meta text-ink-600">
                {checklistComplete(steps) ? 'All done. Well done.' : `${done} of ${steps.length} done.`}
              </p>
              <div className="mt-2">
                <Bar done={done} total={steps.length} />
              </div>
              <div className="mt-4">
                <Checklist steps={steps} />
              </div>
            </>
          )}
        </Card>
      </section>
      <div className="mt-4">
        <HomeAndDiscover />
      </div>
      <HelpPoints />
      <div className="mt-4">
        <GuideReplays feedback />
      </div>
      {v2 && <ContactSupportCard />}
    </>
  )
}

/** Help's "How points work" (loyalty on, or after the handover): D3's four steps. Nothing otherwise. */
function HelpPoints() {
  const ctx = useConnection()
  if (!ctx?.loyalty && ctx?.legacyRetired !== true) return null
  return (
    <section aria-labelledby="help-points" className="mt-4" data-testid="help-points">
      <Card className="p-5">
        <h2 id="help-points" className="mb-2 font-display text-lg font-bold text-ink-900">
          How points work
        </h2>
        <HowPointsWork />
      </Card>
    </section>
  )
}

/**
 * The fairness guarantees, said once and positively (decision 6, Dec 1): Home
 * is the people you follow, newest first; Discover is your interests and a
 * fair turn for every creator, with reposts as a small, bounded nudge
 * (docs/SP-UX-001.md, UX-26). The tour's Home and Discover stops say the same.
 */
export const REPOST_HELP = 'Repost content you want others to discover. It appears on your profile and can reach people who follow you.'

export function HomeAndDiscover() {
  return (
    <section aria-labelledby="help-fairness" data-testid="help-home-discover">
      <Card className="p-5">
        <h2 id="help-fairness" className="font-display text-lg font-bold text-ink-900">
          How Home and Discover work
        </h2>
        <dl className="mt-2 grid gap-2 text-sm text-ink-700">
          <div>
            <dt className="inline font-semibold text-ink-900">Home. </dt>
            <dd className="inline">Posts from the people you choose to follow, newest first. Your feed, your connections.</dd>
          </div>
          <div>
            <dt className="inline font-semibold text-ink-900">Discover. </dt>
            <dd className="inline">
              New people matched to your interests, with a fair turn for every creator. A few recent reposts can move a post up a place or two; popularity, scores and rewards never set the order.
            </dd>
          </div>
          {/* SP-UX-002 (approved copy): what a repost does, where Help explains Home. */}
          <div data-testid="help-reposts">
            <dt className="inline font-semibold text-ink-900">Reposts. </dt>
            <dd className="inline">{REPOST_HELP}</dd>
          </div>
        </dl>
      </Card>
    </section>
  )
}

/**
 * The tour and the welcome, again (SP-UX-001 UX-01, UX-03): on Help and on
 * Your account. Replaying either never changes the account's record.
 */
export function GuideReplays({ feedback = false }: { feedback?: boolean }) {
  const launch = useLaunchTour()
  // SP-PRODUCT-005E (guide_v2): one row to the guide, which holds the tour replay and the welcome cards.
  const guide = useGuideV2On()
  if (guide)
    return (
      <Card className="divide-y divide-ink-100 p-0">
        <GuideRow testId="help-guide" />
        {feedback && <SampleCreatorsHelpLink />}
        {feedback && <SendFeedbackLink />}
      </Card>
    )
  return (
    <Card className="divide-y divide-ink-100 p-0">
      {launch && (
        <button type="button" onClick={launch} className="flex min-h-14 w-full items-center gap-3 px-5 py-3 text-left hover:bg-ink-50" data-testid="help-tour">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">
            <Compass className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink-900">Take the tour</span>
            <span className="block text-meta text-ink-600">See where everything is. Practise on an example; nothing is posted.</span>
          </span>
          <ChevronRight className="h-4 w-4 text-ink-400" aria-hidden="true" />
        </button>
      )}
      <Link to="/app/welcome" className="flex min-h-14 items-center gap-3 px-5 py-3 hover:bg-ink-50" data-testid="help-welcome">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">
          <PlayCircle className="h-[18px] w-[18px]" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold text-ink-900">How Splitpost works</span>
          <span className="block text-meta text-ink-600">The five welcome cards again.</span>
        </span>
        <ChevronRight className="h-4 w-4 text-ink-400" aria-hidden="true" />
      </Link>
      {/* SP-ACT-001 R2.5: About sample creators, where the database knows about them. */}
      {feedback && <SampleCreatorsHelpLink />}
      {feedback && <SendFeedbackLink />}
    </Card>
  )
}
