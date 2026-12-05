import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { Bookmark, ChevronDown, ExternalLink, Hash, Link as LinkIcon, Pencil, Repeat2, Share as ShareIcon } from 'lucide-react'
import { Card, Sheet, buttonClass, useToast } from '../components/ui'
import { Message } from '../public/auth/AuthUi'
import {
  AppApiError,
  LIMITS,
  MAX_POST_TOPICS,
  NO_LABELS,
  messageFor,
  type PointsScheduleItem,
  type Post,
  type PostLabelOptions,
  type PostLabels,
  type PostMeta,
  type Topic,
} from './api'
import { useAppApi } from './AppApiContext'
import { useFeatures } from './onboarding'
import { ErrorNote } from './components'
import { useRecognize } from './recognition'
import { useConnection } from './connection'
import { PointsFloat } from './points'
import { PickChip } from './memberSetup'

/**
 * Content (IP-4a, 20261202000000): post topics, saves, reposts and editing.
 * Card details are fetched in batches for every post on screen, like profile
 * pictures, so the post lists themselves don't change.
 */

type MetaStore = {
  get(id: string): PostMeta | undefined
  request(id: string): void
  set(id: string, change: Partial<PostMeta>): void
  /** False on a database without content (the buttons are hidden). */
  available: boolean
  version: number
}
const MetaContext = createContext<MetaStore | null>(null)

export function PostMetaProvider({ children }: { children: ReactNode }) {
  const api = useAppApi()
  const cache = useRef(new Map<string, PostMeta>())
  const queue = useRef(new Set<string>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [available, setAvailable] = useState(true)
  const [version, setVersion] = useState(0)
  const flush = useCallback(async () => {
    timer.current = null
    const ids = [...queue.current]
    queue.current.clear()
    try {
      const meta = await api.postMeta(ids)
      if (meta === null) {
        setAvailable(false)
        return
      }
      for (const id of ids) if (meta[id]) cache.current.set(id, meta[id])
    } catch {
      // Card details are extras: the post itself still shows.
    }
    setVersion((v) => v + 1)
  }, [api])
  const request = useCallback(
    (id: string) => {
      if (cache.current.has(id) || queue.current.has(id)) return
      queue.current.add(id)
      if (!timer.current) timer.current = setTimeout(() => void flush(), 25)
    },
    [flush],
  )
  const set = useCallback((id: string, change: Partial<PostMeta>) => {
    const prev = cache.current.get(id)
    if (prev) cache.current.set(id, { ...prev, ...change })
    setVersion((v) => v + 1)
  }, [])
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])
  const store: MetaStore = { get: (id) => cache.current.get(id), request, set, available, version }
  return <MetaContext.Provider value={store}>{children}</MetaContext.Provider>
}

export function usePostMeta(id: string): { meta: PostMeta | undefined; available: boolean; set: (change: Partial<PostMeta>) => void } {
  const store = useContext(MetaContext)
  useEffect(() => {
    store?.request(id)
  }, [store, id])
  return { meta: store?.get(id), available: store?.available ?? false, set: (change) => store?.set(id, change) }
}

/** Topic and "Edited" beside the time. */
export function PostMetaLine({ postId }: { postId: string }) {
  const { meta } = usePostMeta(postId)
  if (!meta || (!meta.topicLabel && !meta.editedAt)) return null
  return (
    <>
      {meta.topicLabel && <> · <span data-testid="post-topic">{meta.topicLabel}</span></>}
      {meta.editedAt && <> · <span data-testid="post-edited">Edited</span></>}
    </>
  )
}

/**
 * The card's action (the preview's .act): 13px/600 muted count, a 20px icon,
 * radius 12, a 40px target; cobalt when pressed. Six actions in a familiar
 * order (Like, Comment, Repost, Share, Save, then the eye at the right), icon
 * and count only, so they fit a 320px phone; each is named for screen readers.
 */
export const actionClass =
  'inline-flex min-h-10 min-w-10 items-center justify-center gap-1 rounded-xl px-1.5 py-[9px] min-[400px]:px-2 text-meta font-semibold text-sp-muted transition-colors duration-150 ease-out hover:bg-ink-100/70 disabled:opacity-60'

/**
 * Save, in the card's action row (6.4): the icon fills and pops once, only
 * when the server has confirmed the save. Rolls back on failure.
 */
