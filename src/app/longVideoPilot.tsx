import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button } from '../components/ui'
import { Field, Message } from '../public/auth/AuthUi'
import { messageFor, type LongVideoPilot } from './api'
import { useAppApi } from './AppApiContext'

/**
 * Who may post videos of up to 20 minutes besides the founder (long_videos, 20270203000000; docs/video-ads/LONG-VIDEO-PILOT.md).
 * Renders nothing where the database doesn't have it.
 */
export function LongVideoPilotPanel() {
  const api = useAppApi()
  const [r, setR] = useState<LongVideoPilot | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const load = useCallback(async () => {
    if (!api.founderLongVideos) return
    try {
      setR(await api.founderLongVideos())
    } catch (e) {
      setError(e)
    }
  }, [api])
  useEffect(() => {
    void load()
  }, [load])
  if (!r) return error !== null ? <Message tone="error">{messageFor(error)}</Message> : null
  const change = async (username: string, allowed: boolean) => {
    if (busy || !api.founderLongVideoMember) return
    setBusy(true)
    setError(null)
    try {
      await api.founderLongVideoMember(username, allowed)
      if (allowed) setName('')
      await load()
    } catch (e) {
      setError(e)
    }
    setBusy(false)
  }
  const add = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim()) void change(name.trim(), true)
  }
  return (
    <section aria-labelledby="long-videos-title" className="space-y-3 bg-paper p-4" data-testid="long-video-pilot">
      <h2 id="long-videos-title" className="font-display text-lg font-extrabold text-ink-900">
        Longer videos pilot
      </h2>
      <p className="text-body text-ink-700">
        You and these members can post videos of up to 20 minutes {r.on ? 'now' : 'once the Longer videos switch is on'}. Up to 10 members.
      </p>
      {r.members.length === 0 ? (
        <p className="text-body text-ink-700">Nobody but you yet.</p>
      ) : (
        <ul>
          {r.members.map((m) => (
            <li key={m.username} className="flex items-center justify-between gap-3 border-t border-hairline py-2">
              <span className="min-w-0 wrap-anywhere">
                <span className="block font-semibold text-ink-900">{m.displayName || m.username}</span>
                <span className="block text-meta text-ink-700">
                  @{m.username}. {m.videos === 1 ? '1 longer video' : `${m.videos} longer videos`}, {(m.usedBytes / 1073741824).toFixed(1)} of 3 GB used
                </span>
              </span>
              <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void change(m.username, false)} aria-label={`Remove ${m.displayName || m.username}`}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="space-y-3">
        <Field id="long-video-member" label="Add a member by username" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoCapitalize="none" />
        <Button type="submit" disabled={busy || !name.trim()}>
          Add to the pilot
        </Button>
      </form>
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
    </section>
  )
}
