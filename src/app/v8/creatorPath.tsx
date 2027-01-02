import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronRight } from 'lucide-react'
import clsx from 'clsx'
import { useAppApi, useMaybeMyProfile } from '../AppApiContext'
import type { CreatorPath } from '../api'
import { useBackgroundRefresh, useConnection } from '../connection'
import { useCountUp } from '../points'
import { CREATE_IDEAS, type CreateIdeaKey } from './createIdeas'
import './creator-path.css'

const fmt = (n: number) => n.toLocaleString('en-US')
const people = (n: number) => `${fmt(n)} ${n === 1 ? 'person' : 'people'}`

/**
 * Your path (creator_path, 20270207000000; founder decision, Jan 2, 2027): how an aspiring creator becomes a full time one.
 * Post regularly, earn trust, build a community, then supporters, with ads on top. The first two steps are measured now;
 * the other three are planned and say so, with no amounts. Only the member sees theirs, and only in totals.
 */

export const GOALS = [2000, 4000, 6000] as const
export const RHYTHMS = [1, 2, 3] as const
export type PathPlan = { goal: (typeof GOALS)[number]; rhythm: (typeof RHYTHMS)[number] }
const RHYTHM_LABEL: Record<PathPlan['rhythm'], string> = { 1: 'Once', 2: 'Twice', 3: '3 times' }
const SUPPORT_EXAMPLE = 5

/** The goal and the rhythm stay on this device: nothing is sent. */
const planKey = (member: string) => `splitpost.path.${member}`
export function readPlan(member: string | undefined): PathPlan | null {
  if (!member) return null
  try {
    const v = JSON.parse(window.localStorage.getItem(planKey(member)) ?? 'null') as Partial<PathPlan> | null
    return v && GOALS.includes(v.goal as never) && RHYTHMS.includes(v.rhythm as never) ? { goal: v.goal!, rhythm: v.rhythm! } : null
  } catch {
    return null
  }
}
function savePlan(member: string | undefined, plan: PathPlan) {
  if (!member) return
  try {
    window.localStorage.setItem(planKey(member), JSON.stringify(plan))
  } catch {
    // Kept for this visit only.
  }
}

export type Step = { n: 1 | 2 | 3 | 4 | 5; title: string; what: string; state: 'done' | 'now' | 'ahead' | 'planned'; pct: number; progress: string | null }

/** The five steps. Trust counts only once showing up is done; the last three are planned, whatever the numbers. */
export function pathSteps(p: CreatorPath): Step[] {
  const shown = p.weeks >= p.weeksGoal
  const trusted = shown && (p.regulars ?? 0) >= p.regularsGoal
  const pct = (have: number, goal: number) => Math.max(0, Math.min(100, Math.round((have / Math.max(1, goal)) * 100)))
  return [
    { n: 1, title: 'Show up', what: `${fmt(p.weeksGoal)} weeks with at least one post. Missing one week is fine.`, state: shown ? 'done' : 'now', pct: pct(p.weeks, p.weeksGoal), progress: `${fmt(Math.min(p.weeks, p.weeksGoal))} of ${fmt(p.weeksGoal)} weeks` },
    {
      n: 2,
      title: 'Earn trust',
      what: `${fmt(p.regularsGoal)} people who see something new from you most weeks.`,
      state: trusted ? 'done' : shown ? 'now' : 'ahead',
      pct: pct(p.regulars ?? 0, p.regularsGoal),
      progress: p.regulars === null ? `Fewer than ${fmt(p.few)} so far` : `${fmt(Math.min(p.regulars, p.regularsGoal))} of ${fmt(p.regularsGoal)} people`,
    },
    { n: 3, title: 'First supporters', what: `${fmt(p.supportersGoal)} people who choose to support you every month.`, state: 'planned', pct: 0, progress: null },
    { n: 4, title: 'Steady side income', what: 'A quarter of your goal, 3 months in a row.', state: 'planned', pct: 0, progress: null },
    { n: 5, title: 'Full time', what: 'Your whole goal, 3 months in a row.', state: 'planned', pct: 0, progress: null },
  ]
}

const HEIGHTS = [30, 48, 68, 92, 120]

