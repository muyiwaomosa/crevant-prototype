import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, PageHeader, buttonClass } from '../components/ui'
import { type DiscoverRankingSettings, type DiscoverSettings, type Topic } from './api'
import { useAppApi } from './AppApiContext'
import { ErrorNote } from './components'
import { useTopicList } from './content'
import { DetailsEditor } from './profileDetails'
import { MakeSplitpostYoursPage, usePreferencesFlow } from './makeYours'
import { useFeaturesState } from './onboarding'

/**
 * Settings, Discover and interests (/app/settings/discover; SP-UX-002 M6,
 * docs/sp-ux-002/discover-rules-proposal.md section 7.4). The member's
 * interests always, with the link to edit them. The activity controls (use my
 * activity, what Discover has learned, reset) appear only while Discover may
 * use activity at all (the server's discover_affinity switch): until then the
 * choices would change nothing, so they are not offered.
 */
export function DiscoverSettingsPage() {
  const api = useAppApi()
  const topics = useTopicList()
  const [mine, setMine] = useState<string[] | null | undefined>(undefined)
  const [settings, setSettings] = useState<DiscoverSettings | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    api.myDetails().then(
      (d) => live && setMine(d?.topics ?? []),
      () => live && setMine(null),
    )
    api.discoverSettings().then(
      (s) => live && setSettings(s),
      () => live && setSettings(null),
    )
    return () => {
      live = false
    }
  }, [api])
  // SP-MVP-EXT-001 FR-01: the member's For you choices, only while goal_discover is on.
  const ranked = useFeaturesState()?.goalDiscover === true && !!api.discoverRankingSettings
  // SP-MVP-EXT-001 (08 revision 3, screen 03): while the preference switches are on, this page is Make Splitpost yours.
  const flow = usePreferencesFlow()
  // SP-UX-002 v1.3 S4: while ux13_my_interests is on, My Interests takes the place of Make Splitpost yours.
  const myInterests = useFeaturesState()?.ux13MyInterests === true
  const activity = (
    <>
      {settings?.available && <ActivitySettings settings={settings} onChange={setSettings} />}
      {ranked && <ForYouChoices />}
    </>
  )
  // Interests themselves are chosen there; this page keeps only the Discover activity controls, unchanged (founder
  // decision, S4 follow-up): reached from Settings, under My Interests, and from the foot of My Interests.
  if (myInterests) {
    return (
      <>
        <PageHeader title="Your Discover choices" subtitle="What Discover may use, besides your interests." />
        {settings !== undefined && !settings?.available && !ranked && (
          <p className="text-body text-ink-700" data-testid="discover-choices-none">
            There's nothing else to choose yet. Your interests are in{' '}
            <Link to="/app/interests" className="font-semibold text-brand-700 underline underline-offset-2">
              My Interests
            </Link>
            .
          </p>
        )}
        {activity}
      </>
    )
  }
  if (flow) return <MakeSplitpostYoursPage flow={flow} activity={settings?.available || ranked ? activity : null} />
  return (
    <>
      <PageHeader title="Discover and interests" subtitle="What Discover starts from, and what it may use." />
      <YourInterests mine={mine} topics={topics} />
      {activity}
    </>
  )
}

/**
 * For you choices (SP-MVP-EXT-001 FR-01, 16-DISCOVER-RANKING.md section 8):
 * whether For you may also use the member's own saves, comments and reposts
 * (off unless they turn it on; only activity from then on), the perspectives
 * they would like more of (up to five, from the active taxonomy), what For you
 * learned, and clearing it all. The server enforces every rule; turning
 * things off and clearing always work.
 */
