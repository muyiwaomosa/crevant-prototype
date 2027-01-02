/**
 * Progressive onboarding for one unified account (20261211000000).
 *
 * Every member can read, post and (once approved) advertise. Nothing here is a
 * separate account type and nothing is required: each piece appears when it
 * becomes relevant and can be skipped.
 *
 *   * InviterCard: who invited you, with Follow and Not now. Never automatic.
 *     Since SP-ACT-001 R1.10 it is on Discover, where first run lands, until
 *     the member follows them or says Not now (remembered on this device).
 *   * MySplitIntro: what Connection Points are, in plain words, with the
 *     Splitpost symbol. Simulated during the pilot, never money.
 *   * FirstPostGuide: a short guide on Create before the first post.
 */
import { useEffect, useState } from 'react'
import { UserPlus } from 'lucide-react'
import { Card, buttonClass } from '../components/ui'
import { MySplitIcon } from '../components/MySplitIcon'
import { Message } from '../public/auth/AuthUi'
import { messageFor, type AppApi, type Features, type Inviter } from './api'
import { useAppApi } from './AppApiContext'
import { TopicTags, useTopics } from './profileDetails'

export const POSTING_TOPICS_MAX = 3

const inviterKey = (memberId: string) => `splitpost.tip.inviter.${memberId}`
function inviterAnswered(memberId: string) {
  try {
    return window.localStorage.getItem(inviterKey(memberId)) !== null
  } catch {
    return false
  }
}
function rememberInviterAnswered(memberId: string) {
  try {
    window.localStorage.setItem(inviterKey(memberId), 'answered')
  } catch {
    // Without storage the card can show again on a later visit.
  }
}

/**
 * Who invited the new member. Following is their choice. On Discover (with
 * `memberId`) it shows until answered: not at all once they follow the
 * inviter or said Not now on this device; the answer stays in view until they
 * leave.
 */