export function SaveButton({ post }: { post: Post }) {
  const api = useAppApi()
  const recognize = useRecognize()
  const { meta, available, set } = usePostMeta(post.id)
  const [busy, setBusy] = useState(false)
  const [popped, setPopped] = useState(0)
  const [error, setError] = useState<unknown>(null)
  if (!available || !meta) return null
  const saved = meta.savedByMe
  async function toggle() {
    if (busy) return
    setBusy(true)
    setError(null)
    set({ savedByMe: !saved })
    try {
      await (saved ? api.unsave(post.id) : api.save(post.id))
      if (!saved) {
        setPopped((n) => n + 1)
        void recognize({ postId: post.id, action: 'save' })
      }
    } catch (e) {
      set({ savedByMe: saved })
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {/* The float sits beside the button, not in it, so the button's visible text stays its name (WCAG 2.5.3). */}
      <span className="relative inline-flex" data-testid="save-action">
        <button
          type="button"
          disabled={busy}
          aria-pressed={saved}
          aria-label={saved ? 'Saved (tap to remove)' : 'Save'}
          title={saved ? 'Saved' : 'Save'}
          onClick={() => void toggle()}
          className={clsx(actionClass, 'relative', saved && 'text-brand-600')}
          data-testid="save-button"
        >
          {/* Icon only, as in familiar apps: the bookmark fills once saved; the name says "Saved" or "Save". */}
          <Bookmark key={popped} className={clsx('size-5', saved && 'fill-current', popped > 0 && saved && 'motion-safe:animate-pop')} aria-hidden="true" />
        </button>
        <PointsFloat target={{ postId: post.id, action: 'save' }} />
      </span>
      {error !== null && (
        <span className="sr-only" role="alert">
          {messageFor(error)}
        </span>
      )}
    </>
  )
}

/** The active topics, for the composer and the editor (null on a database without them). */
export function useTopicList(): Topic[] | null {
  const api = useAppApi()
  const [topics, setTopics] = useState<Topic[] | null>(null)
  useEffect(() => {
    let live = true
    api.topics().then(
      (t) => live && setTopics(t),
      () => live && setTopics(null),
    )
    return () => {
      live = false
    }
  }, [api])
  return topics
}

/**
 * SP-UX-001 UX-11: a gentle prompt in the composer while a post has no topic.
 * Discover only shows posts with a topic, so this says why, once, quietly.
 */
export function TopicPrompt({ id }: { id: string }) {
  return (
    <p id={id} className="flex items-center gap-1.5 text-meta text-sp-muted" data-testid="topic-prompt">
      <Hash className="size-3.5 shrink-0 text-brand-600" aria-hidden="true" />
      Add a topic so new people can find this
    </p>
  )
}

/**
 * Gives a just-published post its topic and, where the creator chose them,
 * its labels (20270117000000). The legacy topic goes first, so the subject
 * always agrees with it. A retry of the same post is fine, and so is a
 * database without labels yet: the post keeps its topic.
 */
export async function categorize(api: ReturnType<typeof useAppApi>, postId: string, topic: string | undefined, labels?: PostLabels) {
  if (topic) {
    try {
      await api.setPostTopic(postId, topic)
    } catch (e) {
      // Already categorized (a retried publish): nothing to do.
      if (!(e instanceof AppApiError && e.code === 'not_found')) throw e
    }
  }
  if (!labels || !hasLabels(labels)) return
  try {
    await api.setPostLabels(postId, labels)
  } catch (e) {
    // Labels are optional: before the migration, or while switched off, the post stands as published.
    if (!(e instanceof AppApiError && (e.code === 'not_available' || e.code === 'post_labels_unavailable'))) throw e
  }
}

export const hasLabels = (l: PostLabels) => l.subject !== null || l.topics.length > 0 || l.purpose !== null

/** A post's category as the composer and editor hold it: the legacy topic slug and the creator labels. */
export type PostCategory = { topic: string; labels: PostLabels }
export const NO_CATEGORY: PostCategory = { topic: '', labels: NO_LABELS }

/** The label choices (null before 20270117000000 or while switched off; the composer then offers the topics as before). */
export function usePostLabelOptions(): PostLabelOptions | null {
  const api = useAppApi()
  const [options, setOptions] = useState<PostLabelOptions | null>(null)
  useEffect(() => {
    let live = true
    api.postLabelOptions().then(
      (o) => live && setOptions(o),
      () => live && setOptions(null),
    )
    return () => {
      live = false
    }
  }, [api])
  return options
}

/** The topics a creator said they post about (registration), shown first where labels are not available. */
function useCreatorTopicSuggestions(enabled: boolean): string[] {
  const api = useAppApi()
  const [topics, setTopics] = useState<string[]>([])
  useEffect(() => {
    if (!enabled) return
    let live = true
    api.myCreatorSetup().then(
      (c) => live && setTopics(c?.postingTopics ?? []),
      () => live && setTopics([]),
    )
    return () => {
      live = false
    }
  }, [api, enabled])
  return topics
}

const FIRST_SUBJECTS = 6

/**
 * The Subject picker (founder, Dec 5, 2026): one optional tap. The creator's
 * own registration choices come first as suggestions, never preselected;
 * "More subjects" shows all of them. "Add detail" opens up to two more
 * specific topics and what the post mainly does, both optional. Before
 * 20270117000000, or while labels are switched off, it offers the legacy
 * topics the same way.
 */
export function SubjectPicker({
  value,
  onChange,
  topics,
  options,
  describedBy,
}: {
  value: PostCategory
  onChange: (v: PostCategory) => void
  /** The legacy topics (app_topics). */
  topics: Topic[]
  options: PostLabelOptions | null
  describedBy?: string
}) {
  const legacySuggestions = useCreatorTopicSuggestions(options === null)
  const [more, setMore] = useState(false)
  const [detail, setDetail] = useState(() => value.labels.topics.length > 0 || value.labels.purpose !== null)
  const { labels } = value
  // A post that already has detail (the editor, once its labels arrive) shows it.
  const hasDetail = labels.topics.length > 0 || labels.purpose !== null
  useEffect(() => {
    if (hasDetail) setDetail(true)
  }, [hasDetail])
  // Each chip: its key, its label and what choosing it means.
  type Choice = { key: string; label: string; pick: () => PostCategory }
  let choices: Choice[]
  let chosen: string | null
  let suggested: string[]
  if (options) {
    choices = options.subjects.map((x) => ({
      key: x.id,
      label: x.label,
      pick: () => ({ topic: x.legacySlug ?? '', labels: { subject: x.id, topics: [], purpose: labels.purpose } }),
    }))
    chosen = labels.subject ?? options.subjects.find((x) => x.legacySlug !== null && x.legacySlug === value.topic)?.id ?? null
    suggested = options.suggested.subjects
  } else {
    choices = topics.map((t) => ({ key: t.slug, label: t.label, pick: () => ({ topic: t.slug, labels: NO_LABELS }) }))
    chosen = value.topic || null
    suggested = legacySuggestions
  }
  const known = new Set(choices.map((c) => c.key))
  const first = suggested.filter((k) => known.has(k))
  const head = first.length > 0 ? first : choices.slice(0, FIRST_SUBJECTS).map((c) => c.key)
  const rank = (k: string) => (head.includes(k) ? head.indexOf(k) : head.length)
  const shown = more ? choices : choices.filter((c) => head.includes(c.key) || c.key === chosen).sort((a, b) => rank(a.key) - rank(b.key))
  const clear = () => onChange({ topic: '', labels: { subject: null, topics: [], purpose: labels.purpose } })
  const subjectTopics = options && chosen ? options.topics.filter((t) => t.subject === chosen) : []
  const purposes = options?.purposes ?? []
  const canDetail = options !== null && (subjectTopics.length > 0 || purposes.length > 0)
  const suggestedFirst = <T extends { id: string }>(rows: T[], first: string[]) =>
    [...rows].sort((a, b) => Number(first.includes(b.id)) - Number(first.includes(a.id)))
  return (
    <fieldset className="min-w-0 space-y-2" aria-describedby={describedBy} data-testid="subject-picker">
      <legend className="text-meta font-semibold text-ink-700">
        Subject <span className="font-normal text-ink-500">(optional)</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {shown.map((c) => (
          <PickChip key={c.key} on={c.key === chosen} onClick={() => (c.key === chosen ? clear() : onChange(c.pick()))}>
            {c.label}
          </PickChip>
        ))}
        {(more || choices.length > shown.length) && (
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore((m) => !m)}
            className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
          >
            {more ? 'Fewer subjects' : 'More subjects'}
            <ChevronDown className={clsx('h-4 w-4 transition-transform', more && 'rotate-180')} aria-hidden="true" />
          </button>
        )}
      </div>
      {canDetail && (
        <div className="space-y-2">
          <button
            type="button"
            aria-expanded={detail}
            onClick={() => setDetail((d) => !d)}
            className="inline-flex min-h-11 items-center gap-1 text-meta font-semibold text-brand-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
          >
            Add detail (optional)
            <ChevronDown className={clsx('h-4 w-4 transition-transform', detail && 'rotate-180')} aria-hidden="true" />
          </button>
          {detail && (
            <div className="space-y-3 rounded-2xl bg-ink-50 p-3" data-testid="label-detail">
              {subjectTopics.length > 0 && (
                <div role="group" aria-label={`More specific, up to ${MAX_POST_TOPICS}`} className="space-y-1.5">
                  <p className="text-meta font-semibold text-ink-700">More specific (up to {MAX_POST_TOPICS})</p>
                  <div className="flex flex-wrap gap-2">
                    {suggestedFirst(subjectTopics, options?.suggested.topics ?? []).map((t) => {
                      const on = labels.topics.includes(t.id)
                      return (
                        <PickChip
                          key={t.id}
                          on={on}
                          disabled={!on && labels.topics.length >= MAX_POST_TOPICS}
                          onClick={() =>
                            onChange({
                              topic: value.topic,
                              labels: { ...labels, subject: chosen, topics: on ? labels.topics.filter((x) => x !== t.id) : [...labels.topics, t.id] },
                            })
                          }
                        >
                          {t.label}
                        </PickChip>
                      )
                    })}
                  </div>
                </div>
              )}
              {purposes.length > 0 && (
                <div role="group" aria-label="This post mainly" className="space-y-1.5">
                  <p className="text-meta font-semibold text-ink-700">This post mainly…</p>
                  <div className="flex flex-wrap gap-2">
                    {suggestedFirst(purposes, options?.suggested.purposes ?? []).map((x) => {
                      const on = labels.purpose === x.id
                      return (
                        <PickChip key={x.id} on={on} onClick={() => onChange({ topic: value.topic, labels: { ...labels, subject: chosen, purpose: on ? null : x.id } })}>
                          {x.label}
                        </PickChip>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </fieldset>
  )
}

/** Edit button and inline editor for the author's own post. */
export function EditPost({
  post,
  onEdited,
  open: controlled,
  onOpenChange,
}: {
  post: Post
  onEdited: (body: string) => void
  /** Controlled from the card's "···" menu: the editor shows while true, and there is no button of its own. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const api = useAppApi()
  const { meta, available, set } = usePostMeta(post.id)
  const topics = useTopicList()
  const labelOptions = usePostLabelOptions()
  const [own, setOwn] = useState(false)
  const open = controlled ?? own
  const setOpen = (o: boolean) => {
    setOwn(o)
    onOpenChange?.(o)
  }
  const [body, setBody] = useState(post.body)
  const [category, setCategory] = useState<PostCategory>(NO_CATEGORY)
  // The labels as they were when the editor opened (only a change is sent).
  const [before, setBefore] = useState<PostLabels>(NO_LABELS)
  const topic = category.topic
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const textId = useId()
  // Opened from the menu: start from the post as it is now.
  useEffect(() => {
    if (controlled && meta) start()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlled])
  function start() {
    setBody(post.body)
    setCategory({ topic: meta?.topic ?? '', labels: NO_LABELS })
    setBefore(NO_LABELS)
    setError(null)
    // The post's own labels, where there are any (null before 20270117000000).
    api.postCreatorLabels(post.id).then(
      (l) => {
        if (!l) return
        setBefore(l)
        setCategory((c) => ({ ...c, labels: l }))
      },
      () => undefined,
    )
  }
  if (!available || !meta || !post.isMine) return null
  const length = [...body.trim()].length
  const over = length > LIMITS.post
  if (!open && controlled !== undefined) return null
  if (!open)
    return (
      <button
        type="button"
        onClick={() => {
          start()
          setOpen(true)
        }}
        aria-label="Edit post"
        className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-500 hover:bg-ink-100 hover:text-ink-800"
      >
        <Pencil className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
    )
  async function save() {
    setBusy(true)
    setError(null)
    try {
      const nextTopic = topic || null
      await api.editPost(post.id, body, nextTopic)
      if (JSON.stringify(category.labels) !== JSON.stringify(before)) {
        try {
          await api.setPostLabels(post.id, category.labels)
        } catch (e) {
          if (!(e instanceof AppApiError && (e.code === 'not_available' || e.code === 'post_labels_unavailable'))) throw e
        }
      }
      const label = topics?.find((t) => t.slug === nextTopic)?.label ?? null
      const changed = body.trim() !== post.body || nextTopic !== meta?.topic
      set({ topic: nextTopic, topicLabel: label, ...(changed ? { editedAt: new Date().toISOString() } : {}) })
      onEdited(body.trim())
      setOpen(false)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="post-editor mt-3 w-full space-y-2" data-testid="post-editor">
      <label htmlFor={textId} className="sr-only">
        Edit your post
      </label>
      <textarea
        id={textId}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={3}
        className="block w-full resize-y rounded-2xl border border-ink-200 bg-white px-4 py-3 text-body leading-relaxed text-ink-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={clsx('text-meta tabular-nums', over ? 'font-semibold text-danger' : 'text-ink-500')}>
          {length}/{LIMITS.post}
        </span>
      </div>
      {topics && <SubjectPicker value={category} onChange={setCategory} topics={topics} options={labelOptions} />}
      <p className="text-meta text-ink-600">People will see that this post was edited. Photos can't be changed.</p>
      {error !== null && <ErrorNote error={error} />}
      <div className="flex gap-2">
        <button type="button" disabled={busy || over} onClick={save} className={buttonClass('primary', 'sm')}>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
        <button type="button" disabled={busy} onClick={() => setOpen(false)} className={buttonClass('secondary', 'sm')}>
          Cancel
        </button>
      </div>
    </div>
  )
}

/**
 * Share (SP-UX-001 UX-05, r2): one Share action opening a sheet for sharing
 * outside Splitpost only, each option stating its points exactly as the
 * approved register does (gam2-v1, from the server's schedule):
 *
 *   Share outside Splitpost  the tokenized public-preview link, through the
 *                            device's share sheet (copied where there is none).
 *   Copy link                the same link, channel copy_link.
 *
 * Sharing with your followers is Repost, its own action on the card
 * (RepostButton below), on the same server path as before (app_repost).
 *
 * The link is the public preview (/p/<id>, 20261204000000) with the sharer's
 * referral code (?r=) and, on someone else's post, their share token (?s=,
 * SP-GAM-003), which records the share; the click itself earns nothing. Before
 * the token function exists, or if it fails, the share is recorded after.
 * The confirmation never states a number of people. Points are said only
 * after the server confirms an award (useRecognize).
 */
/** What a verified share earns, and when (never from the click). */
export const SHARE_POINTS_NOTE = 'Sharing earns no points by itself. You earn Connection Points when someone you shared with opens it on Splitpost and engages with the post.'
/** SP-UX-002 (approved copy). */
export const REPOSTED_TOAST = 'Added to your Reposts.'
export const UNREPOSTED_TOAST = 'Repost undone.'


/** The register's UX-05 wording, with the server's figures. Null where the schedule isn't available. */
export function sharePointsText(schedule: PointsScheduleItem[] | null | undefined, cliqueHours?: number | null) {
  const repost = schedule?.find((s) => s.action === 'repost')
  const external = schedule?.find((s) => s.action === 'external_share')
  return {
    followers:
      repost && repost.general > 0
        ? `Earns ${fmtPoints(repost.general)} Connection Points when you share, once per post${repost.clique !== null ? ` (${fmtPoints(repost.clique)} in your Clique after ${fmtPoints(cliqueHours && cliqueHours > 0 ? cliqueHours : 24)} hours)` : ''}${
            repost.dailyLimit !== null ? `, within ${repost.dailyLimit} a day and the daily limits` : ', within the daily limits'
          }.`
        : null,
    outside:
      external && external.general > 0
        ? `Nothing for the share itself. Earns ${fmtPoints(external.general)} Connection Points only when another signed-in member opens it and engages with the post.`
        : null,
    copy:
      external && external.general > 0
        ? `Nothing for copying. Earns ${fmtPoints(external.general)} Connection Points only when another signed-in member opens it and engages with the post.`
        : null,
  }
}
const fmtPoints = (n: number) => n.toLocaleString('en-US')

const COPY_FAILED = Symbol('copy_failed')

type Busy = null | 'outside' | 'copy'

/**
 * Repost (SP-UX-001 r2): its own action again, as in familiar apps. One tap
 * reposts to your followers' Home (app_repost, the server path the Share
 * sheet's "Share with my followers" used); the icon turns cobalt and the
 * button is named "Reposted". Tap again, or Undo in the toast, to take it
 * back (app_unrepost). The server keeps one repost per member per post and
 * awards it once, so undoing and reposting again never adds a second card or
 * a second award. Not on your own posts (the server refuses them): the action
 * stays in its place, unavailable, so the row never shifts. Hidden before the
 * content migration, as Share is.
 */
export function RepostButton({ post }: { post: Post }) {
  const api = useAppApi()
  const recognize = useRecognize()
  const toast = useToast()
  const { meta, available, set } = usePostMeta(post.id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const reposted = meta?.repostedByMe === true
  const count = meta?.repostCount ?? 0
  const latest = useRef({ reposted, count })
  latest.current = { reposted, count }
  const toggle = useCallback(
    async (to: boolean) => {
      if (busy || !meta) return
      setBusy(true)
      setError(null)
      const before = { repostedByMe: latest.current.reposted, repostCount: latest.current.count }
      if (before.repostedByMe === to) return setBusy(false)
      set({ repostedByMe: to, repostCount: Math.max(0, before.repostCount + (to ? 1 : -1)) })
      try {
        await (to ? api.repost(post.id) : api.unrepost(post.id))
        if (!to) {
          toast({ tone: 'info', title: UNREPOSTED_TOAST })
          return
        }
        toast({ tone: 'success', title: REPOSTED_TOAST, action: { label: 'Undo', onClick: () => void toggleRef.current(false) } })
        // Points only once the server confirms the award: beside the button (UX-41), or in their own toast where it can't float.
        const confirmed = await recognize({ postId: post.id, action: 'repost' }, { silent: true })
        if (confirmed && !confirmed.floated)
          toast(
            confirmed.points > 0
              ? { tone: 'earn', title: confirmed.title, body: confirmed.detail || undefined, points: confirmed.points }
              : { tone: 'info', title: confirmed.title, body: confirmed.detail || undefined },
          )
      } catch (e) {
        set(before)
        setError(e)
      } finally {
        setBusy(false)
      }
    },
    [api, busy, meta, post.id, recognize, set, toast],
  )
  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  if (!available) return null
  if (post.isMine)
    return (
      <span className={clsx(actionClass, 'cursor-default opacity-50 hover:bg-transparent')} title="You can't repost your own post" data-testid="repost-action" data-state="own">
        <Repeat2 className="size-5" aria-hidden="true" />
        {count > 0 && <span className="tabular-nums" aria-hidden="true">{count}</span>}
        <span className="sr-only">{count > 0 ? `${count} ${count === 1 ? 'repost' : 'reposts'}` : 'Reposts'}</span>
      </span>
    )
  return (
    <>
      <button
        type="button"
        disabled={busy || !meta}
        aria-pressed={reposted}
        onClick={() => void toggle(!reposted)}
        title={reposted ? 'Reposted (tap to undo)' : 'Repost to your followers'}
        className={clsx(actionClass, 'relative', reposted && 'text-brand-600')}
        data-testid="repost-action"
        data-state={reposted ? 'reposted' : 'not-reposted'}
      >
        <PointsFloat target={{ postId: post.id, action: 'repost' }} />
        <Repeat2 className={clsx('size-5', reposted && 'stroke-[2.6]')} aria-hidden="true" />
        {/* Named "Reposted, 2 reposts" or "Repost" (WCAG 2.5.3: the visible count is in the name). */}
        <span className="sr-only">{`${reposted ? 'Reposted' : 'Repost'}${count > 0 ? ', ' : ''}`}</span>
        {count > 0 && (
          <>
            <span className="tabular-nums">{count}</span>
            <span className="sr-only">{count === 1 ? ' repost' : ' reposts'}</span>
          </>
        )}
      </button>
      {error !== null && (
        <span className="sr-only" role="alert">
          {messageFor(error)}
        </span>
      )}
    </>
  )
}

export function ShareAction({ post }: { post: Post }) {
  const features = useFeatures()
  const api = useAppApi()
  const recognize = useRecognize()
  const toast = useToast()
  const connection = useConnection()
  const schedule = connection?.schedule
  const { available } = usePostMeta(post.id)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<unknown>(null)
  const [previewsOff, setPreviewsOff] = useState(false)
  const close = useCallback(() => {
    setOpen(false)
    setError(null)
  }, [])
  // Your own post: say before sharing if only members can open the link.
  useEffect(() => {
    if (!open || !post.isMine) return
    let live = true
    api.publicPreviewsAllowed().then(
      (a) => live && setPreviewsOff(a === false),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [open, post.isMine, api])
  // Before the content migration the card had no Share (today's behaviour); without public links there is nothing to share outside.
  if (!available || !features.sharing) return null
  // UX-41: no points claims while points are paused.
  const points = post.isMine || connection?.paused ? { followers: null, outside: null, copy: null } : sharePointsText(schedule, connection?.progress?.cliqueMinAgeHours)
  const first = post.author.displayName.split(/\s+/)[0] || post.author.displayName

  /** The tokenized link for this share (null token before the function exists, or on your own post). */
  async function link(channel: 'copy_link' | 'share_sheet') {
    let code: string | null = null
    try {
      code = await api.myReferralCode()
    } catch {
      code = null
    }
    let token: string | null = null
    if (!post.isMine) {
      try {
        token = await api.shareLink(post.id, channel)
      } catch {
        token = null
      }
    }
    const query = new URLSearchParams()
    if (code) query.set('r', code)
    if (token) query.set('s', token)
    const qs = query.toString()
    return { url: `${window.location.origin}/p/${post.id}${qs ? `?${qs}` : ''}`, token }
  }

  function afterShare(token: string | null, channel: 'copy_link' | 'share_sheet') {
    const title = channel === 'copy_link' ? 'Link copied' : 'Link shared'
    if (token) {
      toast({ tone: 'success', title, body: connection?.paused ? undefined : SHARE_POINTS_NOTE })
      return
    }
    toast({ tone: 'success', title })
    void api.recordShare(post.id, channel).then(
      async () => {
        const confirmed = await recognize({ postId: post.id, action: 'external_share' }, { silent: true })
        if (confirmed && confirmed.points > 0) toast({ tone: 'earn', title: confirmed.title, body: confirmed.detail || undefined, points: confirmed.points })
      },
      () => undefined,
    )
  }

  async function copy(url: string) {
    const nav: Navigator | undefined = typeof navigator === 'undefined' ? undefined : navigator
    if (!nav?.clipboard) throw new Error('no clipboard')
    await nav.clipboard.writeText(url)
  }

  async function shareOutside() {
    if (busy) return
    setBusy('outside')
    setError(null)
    const nav: Navigator | undefined = typeof navigator === 'undefined' ? undefined : navigator
    const sheet = !!nav && typeof nav.share === 'function'
    const channel: 'copy_link' | 'share_sheet' = sheet ? 'share_sheet' : 'copy_link'
    try {
      const { url, token } = await link(channel)
      if (sheet) {
        try {
          await nav!.share({ title: `A post by ${post.author.displayName} on Splitpost`, url })
        } catch {
          return // cancelled: nothing was shared
        }
      } else await copy(url)
      setOpen(false)
      afterShare(token, channel)
    } catch {
      setError(COPY_FAILED)
    } finally {
      setBusy(null)
    }
  }

  async function copyLink() {
    if (busy) return
    setBusy('copy')
    setError(null)
    try {
      const { url, token } = await link('copy_link')
      await copy(url)
      setOpen(false)
      afterShare(token, 'copy_link')
    } catch {
      setError(COPY_FAILED)
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label="Share"
        title="Share"
        className={actionClass}
        data-testid="share-action"
      >
        <ShareIcon className="size-5" aria-hidden="true" />
      </button>
      <Sheet
        open={open}
        onClose={close}
        title={post.isMine ? 'Share your post' : `Share ${first}'s post`}
        description={post.isMine ? 'Your name stays on it wherever it goes.' : `${post.author.displayName} stays credited wherever it goes.`}
      >
        <div className="space-y-3" data-testid="share-sheet">
          {previewsOff && (
            <p role="status" className="rounded-media bg-paper px-3.5 py-2.5 text-meta text-ink-700 ring-1 ring-hairline" data-testid="share-notice">
              You switched public previews off, so only members can open this link. You can switch them back on in{' '}
              <Link to="/app/settings/privacy" className="font-semibold text-brand-700 underline">
                Privacy, sharing and ads
              </Link>
              .
            </p>
          )}
          <ShareOption
              icon={<ExternalLink className="size-5" />}
              title="Share outside Splitpost"
              lede={post.isMine ? 'A link to your post, through your device’s share options.' : null}
              body={points.outside}
              busy={busy === 'outside'}
              disabled={busy !== null}
              onClick={() => void shareOutside()}
              testId="share-outside"
            />
          <ShareOption
              icon={<LinkIcon className="size-5" />}
              title="Copy link"
              lede={post.isMine ? 'A link to your post, to paste anywhere.' : 'A link credited to you.'}
              body={points.copy}
              busy={busy === 'copy'}
              disabled={busy !== null}
              onClick={() => void copyLink()}
              testId="share-copy"
            />
          {!post.isMine && (
            <p className="m-0 flex items-center gap-1.5 text-caption text-sp-muted" data-testid="share-repost-hint">
              <Repeat2 className="size-4 shrink-0" aria-hidden="true" />
              To put it in your followers' Home, use Repost on the post.
            </p>
          )}
          {error === COPY_FAILED ? (
            <Message tone="error">Couldn't copy the link. Try again, or copy it from your browser's address bar after opening the post.</Message>
          ) : (
            error !== null && <ErrorNote error={error} />
          )}
          <button type="button" onClick={close} className={clsx(buttonClass('tint'), 'w-full')}>
            Cancel
          </button>
        </div>
      </Sheet>
    </>
  )
}

function ShareOption({
  icon,
  title,
  lede,
  body,
  busy,
  disabled,
  pressed,
  onClick,
  testId,
}: {
  icon: ReactNode
  title: string
  lede?: string | null
  body: string | null
  busy: boolean
  disabled: boolean
  pressed?: boolean
  onClick: () => void
  testId: string
}) {
  // The preview's .option: a 40px icon well, the title at 15px and one muted 13px line.
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-pressed={pressed}
      data-testid={testId}
      className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-media border border-hairline bg-transparent px-3.5 py-3 text-left text-sp-ink transition-colors duration-150 ease-out hover:bg-paper disabled:cursor-default disabled:opacity-60"
    >
      <span className={clsx('grid size-10 place-items-center rounded-xl [&_svg]:size-5', pressed ? 'bg-brand-600 text-white' : 'bg-sp-secondary-tint text-brand-600')} aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-body font-bold leading-normal">{busy ? `${title}…` : title}</span>
        <span className="block text-meta leading-normal text-sp-muted">
          {lede}
          {lede && body ? ' ' : ''}
          {body && <span data-testid="share-points">{body}</span>}
        </span>
      </span>
    </button>
  )
}

/**
 * Settings: public previews of my posts (20261204000000), on by default since
 * BL-006 (20261222000000). Switching off takes effect at once. Hidden before
 * the migration. Previews also need Splitpost to open them project-wide.
 */
export function PublicPreviewsSetting() {
  const api = useAppApi()
  const [allowed, setAllowed] = useState<boolean | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const id = useId()
  useEffect(() => {
    let live = true
    api.publicPreviewsAllowed().then(
      (a) => live && setAllowed(a),
      () => live && setAllowed(null),
    )
    return () => {
      live = false
    }
  }, [api])
  if (allowed === undefined || allowed === null) return null
  async function change(next: boolean) {
    // Shown at once; put back if saving fails.
    const before = allowed
    setAllowed(next)
    setBusy(true)
    setError(null)
    try {
      await api.setPublicPreviews(next)
    } catch (e) {
      setAllowed(before)
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section data-testid="public-previews-setting">
    <Card className="mt-4 p-5">
      <h2 className="font-display text-lg font-bold text-ink-900">Sharing outside Splitpost</h2>
      <p className="mt-2 text-body leading-relaxed text-ink-700">
        Public previews are on unless you switch them off. When you or someone else shares one of your posts outside Splitpost, people who aren't members can open
        the link and see a public preview: the post's text, when it was posted, its topic and your name and username. They never see photos or videos, comments,
        likes or anything about other members, and posts that are deleted, hidden by moderation or under review are never shown. Switch previews off at any time
        and they stop straight away. Splitpost turns previews on for visitors only when the pilot opens to the public.
      </p>
      <label htmlFor={id} className="mt-3 flex items-start gap-3 text-body font-semibold text-ink-900">
        <input id={id} type="checkbox" checked={allowed} disabled={busy} onChange={(e) => void change(e.target.checked)} className="mt-1 h-4 w-4 accent-brand-600" />
        <span>Allow public previews of my posts</span>
      </label>
      <p className="mt-1 pl-7 text-meta text-ink-600">{allowed ? 'On: shared links to your posts show a public preview.' : 'Off: only members can open links to your posts.'}</p>
      {error !== null && <ErrorNote error={error} />}
    </Card>
    </section>
  )
}

/** After joining from a preview, offer to follow the creator the member came for (never automatic). */
export function JoinedForPrompt() {
  const [who, setWho] = useState<{ username: string; displayName: string } | null>(null)
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem('splitpost.join_for')
      const v = raw ? (JSON.parse(raw) as { username?: unknown; displayName?: unknown; at?: unknown }) : null
      if (v && typeof v.username === 'string' && typeof v.displayName === 'string' && typeof v.at === 'number' && Date.now() - v.at < 7 * 86400000) {
        setWho({ username: v.username, displayName: v.displayName })
      }
    } catch {
      setWho(null)
    }
  }, [])
  if (!who) return null
  const dismiss = () => {
    try {
      window.localStorage.removeItem('splitpost.join_for')
    } catch {
      // ignore
    }
    setWho(null)
  }
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-brand-50 px-4 py-3 ring-1 ring-brand-100" data-testid="joined-for">
      <p className="text-body text-brand-900">
        You came to Splitpost for <strong>{who.displayName}</strong>. Follow them to see their posts on Home.
      </p>
      <div className="flex gap-2">
        <Link to={`/app/u/${who.username}`} onClick={dismiss} className={buttonClass('primary', 'sm')}>
          See {who.displayName}
        </Link>
        <button type="button" onClick={dismiss} className={buttonClass('ghost', 'sm')}>
          Not now
        </button>
      </div>
    </div>
  )
}
