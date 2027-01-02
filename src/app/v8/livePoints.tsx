import { useEffect, useRef, type CSSProperties } from 'react'
import { Eye, MessageCircle, RotateCcw, UserPlus } from 'lucide-react'
import clsx from 'clsx'
import { ACTIVE_POINTS_KINDS, type ActivePointsKind, type ActivePointsLine } from '../api'
import { lastMilestone, nextMilestone } from '../activePoints'
import { useConnection } from '../connection'
import { useCountUp } from '../points'
import { colourStyle } from './person'
import './creator-path.css'

const fmt = (n: number) => n.toLocaleString('en-US')

const LINES: Record<ActivePointsKind, { title: string; rule: (l: ActivePointsLine) => string; Icon: typeof Eye; colour: number }> = {
  view: { title: 'Views of your posts', rule: (l) => `${fmt(l.each)} for each new person who sees a post`, Icon: Eye, colour: 0 },
  clique: { title: 'Adding to your Clique', rule: (l) => `${fmt(l.each)} for each creator you add`, Icon: UserPlus, colour: 3 },
  comment: { title: 'Connecting', rule: (l) => `${fmt(l.each)} for a real comment on a Clique creator’s post`, Icon: MessageCircle, colour: 2 },
  return: { title: 'Coming back', rule: (l) => `${fmt(l.each)} for seeing something new from them on another day`, Icon: RotateCcw, colour: 1 },
}

/**
 * My Split, Your points: the points a member is earning as they happen. The total counts up, each way to earn lights up
 * when it grows, and the bar fills to the next round number. Every figure is the server's (app_active_points).
 */
export function LivePointsCard() {
  const ctx = useConnection()
  const active = ctx?.active ?? null
  const gain = ctx?.gain ?? null
  const shown = useCountUp(active?.total)
  if (!active) return null
  const from = lastMilestone(active.total)
  const to = nextMilestone(active.total)
  const pct = Math.round(((active.total - from) / (to - from)) * 100)
  const earning = active.earning && ctx?.paused !== true
  return (
    <section aria-labelledby="ap-title" className="ap-card" data-testid="live-points" data-earning={earning ? 'true' : 'false'}>
      <div className="ap-top" data-celebrate={gain?.milestone ? 'true' : undefined}>
        {gain?.milestone && <Burst key={gain.id} />}
        <div className="ap-row">
          <h2 id="ap-title" className="ap-title">
            {earning && <span className="ap-dot" aria-hidden="true" />}
            {earning ? 'Live points' : 'Points from your community'}
          </h2>
          <span className="ap-sim">Simulated</span>
        </div>
        <p className="ap-total">
          <span data-testid="live-points-total" data-value={active.total}>
            {fmt(shown)}
          </span>
          {gain && (
            <span key={gain.id} className="ap-gain" aria-hidden="true" data-testid="live-points-gain">
              +{fmt(gain.points)}
            </span>
          )}
        </p>
        <p className="ap-today" data-testid="live-points-today">
          {gain?.milestone
            ? `You passed ${fmt(gain.milestone)} points!`
            : gain?.away
              ? `${fmt(gain.points)} ${gain.points === 1 ? 'point' : 'points'} came in while you were away.`
              : active.today > 0
                ? `+${fmt(active.today)} today`
                : earning
                  ? 'Your first points today will show up right here.'
                  : 'Nothing new is counting right now. The points you have stay.'}
        </p>
        <div
          role="progressbar"
          aria-label={`Progress to ${fmt(to)} points`}
          aria-valuemin={from}
          aria-valuemax={to}
          aria-valuenow={active.total}
          className="ap-bar"
        >
          <span style={{ width: `${pct}%` }} />
        </div>
        <p className="ap-next" data-testid="live-points-next">
          {fmt(to - active.total)} more to reach {fmt(to)}
        </p>
      </div>
      <ul className="ap-lines" aria-label="How they came in">
        {ACTIVE_POINTS_KINDS.map((k) => (
          <Line key={k} kind={k} line={active.kinds[k]} gained={gain?.kinds[k]} gainId={gain?.id} />
        ))}
      </ul>
      <p className="ap-note">Included in your Connection Points. No cash value, and they can’t be redeemed.</p>
    </section>
  )
}

function Line({ kind, line, gained, gainId }: { kind: ActivePointsKind; line: ActivePointsLine; gained?: number; gainId?: number }) {
  const { title, rule, Icon, colour } = LINES[kind]
  const shown = useCountUp(line.points)
  const full = line.aDay > 0 && line.timesToday >= line.aDay
  return (
    <li className={clsx('ap-line', gained && 'ap-line-up')} style={colourStyle(colour)} data-testid="live-points-line" data-kind={kind} data-gained={gained}>
      <span className="ap-tile" aria-hidden="true">
        <Icon />
      </span>
      <span className="ap-text">
        <strong>{title}</strong>
        <span>{full ? 'Today’s limit reached. More tomorrow.' : rule(line)}</span>
      </span>
      <span className="ap-points">
        <strong>{fmt(shown)}</strong>
        {gained ? (
          <span key={gainId} className="ap-line-gain" aria-hidden="true">
            +{fmt(gained)}
          </span>
        ) : (
          line.today > 0 && <span>+{fmt(line.today)} today</span>
        )}
      </span>
    </li>
  )
}

const PIECES = Array.from({ length: 14 }, (_, i) => i)
const COLOURS = ['var(--v8-saffron)', 'var(--v8-seafoam, #a8d9cf)', 'var(--v8-coral)', '#ffffff']

/** Small squares falling once when a round number is passed. None with Reduce Motion (creator-path.css). */
function Burst() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = ref.current
    const t = window.setTimeout(() => el && (el.hidden = true), 2600)
    return () => window.clearTimeout(t)
  }, [])
  return (
    <span ref={ref} className="ap-burst" aria-hidden="true" data-testid="live-points-burst">
      {PIECES.map((i) => (
        <i key={i} style={{ '--x': `${(i * 37) % 100}%`, '--d': `${(i % 5) * 90}ms`, '--r': `${(i * 53) % 180}deg`, background: COLOURS[i % COLOURS.length] } as CSSProperties} />
      ))}
    </span>
  )
}
