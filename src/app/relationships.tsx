import { useCallback, useEffect, useState } from 'react'
import { CliqueFirstUseTip } from './guideV2'
import { Link } from 'react-router-dom'
import { BellOff, HandHeart, Plus, Sparkles, Users } from 'lucide-react'
import { Card, EmptyState, PageHeader, buttonClass } from '../components/ui'
import { ConfirmSheet } from './confirm'
import { type Audience, type FollowedCreator, type Relationship } from './api'
import { useAppApi } from './AppApiContext'
import { ErrorNote, MemberAvatarLink, MemberLink, MemberUsername, When } from './components'
import { useIsOfficial } from './officialContext'
import { useFeatures } from './onboarding'
import { useDesignV2On, useDesignV3On } from './designV2'
import { CLIQUE_ADD_PATH } from './ux13Layout'
import { V8BackBar, V8BigTitle } from './v8/otherShared'
import { cliqueSinceLabel } from './cliqueSince'
import { followSourceMinimum, suppressFollowSources } from './privacyThresholds'
import { CliqueEarningNote, ReplaceSheet, capacityLabel, isCliqueFull, useCliqueLimit } from './cliqueLimit'

/**
 * Relationships and Home (IP-2, SP-DESIGN-002). Three stages: Following,
 * Clique Connection (chosen; up to 25 again from 20270128700000, Following has no limit) and Active Supporter (meaningful
 * activity in the last 28 days). Mute hides a creator from Home only.
 * No paid Support option is offered to members (SP-PRODUCT-007).
 */

/** A followed creator, with the relationship details when the database has them. */
type Row = FollowedCreator & Partial<Pick<Relationship, 'activeSupporter' | 'muted' | 'supportChoice'>>