export function YourPath({ onPoints }: { onPoints: () => void }) {
  const api = useAppApi()
  const member = useMaybeMyProfile()?.profile.id
  const [path, setPath] = useState<CreatorPath | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [plan, setPlan] = useState<PathPlan | null>(() => readPlan(member))
  const [editing, setEditing] = useState(false)
  const live = useRef(true)
  const load = useCallback(async () => {
    if (!api.creatorPath) return setPath(null)
    try {
      const p = await api.creatorPath()
      if (!live.current) return
      setPath(p)
      setFailed(false)
    } catch {
      if (live.current) setFailed(true)
    }
  }, [api])
  useEffect(() => {
    live.current = true
    void load()
    return () => {
      live.current = false
    }
  }, [load])
  useBackgroundRefresh(load)
  const save = (next: PathPlan) => {
    savePlan(member, next)
    setPlan(next)
    setEditing(false)
  }
  if (path === undefined)
    return failed ? (
      <div className="cp-page" data-testid="creator-path-failed">
        <p className="cp-quiet">Your path didn’t load.</p>
        <button type="button" className="cp-button" onClick={() => void load()}>
          Try again
        </button>
      </div>
    ) : (
      <div className="cp-page" role="status" data-testid="creator-path-loading">
        <span className="sr-only">Loading your path…</span>
        <div className="cp-skeleton" aria-hidden="true" />
      </div>
    )
  if (path === null)
    return (
      <div className="cp-page" data-testid="creator-path-none">
        <p className="cp-quiet">Your path isn’t open right now.</p>
      </div>
    )
  return (
    <div className="cp-page" data-testid="creator-path">
      <Hero path={path} />
      <PointsStrip onPoints={onPoints} />
      {plan && !editing ? <ThisWeek path={path} rhythm={plan.rhythm} /> : <PlanForm first={!plan} plan={plan} onSave={save} onCancel={plan ? () => setEditing(false) : undefined} />}
      <Community path={path} />
      <Steps path={path} />
      {plan && !editing && <Goal plan={plan} onChange={() => setEditing(true)} />}
      <p className="cp-foot">Only you can see your path. It shows totals, never who.</p>
    </div>
  )
}

function headline(steps: Step[], p: CreatorPath): string {
  if (steps[0].state === 'now') {
    if (!p.hasPosted) return 'It starts with your first post.'
    if (p.weeks === 0) return 'One post gets you going again.'
    const left = p.weeksGoal - p.weeks
    return p.postsThisWeek > 0 ? `This week counts. ${fmt(left)} more ${left === 1 ? 'week' : 'weeks'} to go.` : `${fmt(left)} more ${left === 1 ? 'week' : 'weeks'} of showing up.`
  }
  if (steps[1].state === 'now') return p.regulars === null ? 'You keep showing up. Now let people get to know you.' : `${people(p.regularsGoal - p.regulars)} to go until step 3.`
  return 'You’ve built a community that comes back.'
}

function Hero({ path }: { path: CreatorPath }) {
  const steps = pathSteps(path)
  const at = steps.find((s) => s.state === 'now')
  return (
    <section aria-labelledby="cp-title" className="cp-hero" data-testid="creator-path-hero" data-step={at?.n ?? 3}>
      <p className="cp-step">{at ? `Step ${at.n} of 5` : 'Steps 1 and 2 done'}</p>
      <h1 id="cp-title" className="cp-title">
        {at ? at.title : 'First supporters are next'}
      </h1>
      <p className="cp-line">{at ? headline(steps, path) : 'Monthly support is being planned. Keep your community close until it opens.'}</p>
      <div role="img" aria-label={at ? `Five steps. You are on step ${at.n}, ${at.progress ?? ''}.` : 'Five steps. The first two are done.'} className="cp-bars">
        {steps.map((s, i) => (
          <span key={s.n} style={{ height: HEIGHTS[i] }} data-state={s.state}>
            {s.state === 'now' && <i style={{ height: `${Math.max(6, s.pct)}%` }} />}
          </span>
        ))}
      </div>
    </section>
  )
}

