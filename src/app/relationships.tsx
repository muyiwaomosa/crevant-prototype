import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { CliqueFirstUseTip } from './guideV2'
import { Link } from 'react-router-dom'
import { BellOff, HandHeart, ShieldCheck, Sparkles, Users } from 'lucide-react'
import { Card, EmptyState, Modal, PageHeader, buttonClass } from '../components/ui'
import { ConfirmSheet } from './confirm'
import { Message } from '../public/auth/AuthUi'
import { MEMBERSHIP_MAX_DOLLARS, MEMBERSHIP_PRESETS, SUPPORT_CHOICES, supportAmount, supportLabel, type Audience, type FollowedCreator, type Relationship, type SupportChoice, type SupportInterestStep } from './api'
import { useAppApi } from './AppApiContext'
import { ErrorNote, MemberAvatarLink, MemberLink, MemberUsername, When } from './components'
import { useIsOfficial } from './officialContext'
import { useFeatures } from './onboarding'
import { useDesignV2On } from './designV2'
import { cliqueSinceLabel } from './cliqueSince'
import { followSourceMinimum, suppressFollowSources } from './privacyThresholds'
import { CliqueEarningNote, ReplaceSheet, capacityLabel, isCliqueFull, useCliqueLimit } from './cliqueLimit'

/**
 * Relationships and Home (IP-2, SP-DESIGN-002). Three stages: Following,
 * Clique Connection (chosen; up to 25 again from 20270128700000, Following has no limit) and Active Supporter (meaningful
 * activity in the last 28 days). Mute hides a creator from Home only.
 * Support Intent is non-binding: nothing is charged, now or later.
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

  return (
    <>
      <PageHeader
        title="Your Clique"
        subtitle={
          limit
            ? `The creators you choose to keep closest, from the people you follow. Up to ${limit}; follow as many as you like. Their unseen posts come first on Home.`
            : limit === null
              ? 'The creators you choose to keep closest, from the people you follow. Choose as many as you like. Their unseen posts come first on Home.'
              : 'The creators you choose to keep closest, from the people you follow. Their unseen posts come first on Home.'
        }
      />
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

export function SupportButton({ creator, size = 'md' }: { creator: { id: string; displayName: string }; size?: 'sm' | 'md' }) {
  const api = useAppApi()
  // Never for the official Splitpost account: no Support Intent (refused by the server too).
  const official = useIsOfficial(creator.id)
  // SP-PRODUCT-003 v3.1 Package A: the membership interest options while membership_interest is on.
  const membership = useFeatures().membershipInterest === true
  const [open, setOpen] = useState(false)
  // undefined: not available on this database (the button is hidden).
  const [current, setCurrent] = useState<SupportChoice | null | undefined>(undefined)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    let live = true
    api.supportIntent(creator.id).then(
      (c) => live && (setCurrent(c), setLoaded(true)),
      () => live && (setCurrent(undefined), setLoaded(true)),
    )
    return () => {
      live = false
    }
  }, [api, creator.id])
  if (official || !loaded || current === undefined) return null
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className={buttonClass('secondary', size)} data-testid="support-button">
        <HandHeart className="h-4 w-4 text-brand-700" aria-hidden="true" /> Support
        <span className="sr-only">{` ${creator.displayName}${current ? ` (you said ${supportLabel(current)})` : ''}`}</span>
      </button>
      {membership ? (
        <MembershipInterestSheet open={open} creator={creator} current={current} onClose={() => setOpen(false)} onSaved={setCurrent} />
      ) : (
        <SupportSheet open={open} creator={creator} current={current} onClose={() => setOpen(false)} onSaved={setCurrent} />
      )}
    </>
  )
}

function SupportSheet({
  open,
  creator,
  current,
  onClose,
  onSaved,
}: {
  open: boolean
  creator: { id: string; displayName: string }
  current: SupportChoice | null
  onClose: () => void
  onSaved: (c: SupportChoice | null) => void
}) {
  const api = useAppApi()
  const [choice, setChoice] = useState<SupportChoice | null>(current)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const groupId = useId()
  useEffect(() => {
    // Reset only when the sheet opens: saving changes `current`, and the
    // confirmation must stay on screen after that.
    if (open) {
      setChoice(current)
      setError(null)
      setSaved(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const first = creator.displayName.split(/\s+/)[0] || creator.displayName
  async function save(next: SupportChoice | 'withdrawn') {
    setBusy(true)
    setError(null)
    try {
      await api.recordSupportIntent(creator.id, next)
      onSaved(next === 'withdrawn' ? null : next)
      setSaved(next === 'withdrawn' ? 'Your support intent was withdrawn.' : `Recorded: ${supportLabel(next)}. Thank you for telling ${first}.`)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={`Show ${first} you'd support their work`}>
      <div className="space-y-4" data-testid="support-sheet">
        <p className="text-body text-ink-700" id={groupId}>
          How much would you be willing to support {first}'s work?
        </p>
        <div role="radiogroup" aria-labelledby={groupId} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {SUPPORT_CHOICES.map((c) => (
            <label
              key={c.value}
              className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 text-body font-semibold ${
                choice === c.value ? 'border-brand-600 text-brand-700 ring-1 ring-brand-600' : 'border-ink-200 text-ink-900'
              }`}
            >
              <input
                type="radio"
                name={`support-${creator.id}`}
                value={c.value}
                checked={choice === c.value}
                onChange={() => setChoice(c.value)}
                className="h-4 w-4 accent-brand-600"
              />
              {c.label}
            </label>
          ))}
        </div>
        <p className="flex items-start gap-2 rounded-2xl bg-sp-secondary-tint px-4 py-3 text-body text-sp-secondary-text" data-testid="support-disclosure">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Non-binding.</strong> Nothing is charged, now or later. This tells {first} and Splitpost what people would be willing to support.
          </span>
        </p>
        <div aria-live="polite">{saved && <Message tone="success">{saved}</Message>}</div>
        {error !== null && <ErrorNote error={error} />}
        <div className="flex flex-col gap-2">
          <button type="button" disabled={busy || !choice} onClick={() => choice && save(choice)} className={buttonClass('primary', 'lg')}>
            {busy ? 'Saving…' : 'Record my support intent'}
          </button>
          {current && (
            <button type="button" disabled={busy} onClick={() => save('withdrawn')} className={buttonClass('ghost', 'sm')}>
              Withdraw my support intent
            </button>
          )}
          <button type="button" onClick={onClose} className={buttonClass('ghost', 'sm')}>
            {saved ? 'Done' : 'Not now'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * SP-PRODUCT-003 v3.1 Package A (membership_interest on): $5, $10, $15, $25 or a custom whole-dollar amount a month, or
 * not sure yet, then a confirmation step. Still a non-binding Support Intent: nothing is charged, no payment is taken
 * and nothing here is a subscription. Each step is counted (opened, amount_selected, confirmed, cancelled), never
 * the amount itself.
 */