/** Relationship management: your Clique and everyone you follow, with mute. */
export function CliquePage() {
  const api = useAppApi()
  const [rows, setRows] = useState<Row[] | undefined>(undefined)
  const [withDetails, setWithDetails] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [status, setStatus] = useState('')
  const load = useCallback(async () => {
    try {
      const rel = await api.relationships()
      if (rel) {
        setRows(rel)
        setWithDetails(true)
      } else {
        setRows(await api.following())
        setWithDetails(false)
      }
      setError(null)
    } catch (e) {
      setError(e)
    }
  }, [api])
  useEffect(() => {
    void load()
  }, [load])
  const changed = useCallback(
    async (message: string) => {
      setStatus(message)
      await load()
    },
    [load],
  )
  const all = rows ?? []
  const inner = all.filter((f) => f.inMyClique)
  // SP-PRODUCT-004: the Clique holds up to `limit` creators (null: no limit on this database). Full means a new
  // creator replaces someone; members over the limit from before it keep everyone.
  const limit = useCliqueLimit()
  const full = Boolean(limit) && inner.length >= (limit as number)
  const [replacing, setReplacing] = useState<Row | null>(null)

  const subtitle = limit
    ? `The creators you choose to keep closest, from the people you follow. Up to ${limit}; follow as many as you like. Their unseen posts come first on Home.`
    : limit === null
      ? 'The creators you choose to keep closest, from the people you follow. Choose as many as you like. Their unseen posts come first on Home.'
      : 'The creators you choose to keep closest, from the people you follow. Their unseen posts come first on Home.'
  // v8 redesign (design_v3): the v8 back bar ("Manage Clique"), the big title with today's words, the rows as one
  // grouped list and "Add to Clique" (the same Discover creators page as Home's Clique card). Every note, limit, row
  // action and sheet stays as it is (v8/other.css).
  const v8 = useDesignV3On()
  const page = (
    <>
      {v8 ? (
        <>
          <V8BackBar parent="/app/settings" title="Manage Clique" testId="v8-clique-bar" />
          <V8BigTitle title="Your Clique" sub={subtitle} />
        </>
      ) : (
        <PageHeader title="Your Clique" subtitle={subtitle} />
      )}
      <p aria-live="polite" data-testid="clique-status" className="sr-only">
        {status}
      </p>
      {/* SP-PRODUCT-005E (guide_v2): what a Clique earns, once. */}
      <CliqueFirstUseTip />
      {rows === undefined && error === null && <p className="text-sm text-ink-600">Loading your Clique…</p>}
      {error !== null && <ErrorNote error={error} />}
      {rows && (
        <>
          <section aria-labelledby="my-clique-title">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 id="my-clique-title" className="font-display text-lg font-bold text-ink-900">
                My Clique
              </h2>
              <span className="text-sm font-semibold tabular-nums text-ink-500" data-testid="clique-capacity">
                {capacityLabel(inner.length, limit)}
              </span>
            </div>
            {limit ? <CliqueEarningNote limit={limit} count={inner.length} /> : null}
            {inner.length === 0 ? (
              <EmptyState
                icon={<Users className="h-7 w-7" />}
                title="Nobody in your Clique yet"
                body={all.length === 0 ? 'Follow people first, then choose who belongs in your Clique.' : 'Add creators from Following below. You can change them at any time.'}
                action={
                  all.length === 0 ? (
                    <Link to="/app/discover" className={buttonClass('primary')}>
                      Discover people
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <>
                <p className="mb-3 text-sm text-ink-600">Removing someone from your Clique keeps them in Following.</p>
                <ul className="space-y-2">
                  {inner.map((f) => (
                    <li key={f.id}>
                      <RelationshipRow creator={f} withDetails={withDetails} onChange={changed} />
                    </li>
                  ))}
                </ul>
              </>
            )}
            {v8 && (
              <Link to={CLIQUE_ADD_PATH} className="v8o-block-btn" data-testid="v8-clique-add">
                <Plus className="size-5" aria-hidden="true" /> Add to Clique
              </Link>
            )}
          </section>
          {all.length > 0 && (
            <section aria-labelledby="following-title" className="mt-8">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h2 id="following-title" className="font-display text-lg font-bold text-ink-900">
                  Following
                </h2>
                <span className="text-sm font-semibold tabular-nums text-ink-500">
                  {all.length} {all.length === 1 ? 'creator' : 'creators'}
                </span>
              </div>
              <p className="mb-3 text-sm text-ink-600">
                Everyone you follow. Unfollowing also removes someone from your Clique.
                {withDetails ? ' Muting hides their posts from your Home and keeps the follow.' : ''}
              </p>
              {full && (
                <p className="mb-3 text-sm text-ink-600" data-testid="clique-full-note">
                  Your Clique is full. Joining someone new replaces someone in it, and they stay in Following.
                </p>
              )}
              <ul className="space-y-2">
                {all.map((f) => (
                  <li key={f.id}>
                    <RelationshipRow creator={f} withDetails={withDetails} onChange={changed} following cliqueFull={full} onReplace={() => setReplacing(f)} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {replacing && (
            <ReplaceSheet
              adding={replacing}
              members={inner}
              onClose={() => setReplacing(null)}
              onReplaced={(out, from) =>
                changed(
                  `${replacing.displayName} replaced ${out.displayName} in your Clique. You still follow ${out.displayName}.` +
                    (from ? ` ${replacing.displayName} can start earning Connection Points when your next Clique slot opens on ${from}.` : ''),
                )
              }
            />
          )}
        </>
      )}
    </>
  )
  return v8 ? (
    <div className="v8o-clique" data-v8-page="clique">
      {page}
    </div>
  ) : (
    page
  )
}

/** The stage chips for one relationship. */
function StageChips({ creator }: { creator: Row }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {creator.inMyClique && (
        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-spark-100 px-2 text-caption font-semibold text-spark-700">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Clique Connection
        </span>
      )}
      {creator.activeSupporter && (
        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-sp-secondary-tint px-2 text-caption font-semibold text-sp-secondary-text">
          <HandHeart className="h-3.5 w-3.5" aria-hidden="true" /> Active Supporter
        </span>
      )}
      {creator.muted && (
        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-ink-100 px-2 text-caption font-semibold text-ink-700">
          <BellOff className="h-3.5 w-3.5" aria-hidden="true" /> Muted on Home
        </span>
      )}
    </span>
  )
}

function RelationshipRow({
  creator,
  withDetails,
  onChange,
  following = false,
  cliqueFull = false,
  onReplace,
}: {
  creator: Row
  withDetails: boolean
  onChange: (message: string) => Promise<void>
  following?: boolean
  /** The Clique is at its limit: Join Clique opens the replace sheet instead of adding. */
  cliqueFull?: boolean
  onReplace?: () => void
}) {
  const api = useAppApi()
  const official = useIsOfficial(creator.id)
  const v2 = useDesignV2On()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const name = creator.displayName
  // SP-PRODUCT-004: removing someone from the Clique is confirmed in view.
  const [confirmClique, setConfirmClique] = useState(false)
  async function run(action: () => Promise<void>, message: string) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await action()
      await onChange(message)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  async function join() {
    if (cliqueFull && onReplace) return onReplace()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await api.cliqueAdd(creator.id)
      await onChange(`${name} was added to your Clique.`)
    } catch (e) {
      // Full on the server (say another device added someone): offer the replacement instead of an error.
      if (isCliqueFull(e) && onReplace) onReplace()
      else setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <MemberAvatarLink member={creator} size={40} />
          <div className="min-w-0 leading-tight">
            <MemberLink member={creator} />
            <p className="truncate text-meta text-ink-500">
              <MemberUsername member={creator} /> ·{' '}
              {creator.inMyClique && creator.cliqueAddedAt && v2 && cliqueSinceLabel(creator.cliqueAddedAt) ? (
                // SP-PRODUCT-004 (design_v2): the My Clique concept's wording, "In your Clique since March".
                <span data-testid="clique-since">{cliqueSinceLabel(creator.cliqueAddedAt)}</span>
              ) : creator.inMyClique && creator.cliqueAddedAt ? (
                <>
                  in your Clique since <When iso={creator.cliqueAddedAt} />
                </>
              ) : (
                <>
                  following since <When iso={creator.followedAt} />
                </>
              )}
            </p>
            {withDetails && (
              <div className="mt-1.5">
                <StageChips creator={creator} />
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!following ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmClique(true)}
              className={buttonClass('secondary', 'sm')}
            >
              Remove from Clique
              <span className="sr-only">{` (${name}, you keep following them)`}</span>
            </button>
          ) : null}
          <ConfirmSheet
            open={confirmClique}
            title={`Remove ${name} from your Clique?`}
            description={`You'll still follow ${name}. You can add them back at any time.`}
            confirmLabel="Remove from Clique"
            busyLabel="Removing…"
            onConfirm={() => run(() => api.cliqueRemove(creator.id), `${name} was removed from your Clique. You still follow them.`)}
            onClose={() => setConfirmClique(false)}
            testId="remove-clique"
          />
          {following && (
            <>
              {official ? null : creator.inMyClique ? (
                <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-brand-50 px-3 text-sm font-semibold text-brand-700">
                  <Users className="h-4 w-4" aria-hidden="true" /> Clique
                </span>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void join()}
                  className={buttonClass('secondary', 'sm')}
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" /> Join Clique
                  <span className="sr-only">{cliqueFull ? ` (${name}; your Clique is full, so you choose who they replace)` : ` (${name})`}</span>
                </button>
              )}
              {withDetails &&
                (creator.muted ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(() => api.unmute(creator.id), `${name}'s posts are back on your Home.`)}
                    className={buttonClass('ghost', 'sm')}
                  >
                    Unmute<span className="sr-only">{` ${name}`}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(() => api.mute(creator.id), `${name} is muted. Their posts won't show on your Home, and you still follow them.`)}
                    className={buttonClass('ghost', 'sm')}
                  >
                    Mute
                    <span className="sr-only">{` ${name} on your Home (you keep following them)`}</span>
                  </button>
                ))}
              <button type="button" disabled={busy} onClick={() => run(() => api.unfollow(creator.id), `You unfollowed ${name}.`)} className={buttonClass('ghost', 'sm')}>
                Unfollow
                <span className="sr-only">{creator.inMyClique ? ` ${name} (also removes them from your Clique)` : ` ${name}`}</span>
              </button>
            </>
          )}
        </div>
      </div>
      {error !== null && <ErrorNote error={error} />}
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Support Intent: the labelled button and the non-binding sheet.

/**
 * SP-PRODUCT-003 v3.1 Package A (repost_mutes on): "Mute reposts" on a member's profile menu. Their reposts then
 * introduce nothing on the member's Home; their own posts, the follow and the Clique are unaffected. Unmuting is always
 * offered once muted, even if the switch is later turned off. Nothing shows before the database has it.
 */
export function RepostMuteButton({ member }: { member: { id: string; displayName: string } }) {
  const api = useAppApi()
  const on = useFeatures().repostMutes === true
  const [muted, setMuted] = useState<boolean | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let live = true
    if (!api.repostsMuted) {
      setMuted(null)
      return
    }
    api.repostsMuted(member.id).then(
      (m) => live && setMuted(m),
      () => live && setMuted(null),
    )
    return () => {
      live = false
    }
  }, [api, member.id])
  if (muted === undefined || muted === null || (!on && !muted)) return null
  const first = member.displayName.split(/\s+/)[0] || member.displayName
  async function toggle() {
    setBusy(true)
    setError(null)
    try {
      if (muted) {
        await api.unmuteReposts?.(member.id)
        setMuted(false)
        setNote(`${first}'s reposts can show on your Home again.`)
      } else {
        await api.muteReposts?.(member.id)
        setMuted(true)
        setNote(`You won't see ${first}'s reposts on Home. Their own posts still show.`)
      }
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid gap-1">
      <button type="button" disabled={busy} onClick={() => void toggle()} className={buttonClass('ghost', 'sm')} data-testid="repost-mute-button">
        {muted ? 'Unmute reposts' : 'Mute reposts'}
        <span className="sr-only">{` from ${member.displayName}`}</span>
      </button>
      <div aria-live="polite" className="text-caption text-ink-600" data-testid="repost-mute-note">
        {note}
      </div>
      {error !== null && <ErrorNote error={error} />}
    </div>
  )
}

// SP-PRODUCT-007 (founder, Dec 23): the profile's paid Support option (Support Intent, then Package A's membership
// interest, which asked for a monthly amount) was removed from the member experience. Support is now the
// nonfinancial Support sheet (supportCreator.tsx). Intentions recorded earlier stay in the database untouched; the
// data layer (api.ts) keeps its reads and writes, and no member screen offers them.

// ---------------------------------------------------------------------------
// Relationship intelligence for the member as a creator: What happened, What
// it means, What to do next (SP-DESIGN-002 section 9.5).

const SOURCE_LABEL: Record<string, string> = {
  profile: 'your profile',
  discover: 'Discover',
  post: 'your posts',
  catch_up: 'catch-up',
  suggestion: 'Home suggestions',
  comment: 'conversations',
  other: 'elsewhere',
  unknown: 'before sources were recorded',
}

export function audienceStory(a: Audience): {
  happened: string
  means: string
  next: string
} {
  const change = a.newFollowers7d - a.newFollowersPrev7d
  // Suppressed again here so no audience read, whatever its source, names a channel for fewer than the minimum.
  const topSource = Object.entries(suppressFollowSources(a.followSources, followSourceMinimum(a.followSourceMinimum))).sort((x, y) => y[1] - x[1])[0]
  const happened =
    a.newFollowers7d > 0
      ? `${a.newFollowers7d} new ${a.newFollowers7d === 1 ? 'follower' : 'followers'} this week${change > 0 ? `, ${change} more than last week` : change < 0 ? `, ${-change} fewer than last week` : ''}.`
      : a.followerCount > 0
        ? `No new followers this week. ${a.followerCount} ${a.followerCount === 1 ? 'person follows' : 'people follow'} you.`
        : 'Nobody follows you yet.'
  const means =
    a.activeSupporterCount > 0
      ? `${a.activeSupporterCount} of your followers ${a.activeSupporterCount === 1 ? 'is an Active Supporter' : 'are Active Supporters'}: they took part in your posts in the last 28 days.${topSource ? ` Most new followers found you through ${SOURCE_LABEL[topSource[0]] ?? topSource[0]}.` : ''}`
      : a.followerCount > 0
        ? 'None of your followers has joined a conversation on your posts in the last 28 days yet.'
        : 'People can follow you from your profile, your posts and Discover.'
  const next =
    a.posts28d === 0
      ? 'Share your first post this week so your followers have something to respond to.'
      : a.activeSupporterCount === 0 && a.followerCount > 0
        ? 'Ask your followers a question in your next post: replies are how Active Supporters start.'
        : 'Reply to the comments on your latest post to keep your Active Supporters close.'
  return { happened, means, next }
}
