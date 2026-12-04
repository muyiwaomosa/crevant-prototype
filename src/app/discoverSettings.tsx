import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, PageHeader, buttonClass } from '../components/ui'
import { type DiscoverSettings, type Topic } from './api'
import { useAppApi } from './AppApiContext'
import { ErrorNote } from './components'
import { useTopicList } from './content'
import { MakeSplitpostYoursPage, usePreferencesFlow } from './makeYours'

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
  // SP-MVP-EXT-001 (08 revision 3, screen 03): while the preference switches are on, this page is Make Splitpost yours.
  const flow = usePreferencesFlow()
  if (flow) return <MakeSplitpostYoursPage flow={flow} activity={settings?.available ? <ActivitySettings settings={settings} onChange={setSettings} /> : null} />
  return (
    <>
      <PageHeader title="Discover and interests" subtitle="What Discover starts from, and what it may use." />
      <YourInterests mine={mine} topics={topics} />
      {settings?.available && <ActivitySettings settings={settings} onChange={setSettings} />}
    </>
  )
}

/** The interests the member chose, and the way to change them (Edit profile). */
function YourInterests({ mine, topics }: { mine: string[] | null | undefined; topics: Topic[] | null }) {
  const label = (slug: string) => topics?.find((t) => t.slug === slug)?.label ?? slug
  return (
    <section aria-labelledby="discover-interests-title" data-testid="discover-settings-interests">
      <Card className="p-5">
        <h2 id="discover-interests-title" className="font-display text-lg font-bold text-ink-900">
          Your interests
        </h2>
        <p className="mt-2 text-body leading-relaxed text-ink-700">Discover starts from the interests you choose.</p>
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
        <Link to="/app/profile?edit=1" className={`${buttonClass('secondary', 'sm')} mt-4`} data-testid="discover-settings-edit-interests">
          Edit your interests
        </Link>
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