/** The live total on one line; the whole card is in Your points. */
function PointsStrip({ onPoints }: { onPoints: () => void }) {
  const ctx = useConnection()
  const active = ctx?.active ?? null
  const gain = ctx?.gain ?? null
  const shown = useCountUp(active?.total)
  if (!active) return null
  return (
    <button type="button" className="cp-points" onClick={onPoints} data-testid="creator-path-points">
      {active.earning && <span className="ap-dot" aria-hidden="true" />}
      <span className="cp-points-text">
        <strong>{fmt(shown)} points</strong>
        {active.today > 0 && <span>+{fmt(active.today)} today</span>}
      </span>
      {gain && (
        <span key={gain.id} className="ap-line-gain" aria-hidden="true">
          +{fmt(gain.points)}
        </span>
      )}
      <ChevronRight aria-hidden="true" className="cp-chevron" />
    </button>
  )
}

/** One way to stay close this week: new followers first, else a question. */
function connectIdea(p: CreatorPath): { key: CreateIdeaKey; title: string; line: string } {
  return p.newFollowers > 0
    ? { key: 'welcome', title: 'Welcome your new followers', line: `${people(p.newFollowers)} followed you in the last 7 days.` }
    : { key: 'question', title: 'Ask your people a question', line: 'Answers start conversations, and conversations bring people back.' }
}

function ThisWeek({ path, rhythm }: { path: CreatorPath; rhythm: PathPlan['rhythm'] }) {
  const left = Math.max(0, rhythm - path.postsThisWeek)
  const idea = connectIdea(path)
  return (
    <section aria-labelledby="cp-week" className="cp-section" data-testid="creator-path-week">
      <h2 id="cp-week" className="cp-h2">
        This week
      </h2>
      <ul className="cp-list">
        <Task
          done={left === 0}
          to="/app/new"
          title={left === 0 ? 'You kept your rhythm' : path.postsThisWeek === 0 ? (rhythm === 1 ? 'Share a post' : `Share ${fmt(rhythm)} posts`) : `Share ${fmt(left)} more ${left === 1 ? 'post' : 'posts'}`}
          line={`${fmt(path.postsThisWeek)} of ${fmt(rhythm)} shared. Weeks start on Monday.`}
          testId="creator-path-posts"
        />
        <Task
          done={path.waiting === 0}
          to={path.waitingPost ? `/app/post/${path.waitingPost}` : '/app/profile'}
          title={path.waiting === 0 ? 'Every comment has a reply' : `Reply to ${fmt(path.waiting)} ${path.waiting === 1 ? 'comment' : 'comments'}`}
          line={path.waiting === 0 ? 'Nothing is waiting for you right now.' : 'A reply is the quickest way to be remembered.'}
          testId="creator-path-replies"
        />
        <Task done={false} to={`/app/new?idea=${idea.key}`} title={idea.title} line={idea.line} testId="creator-path-connect" />
      </ul>
    </section>
  )
}

function Task({ done, to, title, line, testId }: { done: boolean; to: string; title: string; line: string; testId: string }) {
  const body: ReactNode = (
    <>
      <span className="cp-tick" data-done={done ? 'true' : undefined} aria-hidden="true">
        {done && <Check />}
      </span>
      <span className="cp-task-text">
        <strong>{title}</strong>
        <span>{line}</span>
      </span>
      {done ? <span className="sr-only">Done</span> : <ChevronRight aria-hidden="true" className="cp-chevron" />}
    </>
  )
  return (
    <li data-testid={testId} data-done={done ? 'true' : 'false'}>
      {done ? <div className="cp-task">{body}</div> : <Link to={to} className="cp-task">{body}</Link>}
    </li>
  )
}

