// SP-PRODUCT-005A (founder-approved matrix rows A12, A14, A15; migration 20270129700000): the founder's progress
// funnels, the explicit shortlist and controlled invitation waves, inside Control Center's waitlist panel. Founder only
// (the panel is reached only by the founder, and every call is a founder-only database function). Nothing here
// selects anyone: the founder shortlists, places and invites by hand, and a wave is invited only when they confirm it.
// Role is segmentation only: the cohort says which group an applicant is counted in, never what Splitpost they get.
import { useState } from 'react'
import { buttonClass } from '../components/ui'
import type { WaitlistApplicant, WaitlistInvitationCounts, WaitlistWave, WaitlistWaveAction, WaitlistWaves } from './api'
import {
  CREATOR_TARGET,
  MEMBERS_PER_CREATOR,
  WAVE_ACTION_LABELS,
  draftWave,
  progressFunnels,
  shortlistGroups,
  waveOf,
  type ProgressStep,
  type ReviewApplicant,
  type WaitlistRecruitment,
} from './waitlistRecruitment'

const control = 'mt-1 block min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-base text-ink-900'
const when = (s: string | null) => (s ? new Date(s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '')

/** A labelled share bar (readable without colour: the numbers are text). */
function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  const share = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0
  return (
    <span aria-hidden="true" title={label} className="mt-1 block h-1.5 rounded-full bg-ink-100">
      <span className="block h-1.5 rounded-full bg-brand-600" style={{ width: `${share}%` }} />
    </span>
  )
}

function Funnel({ title, steps, testId }: { title: string; steps: ProgressStep[]; testId: string }) {
  const top = Math.max(1, ...steps.map((s) => s.value))
  return (
    <section className="rounded-xl bg-paper px-3 py-2" data-testid={testId} aria-label={title}>
      <h5 className="text-caption font-semibold text-ink-700">{title}</h5>
      <ol className="mt-1 space-y-1.5">
        {steps.map((s) => (
          <li key={s.label} className="text-caption text-ink-800">
            <span className="flex justify-between gap-2">
              <span>{s.label}</span>
              <span className="shrink-0 tabular-nums font-semibold">
                {s.value}
                {s.of !== null && <span className="font-normal text-ink-600"> · {s.of}%</span>}
              </span>
            </span>
            <Bar value={s.value} max={top} label={`${s.label}: ${s.value}`} />
          </li>
        ))}
      </ol>
    </section>
  )
}

/** A12: verification status, qualification and invitation progress, side by side. */
export function ProgressFunnels({ recruitment, waves, invitations }: { recruitment: WaitlistRecruitment | null; waves: WaitlistWaves | null; invitations: WaitlistInvitationCounts }) {
  const f = progressFunnels(recruitment, waves, invitations.accepted, invitations.delivered)
  return (
    <div className="space-y-2" data-testid="waitlist-progress">
      <h3 className="pt-2 font-semibold text-ink-900">Progress</h3>
      <div className="grid gap-2 sm:grid-cols-3">
        {f.verification ? (
          <Funnel title="Verification" steps={f.verification} testId="progress-verification" />
        ) : (
          <section className="rounded-xl bg-paper px-3 py-2 text-caption text-ink-600" data-testid="progress-verification">
            <h5 className="font-semibold text-ink-700">Verification</h5>
            Not read yet. Use Read answers and counts.
          </section>
        )}
        <Funnel title="Qualification" steps={f.qualification} testId="progress-qualification" />
        <Funnel title="Invitation" steps={f.invitation} testId="progress-invitation" />
      </div>
    </div>
  )
}

type Act = (name: string, fn: () => Promise<unknown>) => Promise<void>
type WaveCall = (action: WaitlistWaveAction, waveId: string | null, ids?: string[] | null, value?: number | null) => Promise<unknown>

