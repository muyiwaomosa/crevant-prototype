import { useEffect, useId, useState } from 'react'
import { Sheet, buttonClass } from '../components/ui'
import { ErrorNote, MemberAvatar } from './components'
import { useAppApi } from './AppApiContext'
import { useEarningRules } from './earningRules'
import { dayMonth } from './loyaltyCopy'
import { AppApiError, type MemberSummary } from './api'

/**
 * SP-PRODUCT-004 (founder decision, Dec 15): My Clique holds at most 25 creators again (20270128700000); Following
 * stays unlimited. The database enforces it (clique_full) and answers the limit through app_clique_limit; where that
 * function is missing (member Production before the migration) the app shows no limit, exactly as before.
 *
 * When the Clique is full, joining opens a replacement sheet: the member picks who to swap out, and
 * app_clique_replace does both in one step. The creator swapped out stays in Following. Members who had more than 25
 * before the limit keep every one of them; they can still replace, but can't add until they are below 25.
 */

/** The limit, null where the server has none (no limit shown), undefined while loading. */
export function useCliqueLimit(): number | null | undefined {
  const api = useAppApi()
  const [limit, setLimit] = useState<number | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    if (!api.cliqueLimit) {
      setLimit(null)
      return
    }
    api.cliqueLimit().then(
      (n) => live && setLimit(n),
      () => live && setLimit(null),
    )
    return () => {
      live = false
    }
  }, [api])
  return limit
}

/** The database refused an add because the Clique is full. */
export const isCliqueFull = (e: unknown) => e instanceof AppApiError && e.code === 'clique_full'

/** "12 of 25 in your Clique"; with no limit, as before. */
export function capacityLabel(count: number, limit: number | null | undefined): string {
  return limit ? `${count} of ${limit} in your Clique` : `${count} in your Clique`
}

const days = (hours: number) => {
  const d = hours / 24
  return Number.isInteger(d) ? `${d} day${d === 1 ? '' : 's'}` : `${hours} hours`
}

/**
 * Membership and earning are different things: the limit decides who can be in My Clique; the earning rules (the
 * loyalty engine's, unchanged) decide who earns and when. The figures come from the server's rules when it has them.
 */
export function CliqueEarningNote({ limit, count }: { limit: number; count: number }) {
  const rules = useEarningRules()
  // Only the engine's own figures, and only while Clique earning is on: otherwise the Clique doesn't affect earning.
  const l = rules?.cliqueLoyalty ? rules.loyalty : null
  return (
    <div className="mb-3 grid gap-1.5 rounded-card bg-ink-50 px-3.5 py-3 text-sm text-ink-700" data-testid="clique-earning-note">
      <p>My Clique is up to {limit} creators you choose to keep closest. Following has no limit.</p>
      <p>
        Being in your Clique and earning Connection Points are separate. Earning follows the rules and eligibility checks
        in My Split, and adding someone doesn&apos;t guarantee points.
        {l?.maxEarningCreators ? ` Up to ${l.maxEarningCreators} Clique creators earn at a time.` : ''}
        {l?.replacementCooldownHours
          ? ` When you remove or replace someone, their earning slot cools down for ${days(l.replacementCooldownHours)}, so a creator you add then can take up to that long to start earning.`
          : ''}
      </p>
      {count > limit && (
        <p className="font-semibold text-ink-900" data-testid="clique-over-limit">
          You have {count} from before the limit and you keep them all. To add someone new, replace someone or go below {limit}.
        </p>
      )}
    </div>
  )
}

/**
 * The disclosure shown before a replacement is confirmed, from the engine's own rules: the replacement cooldown
 * (sim.loyalty_slot, replacement_cooldown_hours) while Clique earning is on, and the earning limit for a Clique that is
 * still above it from before the limit. Without those rules it says only what is always true.
 */
export function replaceDisclosure(
  leaving: string,
  joining: string,
  rules: ReturnType<typeof useEarningRules>,
  cliqueSize: number,
): string {
  const keep = `You'll continue following ${leaving}, but they'll leave your Clique.`
  const l = rules?.cliqueLoyalty ? rules.loyalty : null
  if (!l?.replacementCooldownHours) return `${keep} ${joining} may not be eligible for Connection Points right away.`
  let text = `${keep} ${joining} may take up to ${days(l.replacementCooldownHours)} to become eligible for Connection Points.`
  if (l.maxEarningCreators && cliqueSize > l.maxEarningCreators)
    text += ` Only your earliest ${l.maxEarningCreators} Clique creators earn at a time, so ${joining} may wait longer while your Clique has more than ${l.maxEarningCreators}.`
  return text
}