function Community({ path }: { path: CreatorPath }) {
  return (
    <section aria-labelledby="cp-community" className="cp-section" data-testid="creator-path-community">
      <h2 id="cp-community" className="cp-h2">
        Your community
      </h2>
      <dl className="cp-stats">
        <div>
          <dt>{path.followers === 1 ? 'follower' : 'followers'}</dt>
          <dd>{fmt(path.followers)}</dd>
        </div>
        <div data-tone="seafoam">
          <dt>come back most weeks</dt>
          <dd data-small={path.regulars === null ? 'true' : undefined}>{path.regulars === null ? `Under ${fmt(path.few)}` : fmt(path.regulars)}</dd>
        </div>
        <div data-tone="saffron">
          <dt>have you in their Clique</dt>
          <dd>{fmt(path.clique)}</dd>
        </div>
      </dl>
      <h3 className="cp-h3">Stay connected</h3>
      <ul className="cp-ideas">
        {(Object.keys(CREATE_IDEAS) as CreateIdeaKey[]).map((k) => (
          <li key={k}>
            <Link to={`/app/new?idea=${k}`} data-testid={`creator-path-idea-${k}`}>
              {CREATE_IDEAS[k].label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

const STATE_LABEL: Record<Step['state'], string> = { done: 'Done', now: 'Now', ahead: 'Next', planned: 'Planned' }

function Steps({ path }: { path: CreatorPath }) {
  return (
    <section aria-labelledby="cp-steps" className="cp-section" data-testid="creator-path-steps">
      <h2 id="cp-steps" className="cp-h2">
        The way to full time
      </h2>
      <ol className="cp-steps">
        {pathSteps(path).map((s) => (
          <li key={s.n} data-state={s.state} data-testid="creator-path-step">
            <span className="cp-num" aria-hidden="true">
              {s.state === 'done' ? <Check /> : s.n}
            </span>
            <span className="cp-task-text">
              <strong>{s.title}</strong>
              <span>{s.what}</span>
              {s.progress && s.state !== 'done' && <em>{s.progress}</em>}
            </span>
            <span className="cp-state">{STATE_LABEL[s.state]}</span>
          </li>
        ))}
      </ol>
      <p className="cp-quiet">Monthly support isn’t open yet. Ads come later, as an extra on top of it.</p>
    </section>
  )
}

const supporters = (goal: number) => fmt(Math.ceil(goal / SUPPORT_EXAMPLE))

function Goal({ plan, onChange }: { plan: PathPlan; onChange: () => void }) {
  return (
    <section aria-label="Your goal" className="cp-goal" data-testid="creator-path-goal">
      <div>
        <strong>Your goal: CA${fmt(plan.goal)} a month</strong>
        <span>
          That’s about {supporters(plan.goal)} people at CA${SUPPORT_EXAMPLE} a month. An example, not a promise.
        </span>
      </div>
      <button type="button" onClick={onChange} data-testid="creator-path-change">
        Change
      </button>
    </section>
  )
}

function PlanForm({ first, plan, onSave, onCancel }: { first: boolean; plan: PathPlan | null; onSave: (p: PathPlan) => void; onCancel?: () => void }) {
  const [goal, setGoal] = useState<PathPlan['goal']>(plan?.goal ?? 4000)
  const [rhythm, setRhythm] = useState<PathPlan['rhythm']>(plan?.rhythm ?? 2)
  const name = useId()
  return (
    <form
      className="cp-plan"
      data-testid="creator-path-plan"
      onSubmit={(e) => {
        e.preventDefault()
        onSave({ goal, rhythm })
      }}
    >
      <h2 className="cp-h2">{first ? 'Make it yours' : 'Your goal and rhythm'}</h2>
      <fieldset>
        <legend>What would let you create full time?</legend>
        <div className="cp-choices">
          {GOALS.map((g) => (
            <Choice key={g} name={`${name}-goal`} on={goal === g} onPick={() => setGoal(g)} label={`CA$${fmt(g)}`} sub="a month" />
          ))}
        </div>
        <p className="cp-quiet" aria-live="polite" data-testid="creator-path-example">
          CA${fmt(goal)} is about {supporters(goal)} people at CA${SUPPORT_EXAMPLE} a month. An example, not a promise.
        </p>
      </fieldset>
      <fieldset>
        <legend>How often can you post each week?</legend>
        <div className="cp-choices">
          {RHYTHMS.map((r) => (
            <Choice key={r} name={`${name}-rhythm`} on={rhythm === r} onPick={() => setRhythm(r)} label={RHYTHM_LABEL[r]} sub="a week" />
          ))}
        </div>
        <p className="cp-quiet">Pick what you can keep up. Regular beats often.</p>
      </fieldset>
      <div className="cp-actions">
        <button type="submit" className="cp-button">
          {first ? 'Start my path' : 'Save'}
        </button>
        {onCancel && (
          <button type="button" className="cp-cancel" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      <p className="cp-quiet">Kept on this device only.</p>
    </form>
  )
}

function Choice({ name, on, onPick, label, sub }: { name: string; on: boolean; onPick: () => void; label: string; sub: string }) {
  return (
    <label className={clsx('cp-choice', on && 'cp-choice-on')}>
      <input type="radio" name={name} checked={on} onChange={onPick} className="sr-only" />
      <strong>{label}</strong>
      <span>{sub}</span>
    </label>
  )
}