function ApplicantLine({ a, wave }: { a: ReviewApplicant; wave?: WaitlistWave }) {
  const tier = a.audienceSize && a.cohort === 'creator' ? (['under_1k', '1k_5k', '5k_10k'].includes(a.audienceSize) ? 'emerging' : 'established') : null
  return (
    <span className="min-w-0 flex-1">
      <span className="block break-all font-semibold text-ink-900">{a.email}</span>
      <span className="block text-meta text-ink-600">
        {[tier && `${tier} creator`, a.country, wave ? `Wave ${wave.number}${wave.status === 'draft' ? ' (being assembled)' : ''}` : 'Not in a wave'].filter(Boolean).join(' · ')}
      </span>
    </span>
  )
}

/** A14: the explicit shortlist, by cohort, with each applicant's wave. */
export function ShortlistView({ applicants, waves, busy, act, wave, decide }: {
  applicants: WaitlistApplicant[]
  waves: WaitlistWaves
  busy: string | null
  act: Act
  wave: WaveCall
  decide: (ids: string[]) => Promise<unknown>
}) {
  const [picked, setPicked] = useState<string[]>([])
  const groups = shortlistGroups(applicants, waves)
  const placed = waveOf(waves)
  const draft = draftWave(waves)
  const total = groups.reduce((s, g) => s + g.applicants.length, 0)
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const run = (name: string, fn: () => Promise<unknown>) => act(name, fn).then(() => setPicked([]))
  if (total === 0) {
    return (
      <p className="text-body text-ink-600" data-testid="waitlist-shortlist-empty">
        Nobody is shortlisted yet. In Review, select applicants and choose Shortlist.
      </p>
    )
  }
  return (
    <div className="space-y-3" data-testid="waitlist-shortlist">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy !== null || picked.length === 0 || !draft} onClick={() => void run('wave-add', () => wave('add', draft!.id, picked))} className={buttonClass('primary', 'sm')}>
          {draft ? `Add to wave ${draft.number} (${picked.length})` : 'Create a wave first (Waves)'}
        </button>
        <button type="button" disabled={busy !== null || picked.length === 0} onClick={() => void run('unshortlist', () => decide(picked))} className={buttonClass('ghost', 'sm')}>
          Back to review
        </button>
      </div>
      {groups.map((g) => (
        <section key={g.cohort} aria-label={g.label} data-testid={`shortlist-${g.cohort}`}>
          <h4 className="text-body font-semibold text-ink-800">
            {g.label} <span className="font-normal text-ink-600">· {g.applicants.length} shortlisted, {g.unplaced} not in a wave</span>
          </h4>
          {g.cohort === 'creator' && (
            <p className="text-caption text-ink-600">
              Aim {CREATOR_TARGET.min} to {CREATOR_TARGET.max} creators, balanced between emerging (under 10,000) and established (10,000 or more).
            </p>
          )}
          {g.applicants.length > 0 && (
            <ul className="mt-1 space-y-1.5">
              {g.applicants.map((a) => {
                const inWave = placed.get(a.waitlistId)
                return (
                  <li key={a.waitlistId} className="flex items-start gap-3 rounded-2xl bg-paper px-4 py-2.5">
                    <input
                      type="checkbox"
                      className="mt-1 h-5 w-5"
                      aria-label={`Select ${a.email}`}
                      disabled={!!inWave && inWave.status !== 'draft'}
                      checked={picked.includes(a.waitlistId)}
                      onChange={() => toggle(a.waitlistId)}
                    />
                    <ApplicantLine a={a} wave={inWave} />
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}

function WaveCard({ w, applicants, hardMax, busy, act, wave, send, maySend }: {
  w: WaitlistWave
  applicants: Map<string, WaitlistApplicant>
  hardMax: number
  busy: string | null
  act: Act
  wave: WaveCall
  send: () => Promise<unknown>
  maySend: boolean
}) {
  const [limit, setLimit] = useState(String(w.sizeLimit))
  const [picked, setPicked] = useState<string[]>([])
  const [confirming, setConfirming] = useState(false)
  const p = w.progress
  const members = w.memberIds.map((id) => applicants.get(id)).filter((a): a is WaitlistApplicant => !!a)
  const statusLabel = w.status === 'draft' ? 'Being assembled' : w.status === 'confirmed' ? `Invited ${when(w.confirmedAt)}` : `Cancelled ${when(w.cancelledAt)}`
  const remaining = p.notInvited + p.failed
  if (w.status === 'cancelled') {
    return (
      <li className="rounded-2xl bg-paper px-4 py-2 text-meta text-ink-600" data-testid={`wave-${w.number}`}>
        Wave {w.number} · {statusLabel}
      </li>
    )
  }
  return (
    <li className="space-y-2 rounded-2xl bg-paper px-4 py-3" data-testid={`wave-${w.number}`} aria-label={`Wave ${w.number}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-semibold text-ink-900">Wave {w.number}</h4>
        <span className="text-meta text-ink-600">{statusLabel}</span>
      </div>
      <div>
        <p className="flex justify-between text-meta text-ink-800">
          <span>
            {p.members} of {w.sizeLimit} places
          </span>
          <span className="text-ink-600">
            {p.creators} creator{p.creators === 1 ? '' : 's'} ({p.emerging} emerging, {p.established} established) · {p.membersCohort} member{p.membersCohort === 1 ? '' : 's'} · {p.testers} tester{p.testers === 1 ? '' : 's'}
          </span>
        </p>
        <Bar value={p.members} max={w.sizeLimit} label={`${p.members} of ${w.sizeLimit}`} />
        {p.creators > 0 && w.status === 'draft' && (
          <p className="mt-1 text-caption text-ink-600">
            About {MEMBERS_PER_CREATOR} members per creator: these {p.creators} creator{p.creators === 1 ? '' : 's'} call for about {p.creators * MEMBERS_PER_CREATOR} members across the waves.
          </p>
        )}
      </div>

      {w.status === 'draft' ? (
        <>
          {members.length > 0 && (
            <ul className="space-y-1" data-testid={`wave-${w.number}-members`}>
              {members.map((a) => (
                <li key={a.waitlistId} className="flex items-center gap-3 text-meta">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    aria-label={`Select ${a.email} in wave ${w.number}`}
                    checked={picked.includes(a.waitlistId)}
                    onChange={() => setPicked((x) => (x.includes(a.waitlistId) ? x.filter((y) => y !== a.waitlistId) : [...x, a.waitlistId]))}
                  />
                  <span className="break-all text-ink-800">{a.email}</span>
                  <span className="text-ink-600">{a.cohort === 'fan' ? 'member' : a.cohort}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm font-semibold text-ink-800">
              Size limit (1 to {hardMax})
              <input type="number" min={Math.max(1, p.members)} max={hardMax} value={limit} onChange={(e) => setLimit(e.target.value)} className={`${control} w-28`} />
            </label>
            <button type="button" disabled={busy !== null || Number(limit) === w.sizeLimit} onClick={() => void act('wave-limit', () => wave('limit', w.id, null, Number(limit)))} className={buttonClass('secondary', 'sm')}>
              Set limit
            </button>
            {picked.length > 0 && (
              <button type="button" disabled={busy !== null} onClick={() => void act('wave-remove', () => wave('remove', w.id, picked)).then(() => setPicked([]))} className={buttonClass('ghost', 'sm')}>
                Remove selected ({picked.length})
              </button>
            )}
          </div>
          {!confirming ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy !== null || p.members === 0 || !maySend} onClick={() => setConfirming(true)} className={buttonClass('primary', 'sm')}>
                Invite wave {w.number} ({p.members})
              </button>
              <button type="button" disabled={busy !== null} onClick={() => void act('wave-cancel', () => wave('cancel', w.id))} className={buttonClass('ghost', 'sm')}>
                Cancel wave
              </button>
            </div>
          ) : (
            <div className="space-y-2 rounded-xl border border-ink-200 px-3 py-2" role="group" aria-label={`Confirm wave ${w.number}`}>
              <p className="text-body text-ink-900">
                Invite these {p.members} people now? Each is checked with the waitlist again (verified email still required) and gets a personal link that works once and lasts 14 days.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void act('wave-invite', async () => {
                    await wave('confirm', w.id, null, p.members)
                    return send()
                  }).then(() => setConfirming(false))}
                  className={buttonClass('primary', 'sm')}
                >
                  {busy === 'wave-invite' ? 'Inviting…' : 'Yes, invite'}
                </button>
                <button type="button" onClick={() => setConfirming(false)} className={buttonClass('ghost', 'sm')}>
                  Not yet
                </button>
              </div>
            </div>
          )}
          {!maySend && <p className="text-caption text-ink-600">Invitations are closed, so a wave can be assembled but not invited.</p>}
        </>
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-2 text-body sm:grid-cols-6" data-testid={`wave-${w.number}-progress`}>
            {[
              ['Invited', p.invited],
              ['Delivered', p.delivered],
              ['Accepted', p.accepted],
              ['Acceptance', p.invited > 0 ? `${Math.round((p.accepted / p.invited) * 100)}%` : 'none yet'],
              ['Failed', p.failed],
              ['Expired', p.expired],
            ].map(([k, v]) => (
              <div key={String(k)}>
                <dt className="text-caption text-ink-600">{k}</dt>
                <dd className="font-semibold tabular-nums text-ink-900">{v}</dd>
              </div>
            ))}
          </dl>
          {remaining > 0 && (
            <button type="button" disabled={busy !== null || !maySend} onClick={() => void act('wave-send', send)} className={buttonClass('secondary', 'sm')}>
              Send the rest of wave {w.number} ({remaining})
            </button>
          )}
        </>
      )}
    </li>
  )
}

/** A15: controlled invitation waves, the one being assembled first, then the invited ones, and their history. */
export function WavesView({ waves, applicants, busy, act, wave, send }: {
  waves: WaitlistWaves
  applicants: WaitlistApplicant[]
  busy: string | null
  act: Act
  wave: WaveCall
  send: () => Promise<unknown>
}) {
  const [size, setSize] = useState('25')
  const byId = new Map(applicants.map((a) => [a.waitlistId, a]))
  const draft = draftWave(waves)
  return (
    <div className="space-y-3" data-testid="waitlist-waves">
      <p className="text-meta text-ink-600">
        Build a wave from the shortlist, then invite it. Nothing is sent until you confirm a wave. At most {waves.hardMax} people per wave.
      </p>
      {!draft && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm font-semibold text-ink-800">
            New wave size
            <input type="number" min={1} max={waves.hardMax} value={size} onChange={(e) => setSize(e.target.value)} className={`${control} w-28`} />
          </label>
          <button type="button" disabled={busy !== null} onClick={() => void act('wave-create', () => wave('create', null, null, Number(size)))} className={buttonClass('primary', 'sm')}>
            Create wave
          </button>
        </div>
      )}
      {waves.waves.length === 0 ? (
        <p className="text-body text-ink-600">No waves yet.</p>
      ) : (
        <ul className="space-y-2">
          {waves.waves.map((w) => (
            <WaveCard key={w.id} w={w} applicants={byId} hardMax={waves.hardMax} busy={busy} act={act} wave={wave} send={send} maySend={waves.maySend} />
          ))}
        </ul>
      )}
      {waves.history.length > 0 && (
        <details className="text-meta text-ink-700" data-testid="waitlist-wave-history">
          <summary className="cursor-pointer font-semibold">Wave history</summary>
          <ul className="mt-1 space-y-0.5">
            {waves.history.map((h, i) => (
              <li key={i}>
                Wave {h.number} {WAVE_ACTION_LABELS[h.action]}
                {h.action === 'members_added' || h.action === 'members_removed' ? ` ${h.changed}` : ''}
                {h.action === 'limit_changed' ? ` to ${h.sizeLimit}` : ''}
                {h.action === 'confirmed' ? ` (${h.members})` : ''} · {when(h.at)} · by you
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
