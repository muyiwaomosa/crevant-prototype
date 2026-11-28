/**
 * Official distribution on Home and in onboarding (20261225000000).
 *
 * Three distribution types stay apart: the organic feed (followed creators,
 * newest first, Clique first) is unchanged and never carries official posts;
 * official items appear only here, in a labelled "From Splitpost" slot above
 * it (welcome first, then newest delivery, never ranked by popularity); ads
 * keep their own labelled slot.
 *
 * The welcome rule: the welcome post is delivered when a member finishes or
 * skips first-time setup and stays at the top of Home until they dismiss it
 * or 14 days pass, whichever is first (the server decides). After that it is
 * on the official profile like any post.
 */
import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, X } from 'lucide-react'
import { Card, buttonClass } from '../components/ui'
import { messageFor, type OfficialItem } from './api'
import { useAppApi } from './AppApiContext'
import { PictureAvatar } from './avatars'
import { PostItem } from './components'
import { OfficialBadge, useOfficialAccount } from './officialContext'
import { OfficialWelcomeBody } from './officialWelcome'

/** Splits the welcome text into its principle lines ("Discover: ...") and the rest. */
export function welcomeParts(body: string): { intro: string[]; principles: Array<{ name: string; text: string }>; outro: string[] } {
  const intro: string[] = []
  const principles: Array<{ name: string; text: string }> = []
  const outro: string[] = []
  for (const line of body.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const m = /^(Discover|Connect|Create|Contribute|Earn):\s*(.+)$/.exec(line)
    if (m) principles.push({ name: m[1], text: m[2] })
    else (principles.length === 0 ? intro : outro).push(line)
  }
  return { intro, principles, outro }
}

/** The member's "From Splitpost" items, above their feed. Nothing when there are none. */
export function OfficialSlot() {
  const api = useAppApi()
  const [items, setItems] = useState<OfficialItem[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const headingId = useId()
  useEffect(() => {
    let live = true
    api.officialFeed().then(
      (x) => live && setItems(x),
      () => live && setItems([]),
    )
    return () => {
      live = false
    }
  }, [api])
  if (!items || items.length === 0) return null

  async function dismiss(id: string) {
    const before = items
    setError(null)
    setItems((xs) => (xs ?? []).filter((x) => x.id !== id))
    try {
      await api.dismissOfficial(id)
    } catch (e) {
      setItems(before)
      setError(e)
    }
  }

  return (
    <section aria-labelledby={headingId} className="mb-4 space-y-3" data-testid="official-slot">
      <h2 id={headingId} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] font-semibold text-ink-700">
        <BadgeCheck className="h-4 w-4 text-brand-600" aria-hidden="true" />
        From Splitpost
        <span className="font-normal text-ink-500">Official updates, shown apart from the people you follow</span>
      </h2>
      {error !== null && <p className="text-[13px] text-[#b4233a]">{messageFor(error)}</p>}
      {items.map((item) =>
        item.officialKind === 'welcome' ? (
          <WelcomePost key={item.id} item={item} onDismiss={() => void dismiss(item.id)} />
        ) : (
          <div key={item.id} className="space-y-1" data-testid="official-announcement">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[12px] font-semibold uppercase tracking-wide text-brand-700">Official announcement</span>
              <DismissButton label="Dismiss this official announcement" onClick={() => void dismiss(item.id)} />
            </div>
            <PostItem post={item} />
          </div>
        ),
      )}
    </section>
  )
}

function DismissButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-ink-600 hover:bg-ink-100"
    >
      <X className="h-4 w-4" aria-hidden="true" /> Dismiss
    </button>
  )
}

/** The welcome post: the visual "How Splitpost works", with the app tour one tap away. */
export function WelcomePost({ item, onDismiss }: { item: OfficialItem; onDismiss: () => void }) {
  return (
    <Card className="overflow-hidden rounded-[26px] p-0">
      <article aria-label="Welcome post from Splitpost" data-testid="official-welcome">
        <header className="flex items-center gap-3 px-4 pt-4 sm:px-5">
          <PictureAvatar id={item.author.id} name={item.author.displayName} size={40} />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="flex flex-wrap items-center gap-1.5">
              <Link to={`/app/u/${item.author.username}`} className="font-semibold text-ink-900 hover:underline">
                {item.author.displayName}
              </Link>
              <OfficialBadge memberId={item.author.id} />
            </p>
            <p className="truncate text-[13px] text-ink-500">@{item.author.username} · Welcome post</p>
          </div>
          <DismissButton label="Dismiss the welcome post" onClick={onDismiss} />
        </header>
        <OfficialWelcomeBody postId={item.id} />
      </article>
    </Card>
  )
}

/** First-time setup, before it is saved: what will happen (only once the official account exists). */
export function OfficialFollowNotice() {
  const official = useOfficialAccount()
  if (!official) return null
  return (
    <p className="flex items-start justify-center gap-1.5 text-center text-sm text-ink-600" data-testid="official-follow-notice">
      <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
      <span>You'll follow Splitpost for updates; you can unfollow any time.</span>
    </p>
  )
}

/** First-time setup, once saved: the automatic follow, with unfollow right there. */
export function OfficialFollowCard() {
  const api = useAppApi()
  const official = useOfficialAccount()
  const [following, setFollowing] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    if (!official) return
    let live = true
    api.member(official.username).then(
      (m) => live && setFollowing(m?.followedByMe ?? false),
      () => live && setFollowing(false),
    )
    return () => {
      live = false
    }
  }, [api, official])
  if (!official || following === null) return null
  const o = official
  async function toggle() {
    setBusy(true)
    setError(null)
    try {
      await (following ? api.unfollow(o.id) : api.follow(o.id, 'profile'))
      setFollowing(!following)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-brand-50 px-4 py-3 ring-1 ring-brand-100" data-testid="official-follow-card">
      <PictureAvatar id={o.id} name={o.displayName} size={40} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5 font-semibold text-ink-900">
          {o.displayName} <OfficialBadge memberId={o.id} />
        </p>
        <p className="text-[13px] leading-snug text-ink-600" aria-live="polite">
          {following ? "You're following Splitpost for updates. You can unfollow any time." : "You've unfollowed Splitpost. You won't get official updates."}
        </p>
        {error !== null && <p className="text-[13px] text-[#b4233a]">{messageFor(error)}</p>}
      </div>
      <button type="button" onClick={() => void toggle()} disabled={busy} className={buttonClass(following ? 'secondary' : 'primary', 'sm')}>
        {following ? 'Unfollow' : 'Follow'}
      </button>
    </div>
  )
}

/** The official profile's actions: follow or unfollow only (it is not a creator: no Clique, no Support). */
export function OfficialProfileActions({ followedByMe, memberId, onChange }: { followedByMe: boolean; memberId: string; onChange: () => Promise<void> }) {
  const api = useAppApi()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function toggle() {
    setBusy(true)
    setError(null)
    try {
      await (followedByMe ? api.unfollow(memberId) : api.follow(memberId, 'profile'))
      await onChange()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2" data-testid="official-profile-actions">
      <button type="button" onClick={() => void toggle()} disabled={busy} aria-pressed={followedByMe} className={buttonClass(followedByMe ? 'secondary' : 'primary')}>
        {followedByMe ? 'Following' : 'Follow'}
      </button>
      <p className="text-[13px] text-ink-600">
        {followedByMe ? 'You get official updates in the From Splitpost space on Home. Unfollow any time.' : 'Follow to get official updates on Home.'}
      </p>
      {error !== null && <p className="text-[13px] text-[#b4233a]">{messageFor(error)}</p>}
    </div>
  )
}