/** Choose who a new creator replaces. Nothing changes until Replace; on any failure nothing changes. */
export function ReplaceSheet({
  adding,
  members,
  onClose,
  onReplaced,
}: {
  adding: { id: string; displayName: string }
  /** The current Clique; loaded here when not given (the profile button). */
  members?: MemberSummary[]
  onClose: () => void
  /** eligibleFrom: the server's own date the new creator's slot opens, when it reports one after the swap. */
  onReplaced: (removed: MemberSummary, eligibleFrom: string | null) => Promise<void>
}) {
  const api = useAppApi()
  const rules = useEarningRules()
  const [chosen, setChosen] = useState<string | null>(null)
  // Two steps: choose who leaves, then confirm with the earning disclosure in view (founder decision, Dec 15).
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const legend = useId()
  const [fetched, setFetched] = useState<MemberSummary[] | undefined>(undefined)
  const loaded = members ?? fetched
  const given = members !== undefined
  useEffect(() => {
    if (given) return
    let live = true
    api.following().then(
      (all) => live && setFetched(all.filter((f) => f.inMyClique)),
      (e) => live && setError(e),
    )
    return () => {
      live = false
    }
  }, [api, given])
  async function replace() {
    const out = loaded?.find((m) => m.id === chosen)
    if (!out || busy) return
    setBusy(true)
    setError(null)
    try {
      await api.cliqueReplace(out.id, adding.id)
      await onReplaced(out, await eligibleFrom(adding.id))
      onClose()
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  /** After the swap: the date the server reports for the new creator's slot, only when it is not earning yet. */
  async function eligibleFrom(id: string): Promise<string | null> {
    try {
      const summary = await api.loyaltySummary?.()
      const c = summary?.creators.find((x) => x.creator === id)
      return c && !c.earning && c.nextSlotAt ? dayMonth(c.nextSlotAt) : null
    } catch {
      return null // the swap succeeded; the date is only extra detail
    }
  }
  const out = loaded?.find((m) => m.id === chosen) ?? null
  if (confirming && out)
    return (
      <Sheet
        open
        onClose={onClose}
        title="Replace this creator?"
        testId="clique-replace"
        footer={
          <div className="grid gap-2">
            {error !== null && <ErrorNote error={error} />}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={buttonClass('secondary')} disabled={busy} onClick={onClose} data-testid="clique-replace-cancel">
                Cancel
              </button>
              <button type="button" className={buttonClass('primary')} disabled={busy} onClick={() => void replace()} data-testid="clique-replace-confirm">
                {busy ? 'Replacing…' : 'Confirm replacement'}
              </button>
            </div>
          </div>
        }
      >
        <p className="text-ink-700" data-testid="clique-replace-disclosure">
          {replaceDisclosure(out.displayName, adding.displayName, rules, (loaded?.length ?? 0))}
        </p>
      </Sheet>
    )
  return (
    <Sheet
      open
      onClose={onClose}
      title="Your Clique is full"
      description={`Choose who ${adding.displayName} replaces. They stay in Following.`}
      testId="clique-replace"
      footer={
        <div className="grid gap-2">
          {error !== null && <ErrorNote error={error} />}
          <button type="button" className={buttonClass('primary')} disabled={!chosen} onClick={() => setConfirming(true)} data-testid="clique-replace-next">
            Continue
          </button>
        </div>
      }
    >
      <fieldset className="grid gap-1.5">
        <legend id={legend} className="mb-1 text-sm text-ink-600">
          In your Clique
        </legend>
        {loaded === undefined && error === null && <p className="text-sm text-ink-600">Loading your Clique…</p>}
        {loaded?.map((m) => (
          <label key={m.id} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-2 hover:bg-ink-50" data-testid="clique-replace-option">
            <input type="radio" name="clique-replace" value={m.id} checked={chosen === m.id} onChange={() => setChosen(m.id)} className="size-4" />
            <MemberAvatar member={m} size={32} />
            <span className="font-semibold text-ink-900">{m.displayName}</span>
          </label>
        ))}
      </fieldset>
    </Sheet>
  )
}