const MAX_PERSPECTIVES = 5
export function ForYouChoices() {
  const api = useAppApi()
  const id = useId()
  const [settings, setSettings] = useState<DiscoverRankingSettings | null | undefined>(undefined)
  const [options, setOptions] = useState<Array<{ id: string; label: string }>>([])
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [cleared, setCleared] = useState(false)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let live = true
    api.discoverRankingSettings?.().then(
      (s) => live && setSettings(s),
      (e) => {
        if (!live) return
        setSettings(null)
        setError(e)
      },
    )
    api.memberPreferences?.taxonomy().then(
      (t) =>
        live &&
        setOptions(
          (t?.available ? t.nodes : [])
            .filter((n) => n.kind === 'perspective')
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
            .map((n) => ({ id: n.id, label: n.memberLabel ?? n.label })),
        ),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [api])
  async function save(run: () => Promise<DiscoverRankingSettings | null>, after?: () => void) {
    setBusy(true)
    setError(null)
    try {
      const next = await run()
      if (next) setSettings(next)
      after?.()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  if (settings === undefined) return null
  if (settings === null || !settings.available) return error !== null ? <ErrorNote error={error} /> : null
  const chosen = settings.perspectives.map((p) => p.id)
  // Chosen perspectives first keep their stored labels, even if the taxonomy has moved on.
  const shown = [
    ...settings.perspectives.filter((p) => !options.some((o) => o.id === p.id)).map((p) => ({ id: p.id, label: p.label ?? p.id })),
    ...options,
  ]
  const set = (behavioural: boolean, perspectives: string[]) => api.setDiscoverRankingSettings!({ behavioural, perspectives })
  function togglePerspective(pid: string) {
    const next = chosen.includes(pid) ? chosen.filter((x) => x !== pid) : [...chosen, pid]
    void save(() => set(settings!.behavioural, next), () => setCleared(false))
  }
  return (
    <section aria-labelledby="for-you-choices-title" data-testid="for-you-choices-settings">
      <Card className="mt-4 p-5">
        <h2 id="for-you-choices-title" className="font-display text-lg font-bold text-ink-900">
          Your For you choices
        </h2>
        <p className="mt-2 text-body leading-relaxed text-ink-700">
          For you starts from your interests and what you chose to focus on. It never uses your likes, views, watch time, followers or points.
        </p>

        <label htmlFor={id} className="mt-4 flex items-start gap-3 text-body font-semibold text-ink-900">
          <input
            id={id}
            type="checkbox"
            role="switch"
            checked={settings.behavioural}
            disabled={busy}
            onChange={(e) => void save(() => set(e.target.checked, chosen), () => setCleared(false))}
            className="mt-1 h-4 w-4 accent-brand-600"
            data-testid="for-you-behavioural"
          />
          <span>Use my activity in For you</span>
        </label>
        <p className="mt-1 pl-7 text-meta leading-relaxed text-ink-600">
          Off unless you turn it on. For you would also use the topics of posts you save, comment on or repost from then on. Health, faith and family
          topics are never learned from your activity.
        </p>
        {settings.behavioural && (
          <>
            <h3 className="mt-4 text-body font-semibold text-ink-900">What For you has learned</h3>
            <p className="mt-1 text-body text-ink-700" data-testid="for-you-learned">
              {settings.learned.length > 0 ? settings.learned.join(', ') : 'Nothing yet'}
            </p>
          </>
        )}

        {shown.length > 0 && (
          <fieldset className="mt-5" data-testid="for-you-perspectives">
            <legend className="text-body font-semibold text-ink-900">Perspectives you’d like more of</legend>
            <p className="mt-1 text-meta text-ink-600">Optional. Choose up to {MAX_PERSPECTIVES}. They only lift posts that already match what you chose.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {shown.map((p) => {
                const on = chosen.includes(p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    disabled={busy || (!on && chosen.length >= MAX_PERSPECTIVES)}
                    onClick={() => togglePerspective(p.id)}
                    className={
                      on
                        ? 'rounded-full bg-brand-600 px-3 py-1.5 text-meta font-semibold text-white disabled:opacity-60'
                        : 'rounded-full bg-paper px-3 py-1.5 text-meta font-semibold text-ink-800 ring-1 ring-ink-200 disabled:opacity-50'
                    }
                    data-testid="for-you-perspective"
                  >
                    {p.label}
                  </button>
                )
              })}
            </div>
          </fieldset>
        )}

        <div className="mt-5">
          {!confirming ? (
            <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy} onClick={() => setConfirming(true)} data-testid="for-you-clear">
              Clear my For you choices
            </button>
          ) : (
            <div role="group" aria-labelledby="for-you-clear-confirm" className="rounded-card bg-ink-50 p-4 ring-1 ring-ink-100" data-testid="for-you-clear-confirm">
              <p id="for-you-clear-confirm" className="text-body text-ink-800">
                This deletes your For you choices: activity turns off and your perspectives are removed. Your interests and focus areas don’t change.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={buttonClass('primary', 'sm')}
                  disabled={busy}
                  onClick={() =>
                    void save(
                      () => api.clearDiscoverRankingSettings?.() ?? Promise.resolve(null),
                      () => {
                        setConfirming(false)
                        setCleared(true)
                      },
                    )
                  }
                >
                  Clear
                </button>
                <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy} onClick={() => setConfirming(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          {cleared && (
            <p role="status" className="mt-2 text-meta text-ink-700" data-testid="for-you-cleared">
              Cleared. For you now starts from your interests only.
            </p>
          )}
        </div>
        {error !== null && <ErrorNote error={error} />}
      </Card>
    </section>
  )
}

/**
 * The interests the member chose, and the way to change them, here (founder directive A: interests are
 * personalization, so they are edited here, not in Edit profile). They are never shown on the profile.
 */
function YourInterests({ mine, topics }: { mine: string[] | null | undefined; topics: Topic[] | null }) {
  const label = (slug: string) => topics?.find((t) => t.slug === slug)?.label ?? slug
  const [editing, setEditing] = useState(false)
  return (
    <section aria-labelledby="discover-interests-title" data-testid="discover-settings-interests">
      <Card className="p-5">
        {editing ? (
          <>
            <DetailsEditor parts="interests" />
            <button type="button" onClick={() => setEditing(false)} className={`${buttonClass('ghost', 'sm')} mt-3`}>
              Done
            </button>
          </>
        ) : (
          <>
            <h2 id="discover-interests-title" className="font-display text-lg font-bold text-ink-900">
              Your interests
            </h2>
            <p className="mt-2 text-body leading-relaxed text-ink-700">Discover starts from the interests you choose. They aren’t shown on your profile.</p>
            {mine && mine.length > 0 ? (
              <ul className="mt-3 flex flex-wrap gap-2" aria-label="Your interests">
                {mine.map((slug) => (
                  <li key={slug} className="rounded-full bg-brand-50 px-3 py-1 text-meta font-semibold text-brand-800 ring-1 ring-brand-100">
                    {label(slug)}
                  </li>
                ))}
              </ul>
            ) : mine !== undefined ? (
              <p className="mt-3 text-meta text-ink-600">You haven’t chosen any interests yet.</p>
            ) : null}
            <button type="button" onClick={() => setEditing(true)} className={`${buttonClass('secondary', 'sm')} mt-4`} data-testid="discover-settings-edit-interests">
              Edit your interests
            </button>
          </>
        )}
      </Card>
    </section>
  )
}

/** Use my activity, what Discover has learned, and reset: only while the switch is on. */
function ActivitySettings({ settings, onChange }: { settings: DiscoverSettings; onChange: (s: DiscoverSettings) => void }) {
  const api = useAppApi()
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function save(run: () => Promise<DiscoverSettings>, after?: () => void) {
    setBusy(true)
    setError(null)
    try {
      onChange(await run())
      after?.()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-labelledby="discover-activity-title" data-testid="discover-settings-activity">
      <Card className="mt-4 p-5">
        <h2 id="discover-activity-title" className="font-display text-lg font-bold text-ink-900">
          Your activity in Discover
        </h2>
        <label htmlFor={id} className="mt-3 flex items-start gap-3 text-body font-semibold text-ink-900">
          <input
            id={id}
            type="checkbox"
            role="switch"
            checked={settings.personalised}
            disabled={busy}
            onChange={(e) => void save(() => api.setDiscoverPersonalised(e.target.checked), () => setDone(false))}
            className="mt-1 h-4 w-4 accent-brand-600"
            data-testid="discover-settings-personalised"
          />
          <span>Use my activity to improve Discover</span>
        </label>
        <p className="mt-1 pl-7 text-meta leading-relaxed text-ink-600">
          Discover also uses the topics of posts you saved, commented on or reposted in the last 30 days. Turn this off to use only the interests you choose. It
          never uses your likes, views, watch time or points.
        </p>

        <h3 className="mt-5 text-body font-semibold text-ink-900">What Discover has learned</h3>
        <p className="mt-1 text-body text-ink-700" data-testid="discover-settings-learned">
          {settings.personalised && settings.learnedTopics.length > 0 ? settings.learnedTopics.join(', ') : 'Nothing yet'}
        </p>
        <p className="mt-1 text-meta text-ink-600">Health, faith and family topics are never learned from your activity. Nobody else sees this.</p>

        <div className="mt-5">
          {!confirming ? (
            <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy} onClick={() => setConfirming(true)} data-testid="discover-settings-reset">
              Reset what Discover has learned
            </button>
          ) : (
            <div role="group" aria-labelledby="discover-reset-confirm" className="rounded-card bg-ink-50 p-4 ring-1 ring-ink-100" data-testid="discover-settings-reset-confirm">
              <p id="discover-reset-confirm" className="text-body text-ink-800">
                Discover will ignore your earlier saves, comments and reposts and start learning again. Your interests, saves and reposts themselves don’t change.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={buttonClass('primary', 'sm')}
                  disabled={busy}
                  onClick={() =>
                    void save(
                      () => api.resetDiscoverLearning(),
                      () => {
                        setConfirming(false)
                        setDone(true)
                      },
                    )
                  }
                >
                  Reset
                </button>
                <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy} onClick={() => setConfirming(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          {done && (
            <p role="status" className="mt-2 text-meta text-ink-700" data-testid="discover-settings-reset-done">
              Done. Discover will start learning again from your next saves, comments and reposts.
            </p>
          )}
        </div>
        {error !== null && <ErrorNote error={error} />}
      </Card>
    </section>
  )
}
