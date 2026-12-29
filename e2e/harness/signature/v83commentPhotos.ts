// TEST ONLY (never deployed): Splitpost v8.3 photos in comments on top of the premium scenario (?sp=premium), with
// &cp=1: comment_photos is on, and Priya's market haul (the lead post) opens a conversation with a landscape photo
// comment (Lena's, words and a description), a photo-only portrait comment (Marcus's) and a photo-only reply (Noor's,
// portrait) under Lena's. Its photo button attaches a chosen picture; sending waits a moment at each step so the
// progress and Cancel can be seen, then adds the comment here. &cpfail=limit refuses the upload as at the daily limit.
// Without &cp the switch is absent, as on member Production before the release. Repo sample photos only; nothing is
// sent anywhere.
import type { AppApi, Conversation, ConversationComment, Features, PhotoLinks } from '../../../src/app/api'
import { AppApiError } from '../../../src/app/api'

type Person = { id: string; username: string; displayName: string }

export const V83_CP_LANDSCAPE = '00000000-0000-4000-c000-000000000831'
export const V83_CP_PORTRAIT = '00000000-0000-4000-c000-000000000832'
export const V83_CP_REPLY = '00000000-0000-4000-c000-000000000833'
const PLAIN = '00000000-0000-4000-c000-000000000834'

const SRC: Record<string, string> = {
  [V83_CP_LANDSCAPE]: '/media/tour/posts/theo-trail.jpg',
  [V83_CP_PORTRAIT]: '/media/studio-light.jpg',
  [V83_CP_REPLY]: '/media/fractal-dive.jpg',
}

export function withV83CommentPhotos(api: Partial<AppApi>, x: { leadId: string; me: Person; lena: Person; marcus: Person; noor: Person; ago: (h: number) => string }): Partial<AppApi> {
  const q = new URLSearchParams(window.location.search)
  if (q.get('cp') !== '1') return api
  const features = api.features!
  const comment = (id: string, author: Person, body: string, h: number, over: Partial<ConversationComment> = {}): ConversationComment => ({
    id, parentId: null, rootId: null, author, replyTo: null, body, createdAt: x.ago(h), isMine: author.id === x.me.id, hidden: false, ...over,
  })
  const comments: ConversationComment[] = [
    comment(V83_CP_LANDSCAPE, x.lena, 'Same trail last spring! The light on the ridge was unreal.', 0.25, { media: { kind: 'photo', width: 1200, height: 900, description: 'A ridge trail at first light' } }),
    comment(V83_CP_REPLY, x.noor, '', 0.15, { parentId: V83_CP_LANDSCAPE, rootId: V83_CP_LANDSCAPE, replyTo: x.lena, media: { kind: 'photo', width: 544, height: 680, description: null } }),
    comment(V83_CP_PORTRAIT, x.marcus, '', 0.2, { media: { kind: 'photo', width: 720, height: 900, description: null } }),
    comment(PLAIN, x.noor, 'Which stall had the figs?', 0.1),
  ]
  const urls = new Map<string, string>()
  const wait = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, ms)
      signal?.addEventListener('abort', () => {
        clearTimeout(t)
        reject(new AppApiError('cancelled'))
      })
    })
  let pending: { url: string; width: number; height: number } | null = null
  return {
    ...api,
    features: async () => ({ ...((await features()) as Features), commentPhotos: true }),
    conversation: async (postId: string): Promise<Conversation | null> =>
      postId === x.leadId
        ? { postId, enabled: true, isCreator: false, state: 'none', readAt: x.ago(1), unread: 0, pinnedId: null, comments: [...comments] }
        : ((await api.conversation?.(postId)) ?? null),
    markConversationRead: async () => undefined,
    setConversationState: async () => undefined,
    commentPhotoLinks: async (ids: string[]) =>
      Object.fromEntries(ids.flatMap((i): [string, PhotoLinks][] => {
        const src = SRC[i] ?? urls.get(i)
        return src ? [[i, { feed: src, full: src }]] : []
      })),
    uploadCommentPhoto: async (jpeg: Blob, signal?: AbortSignal) => {
      await wait(1500, signal)
      if (q.get('cpfail') === 'limit') throw new AppApiError('comment_photo_limit')
      const url = URL.createObjectURL(jpeg)
      const size = await new Promise<{ width: number; height: number }>((resolve) => {
        const img = new Image()
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight })
        img.onerror = () => resolve({ width: 1200, height: 900 })
        img.src = url
      })
      pending = { url, ...size }
      return { uploadId: 'sample-upload', ...size }
    },
    addCommentPhoto: async (_postId: string, body: string, _requestId: string, _uploadId: string, parentId?: string | null, description?: string | null) => {
      await wait(800)
      const id = `00000000-0000-4000-c000-${String(900 + comments.length).padStart(12, '0')}`
      const parent = parentId ? comments.find((c) => c.id === parentId) : null
      if (pending) urls.set(id, pending.url)
      comments.push(comment(id, x.me, body, 0, {
        isMine: true,
        parentId: parent?.id ?? null,
        rootId: parent ? (parent.rootId ?? parent.id) : null,
        replyTo: parent?.author ?? null,
        media: { kind: 'photo', width: pending?.width ?? 1200, height: pending?.height ?? 900, description: description ?? null },
      }))
      pending = null
      return id
    },
    addConversationComment: async (_postId: string, body: string, _requestId: string, parentId?: string | null) => {
      const id = `00000000-0000-4000-c000-${String(900 + comments.length).padStart(12, '0')}`
      const parent = parentId ? comments.find((c) => c.id === parentId) : null
      comments.push(comment(id, x.me, body, 0, { isMine: true, parentId: parent?.id ?? null, rootId: parent ? (parent.rootId ?? parent.id) : null, replyTo: parent?.author ?? null }))
      return id
    },
  } as Partial<AppApi>
}