export function InviterCard({ memberId }: { memberId?: string } = {}) {
  const api = useAppApi()
  const [hidden] = useState(() => (memberId ? inviterAnswered(memberId) : false))
  const { topics } = useTopics()
  const [inviter, setInviter] = useState<Inviter | null | undefined>(undefined)
  const [state, setState] = useState<'ask' | 'following' | 'later'>('ask')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let live = true
    if (hidden) return setInviter(null)
    api.myInviter().then(
      (i) => {
        if (!live) return
        // On Discover, an inviter already followed needs no card.
        if (memberId && i?.following) return setInviter(null)
        setInviter(i)
        if (i?.following) setState('following')
      },
      () => live && setInviter(null),
    )
    return () => {
      live = false
    }
  }, [api, hidden, memberId])
  if (!inviter) return null
  const answer = (next: 'following' | 'later') => {
    if (memberId) rememberInviterAnswered(memberId)
    setState(next)
  }
  async function follow() {
    if (!inviter) return
    setBusy(true)
    setError(null)
    try {
      await api.follow(inviter.id, 'other')
      answer('following')
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div data-testid="inviter-card">
      <Card className="p-4">
        <p className="text-meta font-semibold text-brand-800">You're here because of</p>
        <p className="mt-1 font-display text-lg font-extrabold text-ink-900">
          {inviter.displayName} <span className="text-body font-semibold text-ink-500">@{inviter.username}</span>
        </p>
        {inviter.postingTopics.length > 0 && (
          <div className="mt-2">
            <TopicTags slugs={inviter.postingTopics} topics={topics} />
          </div>
        )}
        {state === 'ask' && (
          <>
            <p className="mt-2 text-body leading-relaxed text-ink-700">
              They invited you to Splitpost. Follow them if you'd like their posts in your Following feed.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => void follow()} disabled={busy} className={buttonClass('primary')}>
                <UserPlus className="h-4 w-4" aria-hidden="true" /> Follow {inviter.displayName}
              </button>
              <button type="button" onClick={() => answer('later')} className={buttonClass('secondary')}>
                Not now
              </button>
            </div>
          </>
        )}
        {state === 'following' && <p className="mt-2 text-body font-semibold text-brand-800">You're following {inviter.displayName}.</p>}
        {state === 'later' && <p className="mt-2 text-body text-ink-600">No problem. You can follow them from their profile any time.</p>}
        {error !== null && (
          <div className="mt-3">
            <Message tone="error">{messageFor(error)}</Message>
          </div>
        )}
      </Card>
    </div>
  )
}

/** How My Split works, in three short points. */
export function MySplitIntro({ heading = 'How My Split works', unified = false }: { heading?: string | null; unified?: boolean }) {
  return (
    <div className="space-y-3" data-testid="my-split-intro">
      {heading && (
        <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-ink-900">
          <MySplitIcon className="h-6 w-6 text-brand-700" /> {heading}
        </h2>
      )}
      <ol className="space-y-3 text-body leading-relaxed text-ink-800">
        <li className="flex gap-3">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-50 text-meta font-bold text-brand-800">1</span>
          <span>
            <strong>You add value.</strong> A thoughtful comment, a save, a share, or bringing a friend who follows a creator all count.
          </span>
        </li>
        <li className="flex gap-3">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-50 text-meta font-bold text-brand-800">2</span>
          <span>
            <strong>Splitpost recognizes it with Connection Points.</strong>{' '}
            {unified
              ? 'They add up to your lifetime Connection Score, and each month they share in the simulated fan rewards pool.'
              : 'Points are recognized first. Some, like a referral, become redeemable after a quick review.'}
          </span>
        </li>
        <li className="flex gap-3">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-50 text-meta font-bold text-brand-800">3</span>
          <span>
            <strong>My Split shows your share.</strong> During the pilot every value is simulated. Points are not money and nothing is paid.
          </span>
        </li>
      </ol>
    </div>
  )
}

export function FirstPostGuide() {
  const api = useAppApi()
  const [posts, setPosts] = useState<number | null>(null)
  useEffect(() => {
    let live = true
    api.myCreatorSetup().then(
      (s) => live && setPosts(s ? s.posts : null),
      () => live && setPosts(null),
    )
    return () => {
      live = false
    }
  }, [api])
  if (posts === null || posts > 0) return null
  return (
    <div data-testid="first-post-guide">
      <Card className="p-4">
        <h2 className="font-display text-base font-extrabold text-ink-900">Your first post</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-body leading-relaxed text-ink-700">
          <li>Say hello and what people can expect from you.</li>
          <li>Pick a topic so people who care about it can find it.</li>
          <li>It goes into your followers’ Home feeds, newest first. Nothing is ranked or hidden, though who opens it is up to them.</li>
        </ul>
      </Card>
    </div>
  )
}

// One request per page load: the switches the screens depend on (20261212000000).
const featureCache = new WeakMap<AppApi, Promise<Features | null>>()
/** The answer once it is in (SP-UX-002 v1.3 S3: read synchronously so a page coming back renders its kept state at once). */
const featureAnswers = new WeakMap<AppApi, Features | null>()
/** Screens showing the switches, told when livePoints is settled after the first answer. */
const featureListeners = new WeakMap<AppApi, Set<(f: Features | null) => void>>()
function onFeatures(api: AppApi, listen: (f: Features | null) => void): () => void {
  const all = featureListeners.get(api) ?? new Set()
  featureListeners.set(api, all)
  all.add(listen)
  return () => void all.delete(listen)
}
/**
 * The live_points switch says what the founder chose; the rules that award points are whatever is installed. The two
 * differ on member Production, where the switch is on and the engine is held back. So livePoints is true in the app
 * only once the database has shown it has the engine: never on a promise nothing keeps. The other switches are
 * answered at once and never wait for this. If it can't be told, today's rules are shown, which promise less.
 */
function settleLivePoints(api: AppApi, x: Features | null): Features | null {
  if (x?.livePoints !== true || typeof api.livePointsInstalled !== 'function') return x
  const ask = (left: number): Promise<boolean> =>
    Promise.resolve()
      .then(() => api.livePointsInstalled!())
      .catch(() => (left > 0 ? new Promise<boolean>((ok) => setTimeout(() => ok(ask(left - 1)), left === 2 ? 400 : 1200)) : false))
  void ask(2).then((installed) => {
    const settled: Features = { ...x, livePoints: installed, livePointsPending: false }
    featureAnswers.set(api, settled)
    featureCache.set(api, Promise.resolve(settled))
    featureListeners.get(api)?.forEach((tell) => tell(settled))
  })
  return { ...x, livePoints: false, livePointsPending: true }
}
export function loadFeatures(api: AppApi): Promise<Features | null> {
  let p = featureCache.get(api)
  if (!p) {
    // SP-UX-002 v1.3 FA-05: a failed read (a slow or dropped request) is retried twice, briefly, and is never kept
    // for the session: the next screen that asks reads again. Until an answer is in, every switch counts as off, as
    // before; one bad request no longer pins the earlier layouts (caption above the media) until a reload.
    const read = (left: number): Promise<Features | null> =>
      api.features().catch(() =>
        left > 0
          ? new Promise<Features | null>((ok) => setTimeout(() => ok(read(left - 1)), left === 2 ? 400 : 1200))
          : Promise.reject(new Error('features unavailable')),
      )
    const mine: Promise<Features | null> = read(2).then(
      (answer) => {
        const x = settleLivePoints(api, answer)
        featureAnswers.set(api, x)
        return x
      },
      () => {
        if (featureCache.get(api) === mine) featureCache.delete(api)
        return null
      },
    )
    p = mine
    featureCache.set(api, p)
  }
  return p
}
/** The switches if they have already loaded for this account, else undefined. Never starts a request. */
export function peekFeatures(api: AppApi): Features | null | undefined {
  return featureAnswers.has(api) ? featureAnswers.get(api) : undefined
}
/** The switches as the server reports them: undefined while loading, null before the migration or when unreachable. */
export function useFeaturesState(): Features | null | undefined {
  const api = useAppApi()
  // v8.3 Back (founder, Dec 26): once the switches are in, a screen mounting again (Back to Home, say) renders with them
  // in its first frame. Starting from undefined drew every screen first with every switch off (the classic layout) and
  // then switched: the page shrank for a moment, the browser pulled the scroll position to the top, and Back lost the
  // member's place. Before the first answer this is undefined, exactly as before.
  const [f, setF] = useState<Features | null | undefined>(() => peekFeatures(api))
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = onFeatures(api, (x) => live && setF(x))
    // FA-05: when the read failed (not answered null by a server without the switches), a screen that stays open
    // asks again a little later, up to three times, instead of keeping the earlier layouts until a reload.
    const ask = (tries: number) =>
      loadFeatures(api).then((x) => {
        if (!live) return
        // livePoints may have been settled since this answer: the newest one wins.
        setF(peekFeatures(api) ?? x)
        if (x === null && !featureAnswers.has(api) && tries > 0) timer = setTimeout(() => ask(tries - 1), 3000)
      })
    void ask(3)
    return () => {
      live = false
      stop()
      if (timer) clearTimeout(timer)
    }
  }, [api])
  return f
}
/** Which features are on; everything is assumed on while loading or before the migration. The server enforces each switch itself. */
export function useFeatures(): Features {
  const api = useAppApi()
  // As useFeaturesState: the answer already in for this account is used in the first frame.
  const [f, setF] = useState<Features | null>(() => peekFeatures(api) ?? null)
  useEffect(() => {
    let live = true
    const stop = onFeatures(api, (x) => live && setF(x))
    loadFeatures(api).then((x) => live && setF(peekFeatures(api) ?? x))
    return () => {
      live = false
      stop()
    }
  }, [api])
  return f ?? { ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true }
}
