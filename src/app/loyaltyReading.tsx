import { createContext, useCallback, useContext, useMemo, useRef, type ReactNode } from 'react'
import clsx from 'clsx'
import { Check, Hourglass } from 'lucide-react'
import type { Post } from './api'
import type { ReadingApi, ReadingState } from './api/reading'
import { useAppApi } from './AppApiContext'
import { useConnection } from './connection'
import { cardFeedback, toastFeedback } from './loyaltyCopy'
import { useSay } from './recognition'
import { useFeaturesState } from './onboarding'
import { awardFeedback } from './guideCopy'
import { WhyNoPoints } from './guideV2'
import { ReadingTrackerProvider, useReadingTracker } from './ReadingTracker'

/**
 * The loyalty member experience, L1 and L2 (SP-MVP-EXT-001, 08 screens 09a to 09d).
 *
 * L1: the reading tracker (ReadingTracker.tsx) is mounted for the members area, inert unless app_features names
 * reading_sessions as on and the reading functions exist. Feed cards and the post page are watched
 * (usePostReading); the member's own posts and videos are not (videos have their own sessions).
 *
 * L2: when the server says a reading session qualified, the loyalty award is asked for (app_loyalty_award, once
 * per post per visit) and its answer goes into the shared points store and the polite toast: "+4 Connection
 * Points" (confirmed), "Points pending a check" (not in the balance yet), or nothing; the card itself says why a
 * Clique post earned no points. Nothing is estimated on the device: an award the server did not issue says nothing
 * about points. With clique_loyalty off the award answers null and nothing at all is shown.
 */

type Names = { register: (postId: string, creator: string) => () => void }
const NamesCtx = createContext<Names | null>(null)

export function LoyaltyReadingProvider({ children }: { children: ReactNode }) {
  const api = useAppApi()
  const ctx = useConnection()
  const say = useSay()
  const names = useRef(new Map<string, string>())
  const asked = useRef(new Set<string>())
  const reading = useMemo<ReadingApi | null>(() => {
    const { readingSessionStart: start, readingSessionReport: report, readingSessionEnd: end } = api
    if (!start || !report || !end) return null
    return {
      start: (postId, requestId) => start.call(api, postId, requestId),
      report: (session, requestId, intervals) => report.call(api, session, requestId, intervals),
      end: (session, requestId, intervals) => end.call(api, session, requestId, intervals),
    }
  }, [api])
  const award = ctx?.loyaltyAward
  // SP-PRODUCT-005E (guide_v2): one award wording on the toast and the card. Off: the toast as before.
  const guide = useFeaturesState()?.guideV2 === true
  const onState = useCallback(
    (postId: string, state: ReadingState) => {
      if (!award || !state.qualified || asked.current.has(postId)) return
      asked.current.add(postId)
      // Fresh when this visit's session is the one that qualified (not a read finished elsewhere).
      void award(postId, { fresh: state.status === 'qualified' }).then((a) => {
        const t = a ? (guide ? awardFeedback(a, names.current.get(postId)) : toastFeedback(a, names.current.get(postId))) : null
        if (t) say(t.title, t.detail)
      })
    },
    [award, guide, say],
  )
  const register = useCallback((postId: string, creator: string) => {
    names.current.set(postId, creator)
    return () => undefined
  }, [])
  const value = useMemo(() => ({ register }), [register])
  return (
    <NamesCtx.Provider value={value}>
      <ReadingTrackerProvider api={reading} enabled={ctx?.readingSessions === true} onState={onState}>
        {children}
      </ReadingTrackerProvider>
    </NamesCtx.Provider>
  )
}

/** The ref for a post card (a feed card, or the post's own page with `page`). Does nothing while the tracker is inert. */
export function usePostReading(post: Post, page: boolean) {
  const names = useContext(NamesCtx)
  const ref = useReadingTracker(post.id, { own: post.isMine, video: post.media?.kind === 'video', page })
  const name = post.author.displayName
  return useCallback(
    (el: Element | null) => {
      if (el && names) names.register(post.id, name)
      ref(el)
    },
    [names, post.id, name, ref],
  )
}

/**
 * The card's quiet line once the server answered (09a, 09c, 09d, "why no points"). Nothing before or without an answer.
 * SP-PRODUCT-007B-C (Porcelain, `subtle`): below the action row as a plain line (no filled ground), the same words and
 * states; the tone still shows in its colour and icon.
 */
export function LoyaltyCardLine({ post, subtle = false }: { post: Post; subtle?: boolean }) {
  const ctx = useConnection()
  const guide = useFeaturesState()?.guideV2 === true
  const a = ctx?.loyaltyAwards.get(post.id)
  if (!a || !ctx?.loyalty || post.isMine) return null
  const f = cardFeedback(a, { inClique: post.authorInMyClique === true, creator: post.author.displayName })
  if (!f) return null
  // SP-PRODUCT-005E (guide_v2): the toast's wording on the card too, and the reason a view earned nothing opens to the
  // server's full explanation. Off: as before.
  const confirmedText = guide && f.tone === 'confirmed' ? (awardFeedback({ ...a, replayed: false }, post.author.displayName)?.card ?? f.text) : f.text
  return (
    <div
      role="status"
      className={clsx(
        'flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-caption',
        subtle
          ? clsx('mb-1 mt-0.5 px-0.5 py-0.5', f.tone === 'confirmed' ? 'text-sp-secondary-text' : 'text-sp-muted')
          : clsx(
              'mt-2 rounded-[12px] px-2.5 py-1.5',
              f.tone === 'confirmed' ? 'bg-sp-secondary-tint text-sp-secondary-text' : f.tone === 'pending' ? 'bg-warning-tint text-ink-900' : 'text-sp-muted',
            ),
      )}
      data-testid="loyalty-card-line"
      data-tone={f.tone}
      data-subtle={subtle ? 'true' : undefined}
    >
      {f.tone === 'pending' ? <Hourglass className="size-3.5 shrink-0" aria-hidden="true" /> : <Check className="size-3.5 shrink-0" aria-hidden="true" />}
      {guide && f.tone === 'none' ? <WhyNoPoints award={a} short={f.text} /> : <span className={f.tone === 'none' ? undefined : 'font-semibold'}>{confirmedText}</span>}
      {f.extra && <span className="basis-full">{f.extra}</span>}
    </div>
  )
}