function MembershipInterestSheet({
  open,
  creator,
  current,
  onClose,
  onSaved,
}: {
  open: boolean
  creator: { id: string; displayName: string }
  current: SupportChoice | null
  onClose: () => void
  onSaved: (c: SupportChoice | null) => void
}) {
  const api = useAppApi()
  const presetOf = (c: SupportChoice | null) => {
    const n = supportAmount(c)
    return n !== null && (MEMBERSHIP_PRESETS as readonly number[]).includes(n) ? c : c === 'not_sure' ? 'not_sure' : c ? 'custom' : null
  }
  const [pick, setPick] = useState<string | null>(presetOf(current))
  const [custom, setCustom] = useState<string>(() => {
    const n = supportAmount(current)
    return n !== null && !(MEMBERSHIP_PRESETS as readonly number[]).includes(n) ? String(n) : ''
  })
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const selectedOnce = useRef(false)
  const done = useRef(false)
  const groupId = useId()
  const customId = useId()
  const step = (s: SupportInterestStep) => void api.recordSupportInterestStep?.(creator.id, s)
  useEffect(() => {
    if (open) {
      setPick(presetOf(current))
      setConfirming(false)
      setError(null)
      setSaved(null)
      selectedOnce.current = false
      done.current = false
      step('opened')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const first = creator.displayName.split(/\s+/)[0] || creator.displayName
  const customDollars = /^[1-9][0-9]{0,2}$/.test(custom.trim()) ? Number(custom.trim()) : null
  const customValid = customDollars !== null && customDollars <= MEMBERSHIP_MAX_DOLLARS
  const choice: SupportChoice | null =
    pick === 'custom' ? (customValid ? (`usd_${customDollars}` as SupportChoice) : null) : (pick as SupportChoice | null)
  function choose(v: string) {
    setPick(v)
    setSaved(null)
    if (!selectedOnce.current) {
      selectedOnce.current = true
      step('amount_selected')
    }
  }
  function close() {
    if (!done.current) step('cancelled')
    onClose()
  }
  async function save(next: SupportChoice | 'withdrawn') {
    setBusy(true)
    setError(null)
    try {
      await api.recordSupportIntent(creator.id, next)
      if (next !== 'withdrawn') step('confirmed')
      done.current = true
      onSaved(next === 'withdrawn' ? null : next)
      setConfirming(false)
      setSaved(
        next === 'withdrawn'
          ? 'Your membership interest was withdrawn.'
          : next === 'not_sure'
            ? `Recorded: not sure yet. Thank you for telling ${first}.`
            : `Recorded: interested in ${supportLabel(next)}. Thank you for telling ${first}.`,
      )
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const options: Array<{ value: string; label: string }> = [
    ...MEMBERSHIP_PRESETS.map((n) => ({ value: `usd_${n}`, label: `$${n} a month` })),
    { value: 'custom', label: 'Another amount' },
    { value: 'not_sure', label: 'Not sure yet' },
  ]
  return (
    <Modal open={open} onClose={close} title={`Would you join ${first}'s membership?`}>
      <div className="space-y-4" data-testid="membership-interest-sheet">
        {!confirming ? (
          <>
            <p className="text-body text-ink-700" id={groupId}>
              If {first} offered a monthly membership, how much would you be willing to pay?
            </p>
            <div role="radiogroup" aria-labelledby={groupId} className="grid grid-cols-2 gap-2">
              {options.map((c) => (
                <label
                  key={c.value}
                  className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 text-body font-semibold ${
                    pick === c.value ? 'border-brand-600 text-brand-700 ring-1 ring-brand-600' : 'border-ink-200 text-ink-900'
                  }`}
                  data-testid={`membership-option-${c.value}`}
                >
                  <input
                    type="radio"
                    name={`membership-${creator.id}`}
                    value={c.value}
                    checked={pick === c.value}
                    onChange={() => choose(c.value)}
                    className="h-4 w-4 accent-brand-600"
                  />
                  {c.label}
                </label>
              ))}
            </div>
            {pick === 'custom' && (
              <div className="grid gap-1">
                <label htmlFor={customId} className="text-meta font-semibold text-ink-900">
                  Monthly amount in whole dollars
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-body font-bold text-ink-700" aria-hidden="true">
                    $
                  </span>
                  <input
                    id={customId}
                    inputMode="numeric"
                    autoComplete="off"
                    value={custom}
                    onChange={(e) => setCustom(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
                    className="w-28 rounded-xl border border-ink-200 px-3 py-2 text-body tabular-nums"
                    data-testid="membership-custom-amount"
                    aria-describedby={`${customId}-hint`}
                  />
                </div>
                <p id={`${customId}-hint`} className={`text-caption ${custom && !customValid ? 'text-red-700' : 'text-ink-500'}`}>
                  {custom && !customValid ? `Enter a whole-dollar amount from $1 to $${MEMBERSHIP_MAX_DOLLARS}.` : `From $1 to $${MEMBERSHIP_MAX_DOLLARS}.`}
                </p>
              </div>
            )}
          </>
        ) : (
          <div className="grid gap-2 rounded-2xl border border-ink-200 px-4 py-3" data-testid="membership-confirm">
            <p className="text-body font-semibold text-ink-900">
              {choice === 'not_sure'
                ? `You're telling ${first} you might join, but you're not sure how much yet.`
                : `You're telling ${first} you'd be interested in a ${supportLabel(choice as SupportChoice)} membership.`}
            </p>
            <p className="text-sm text-ink-700">You can change or withdraw this at any time.</p>
          </div>
        )}
        <p className="flex items-start gap-2 rounded-2xl bg-sp-secondary-tint px-4 py-3 text-body text-sp-secondary-text" data-testid="membership-disclosure">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Interest only.</strong> Memberships aren't available yet. Nothing is charged, now or later, and this isn't a subscription. It
            helps {first} and Splitpost understand what members would value.
          </span>
        </p>
        <div aria-live="polite">{saved && <Message tone="success">{saved}</Message>}</div>
        {error !== null && <ErrorNote error={error} />}
        <div className="flex flex-col gap-2">
          {!confirming ? (
            <button
              type="button"
              disabled={busy || !choice}
              onClick={() => setConfirming(true)}
              className={buttonClass('primary', 'lg')}
              data-testid="membership-continue"
            >
              Continue
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy || !choice}
                onClick={() => choice && save(choice)}
                className={buttonClass('primary', 'lg')}
                data-testid="membership-confirm-button"
              >
                {busy ? 'Saving…' : 'Confirm my interest'}
              </button>
              <button type="button" disabled={busy} onClick={() => setConfirming(false)} className={buttonClass('ghost', 'sm')}>
                Back
              </button>
            </>
          )}
          {current && !confirming && (
            <button type="button" disabled={busy} onClick={() => save('withdrawn')} className={buttonClass('ghost', 'sm')}>
              Withdraw my interest
            </button>
          )}
          <button type="button" onClick={close} className={buttonClass('ghost', 'sm')}>
            {saved ? 'Done' : 'Not now'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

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
