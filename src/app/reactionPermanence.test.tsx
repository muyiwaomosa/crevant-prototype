// @vitest-environment jsdom
// SP-PRODUCT-005C (reaction_permanence; docs/sp-product-005/PERMANENCE-DESIGN.md): the member screens. The reaction card
// for every original state (switch on), exactly today's card with the switch off whatever the server sends, the
// fallbacks when the new fields are absent (member Production), the creator's "Keep reactions" setting, the author's
// acceptance at publication with the notice version the API records, and nothing implying a split or earnings while
// live_points is off.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import { AppApiError, type AppApi, type Features, type Post, type PostMeta, type PostReaction, type PostReactionInfo, type ReactionOriginal } from './api'
import { AppApiProvider } from './AppApiContext'
import { PostMetaProvider } from './content'
import { PostItem } from './components'
import { ToastProvider } from '../components/ui'
import { UploadReaction } from './reactionFlow'
import { resetReactionTipForTests, reactionSplitCase, reactionSplitCopy } from './reactionIcon'
import { PERMANENCE_COPY, PERMANENCE_NOTICE_VERSION, PermanenceSettingPanel, permanenceDisplay } from './reactionPermanence'

vi.mock('./videoPrep', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./videoPrep')>()),
  prepareAndUpload: vi.fn(async () => ({ uploadId: 'u1' })),
}))

beforeEach(() => {
  window.localStorage.clear()
  resetReactionTipForTests()
  HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve()) as unknown as HTMLMediaElement['play']
  HTMLMediaElement.prototype.pause = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const features = (over: Partial<Features>) =>
  vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...over }) as Features)

function show(over: Partial<AppApi>, node: ReactNode) {
  const api = new Proxy(over, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null),
  }) as AppApi
  return render(
    <MemoryRouter initialEntries={['/app']}>
      <AppApiProvider api={api}>
        <ToastProvider>
          <PostMetaProvider>
            <Routes>
              <Route path="*" element={node} />
            </Routes>
          </PostMetaProvider>
        </ToastProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

const O = '11111111-1111-4111-8111-111111111111'
const T = '22222222-2222-4222-8222-222222222222'
const grace = { id: 'g1', username: 'grace', displayName: 'Grace Ade' }
const rosa = { id: 'r1', username: 'rosa', displayName: 'Rosa Diaz' }
const post = (id: string, over: Partial<Post> = {}): Post => ({
  id,
  author: rosa,
  body: 'My take on it',
  createdAt: '2026-12-12T10:00:00Z',
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  authorInMyClique: false,
  isMine: false,
  ...over,
})
const info = (over: Partial<PostReactionInfo>): PostReactionInfo => ({ takes: 0, takeAllowed: false, reaction: null, ...over })
const meta = () => ({ repostedByMe: false, repostCount: 0, savedByMe: false }) as unknown as PostMeta
const textOriginal: ReactionOriginal = { id: O, author: grace, body: 'The original', createdAt: '2026-12-11T10:00:00Z', media: null }
const keptOriginal: ReactionOriginal = { ...textOriginal, body: 'As it was', retained: true, media: { kind: 'photo', width: 640, height: 480, description: 'A loaf' } }

/** The reaction as the server sends it for each original state (after toPostReactions), and as it reads without the new fields. */
const STATES: Record<string, { withFields: PostReaction; without: PostReaction }> = {
  active: {
    withFields: { state: 'available', originalCreator: grace, original: textOriginal, originalState: 'active', permanent: false },
    without: { state: 'available', originalCreator: grace, original: textOriginal },
  },
  deleted_by_creator: {
    withFields: { state: 'available', originalCreator: grace, original: keptOriginal, originalState: 'deleted_by_creator', permanent: true },
    without: { state: 'available', originalCreator: grace, original: { ...keptOriginal, retained: undefined } },
  },
  account_deleted: {
    withFields: {
      state: 'removed',
      originalCreator: null,
      original: null,
      originalState: 'account_deleted',
      permanent: true,
      formerOriginal: { id: O, body: 'Kept words', createdAt: '2026-12-11T10:00:00Z', media: null },
    },
    without: { state: 'removed', originalCreator: null, original: null },
  },
  removed_by_moderation: {
    withFields: { state: 'removed', originalCreator: grace, original: null, originalState: 'removed_by_moderation', permanent: false },
    without: { state: 'removed', originalCreator: grace, original: null },
  },
  removed_on_request: {
    withFields: { state: 'removed', originalCreator: grace, original: null, originalState: 'removed_on_request', permanent: true },
    without: { state: 'removed', originalCreator: grace, original: null },
  },
  removal_reversed: {
    withFields: { state: 'available', originalCreator: grace, original: textOriginal, originalState: 'removal_reversed', permanent: false },
    without: { state: 'available', originalCreator: grace, original: textOriginal },
  },
}

function cardApi(f: Partial<Features>, reaction: PostReaction) {
  return {
    livePointsInstalled: async () => true, // these databases have the engine
    features: features({ reactions: true, reactionsAvailable: true, ...f }),
    postReactions: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, id === T ? info({ reaction }) : info({ takeAllowed: true })]))),
    postMeta: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, meta()]))),
    takeSegments: vi.fn(async () => ({})),
    takeClipLinks: vi.fn(async () => ({})),
    postPhotos: vi.fn(async () => ({})),
  }
}

/** The card's markup without generated ids, so two renders of the same card compare equal. */
function markup(): string {
  const clone = screen.getByRole('article').cloneNode(true) as HTMLElement
  for (const el of [clone, ...Array.from(clone.querySelectorAll('*'))]) {
    for (const a of ['id', 'aria-controls', 'aria-describedby', 'aria-labelledby', 'clip-path']) el.removeAttribute(a)
  }
  return clone.innerHTML.replace(/<clipPath[^>]*>/g, '<clipPath>')
}
const settle = () => new Promise((r) => setTimeout(r, 30))
async function renderCard(f: Partial<Features>, reaction: PostReaction) {
  const api = cardApi(f, reaction)
  show(api, <PostItem post={post(T)} />)
  await waitFor(() => expect(api.features).toHaveBeenCalled())
  await waitFor(() => expect(api.postReactions).toHaveBeenCalled())
  // SP-PRODUCT-007 (Floating): a reaction to a photo or video original shows the immersive view, a text one the card.
  await screen.findByTestId(f.reactionIdentity ? /^reaction-(split-card|immersive)$/ : 'reaction-embed')
  await settle()
  return markup()
}
const article = () => screen.getByRole('article').textContent ?? ''

describe('005C: switch off, every card is exactly as today, whatever the server sends', () => {
  for (const identity of [false, true]) {
    for (const [name, s] of Object.entries(STATES)) {
      it(`${name}, reaction_identity ${identity ? 'on' : 'off'}: the same markup with and without the new fields`, async () => {
        const base = identity ? { reactionIdentity: true } : {}
        const before = await renderCard(base, s.without)
        cleanup()
        const after = await renderCard(base, s.withFields)
        expect(after).toBe(before)
        expect(screen.queryByTestId('reaction-permanence-note')).toBeNull()
        expect(screen.queryByTestId('reaction-kept-original')).toBeNull()
        expect(article()).not.toContain(PERMANENCE_COPY.formerMember)
        expect(article()).not.toContain(PERMANENCE_COPY.removed)
      })
    }
  }
})

describe('005C: switch on, the fields absent (member Production): as today', () => {
  for (const identity of [false, true]) {
    for (const [name, s] of Object.entries(STATES)) {
      it(`${name}, reaction_identity ${identity ? 'on' : 'off'}: no originalState, so today's card`, async () => {
        const base = identity ? { reactionIdentity: true } : {}
        const today = await renderCard(base, s.without)
        cleanup()
        const on = await renderCard({ ...base, reactionPermanence: true }, s.without)
        expect(on).toBe(today)
      })
    }
  }

  it('permanenceDisplay: null with the switch off, without a state, for active and reversed, and when nothing was kept', () => {
    for (const s of Object.values(STATES)) expect(permanenceDisplay(s.withFields, false)).toBeNull()
    for (const s of Object.values(STATES)) expect(permanenceDisplay(s.without, true)).toBeNull()
    expect(permanenceDisplay(STATES.active.withFields, true)).toBeNull()
    expect(permanenceDisplay(STATES.removal_reversed.withFields, true)).toBeNull()
    // A reaction that is not permanent: the original is gone and nothing was kept, so today's "no longer available".
    expect(permanenceDisplay({ state: 'removed', originalCreator: grace, original: null, originalState: 'deleted_by_creator', permanent: false }, true)).toBeNull()
    expect(permanenceDisplay({ state: 'removed', originalCreator: null, original: null, originalState: 'account_deleted', permanent: false }, true)).toBeNull()
    expect(permanenceDisplay(null, true)).toBeNull()
  })
})

describe('005C: switch on, the card for each original state (Signature Split Card)', () => {
  const on = { reactionIdentity: true, reactionPermanence: true }

  it('deleted_by_creator: the kept caption and photo, credited to the creator, unlinked, with the note', async () => {
    show(cardApi(on, STATES.deleted_by_creator.withFields), <PostItem post={post(T)} />)
    // The features may arrive after a first render (the app caches them per session), so wait for the state.
    await waitFor(() => expect(screen.getByTestId('reaction-split-card').dataset.permanence).toBe('kept'))
    const card = screen.getByTestId('reaction-split-card')
    const section = within(card).getByTestId('reaction-split-original')
    expect(section.getAttribute('aria-label')).toBe('Original by Grace Ade')
    expect(within(section).getByTestId('reaction-kept-caption').textContent).toBe('Original post: As it was')
    expect(within(section).getByTestId('reaction-kept-media').dataset.kind).toBe('photo')
    expect(within(section).getByTestId('reaction-permanence-note').textContent).toBe('Grace Ade deleted this post. It stays here because they allowed reactions to keep it.')
    // Nothing links to the deleted post's page.
    expect(section.querySelector(`a[href="/app/post/${O}"]`)).toBeNull()
    expect(within(section).getByText('Grace Ade')).toBeTruthy()
  })

  it('account_deleted: the authorless snapshot, never the deleted member\'s name, avatar or link', async () => {
    show(cardApi(on, STATES.account_deleted.withFields), <PostItem post={post(T)} />)
    // The features may arrive after a first render (the app caches them per session), so wait for the state.
    await waitFor(() => expect(screen.getByTestId('reaction-split-card').dataset.permanence).toBe('former'))
    const card = screen.getByTestId('reaction-split-card')
    const section = within(card).getByTestId('reaction-split-original')
    expect(section.getAttribute('aria-label')).toBe('Original by a former member')
    expect(within(section).getByTestId('reaction-kept-caption').textContent).toContain('Kept words')
    expect(within(section).getByTestId('reaction-permanence-note').textContent).toBe('Original by a former member.')
    // No profile link, no avatar image, no name in the original's section.
    expect(section.querySelectorAll('a')).toHaveLength(0)
    expect(section.querySelector('img')).toBeNull()
    expect(section.textContent).not.toContain('Grace')
  })

  for (const reason of ['removed_by_moderation', 'removed_on_request'] as const) {
    it(`${reason}: a neutral removed state, nothing of the original and no one named`, async () => {
      show(cardApi(on, STATES[reason].withFields), <PostItem post={post(T)} />)
      // The features may arrive after a first render (the app caches them per session), so wait for the state.
      await waitFor(() => expect(screen.getByTestId('reaction-split-card').dataset.permanence).toBe('removed'))
      const card = screen.getByTestId('reaction-split-card')
      const section = within(card).getByTestId('reaction-split-original')
      const gone = within(section).getByTestId('reaction-original-gone')
      expect(gone.textContent).toBe('The original post was removed.')
      expect(gone.dataset.reason).toBe(reason)
      expect(section.textContent).not.toContain('Grace')
      expect(section.querySelectorAll('a')).toHaveLength(0)
      // The same words for both reasons: a viewer can't tell moderation from a privacy request.
      expect(section.textContent).not.toMatch(/moderat|privacy|request/i)
    })
  }

  for (const name of ['active', 'removal_reversed'] as const) {
    it(`${name}: as today (the live original, linked)`, async () => {
      const today = await renderCard({ reactionIdentity: true }, STATES[name].without)
      cleanup()
      expect(await renderCard(on, STATES[name].withFields)).toBe(today)
      expect(screen.getByTestId('reaction-original').getAttribute('href')).toBe(`/app/post/${O}`)
    })
  }
})

describe('005C: switch on, the card for each original state (reaction_identity off: the classic card)', () => {
  const on = { reactionPermanence: true }

  it('deleted_by_creator: the kept original, unlinked, with the note', async () => {
    show(cardApi(on, STATES.deleted_by_creator.withFields), <PostItem post={post(T)} />)
    const block = await screen.findByTestId('reaction-kept-original')
    expect(block.dataset.permanence).toBe('kept')
    expect(block.getAttribute('aria-label')).toBe('Original by Grace Ade')
    expect(within(block).getByTestId('reaction-permanence-note').textContent).toBe(PERMANENCE_COPY.deleted('Grace Ade'))
    expect(block.querySelector('a')).toBeNull()
    expect(screen.getByTestId('reaction-attribution').textContent).toContain('A reaction to a post by Grace Ade')
  })

  it('account_deleted: the snapshot with no author, no attribution line', async () => {
    show(cardApi(on, STATES.account_deleted.withFields), <PostItem post={post(T)} />)
    const block = await screen.findByTestId('reaction-kept-original')
    expect(block.getAttribute('aria-label')).toBe('Original by a former member')
    expect(block.textContent).toContain('Kept words')
    expect(block.textContent).toContain('Original by a former member.')
    expect(screen.queryByTestId('reaction-attribution')).toBeNull()
    expect(block.querySelector('a')).toBeNull()
  })

  it('removed_by_moderation and removed_on_request: the neutral line, no attribution', async () => {
    for (const reason of ['removed_by_moderation', 'removed_on_request'] as const) {
      show(cardApi(on, STATES[reason].withFields), <PostItem post={post(T)} />)
      const gone = await screen.findByTestId('reaction-original-gone')
      expect(gone.textContent).toBe('The original post was removed.')
      expect(screen.queryByTestId('reaction-attribution')).toBeNull()
      expect(article()).not.toContain('Grace')
      cleanup()
    }
  })
})

describe('005C: nothing implies a 50/50 split or earnings while live_points is off', () => {
  const NO_EARNINGS = /50\s*\/\s*50|50%|100%|split|points|earn|withheld/i

  for (const [name, s] of Object.entries(STATES)) {
    it(`${name}: no split indicator and no earning words on the card`, async () => {
      show(cardApi({ reactionIdentity: true, reactionPermanence: true }, s.withFields), <PostItem post={post(T)} />)
      await screen.findByTestId('reaction-split-card')
      await settle()
      expect(screen.queryByTestId('reaction-split-badge')).toBeNull()
      expect(article()).not.toMatch(NO_EARNINGS)
    })
  }

  it('none of the permanence copy mentions points, a split or earnings', () => {
    const all = [PERMANENCE_COPY.settingLabel, PERMANENCE_COPY.settingDetail, PERMANENCE_COPY.offer('Grace'), PERMANENCE_COPY.keep, PERMANENCE_COPY.dontKeep, PERMANENCE_COPY.deleted('Grace'), PERMANENCE_COPY.formerMember, PERMANENCE_COPY.removed]
    for (const text of all) expect(text).not.toMatch(NO_EARNINGS)
  })

  it('the publish step with the offer: no note and nothing about earning', async () => {
    await write(flowApi({ reactionPermanence: true, reactionIdentity: true }), true)
    await screen.findByTestId('permanence-offer')
    expect(document.body.textContent ?? '').not.toMatch(NO_EARNINGS)
    expect(screen.queryByTestId('reaction-points-note')).toBeNull()
  })

  it('the setting: nothing about earning', async () => {
    show(settingApi({ available: true, keep: false, noticeVersion: PERMANENCE_NOTICE_VERSION }), <PermanenceSettingPanel />)
    await screen.findByTestId('permanence-setting')
    expect(document.body.textContent ?? '').not.toMatch(NO_EARNINGS)
  })

  it('live_points on: the allocation follows the server state only with the switch on (D4: a privacy request like a deletion)', async () => {
    // Off: as before (the original is gone, so no allocation for its creator).
    expect(reactionSplitCase(STATES.deleted_by_creator.withFields)).toBe('active')
    expect(reactionSplitCase(STATES.removed_by_moderation.withFields)).toBe('unknown')
    // On: the same source as the live engine.
    expect(reactionSplitCase(STATES.active.withFields, true)).toBe('active')
    expect(reactionSplitCase(STATES.removal_reversed.withFields, true)).toBe('active')
    expect(reactionSplitCase(STATES.deleted_by_creator.withFields, true)).toBe('deleted')
    expect(reactionSplitCase(STATES.account_deleted.withFields, true)).toBe('deleted')
    expect(reactionSplitCase(STATES.removed_by_moderation.withFields, true)).toBe('moderated')
    expect(reactionSplitCase(STATES.removed_on_request.withFields, true)).toBe('request')
    // Without the field, as before even with the switch on.
    expect(reactionSplitCase(STATES.removed_by_moderation.without, true)).toBe('unknown')
    const request = reactionSplitCopy('request', 'Rosa Diaz', null)
    expect(request.shares).toEqual([{ who: 'Rosa Diaz', role: 'Reaction', share: '100%' }])
    expect(request.detail).not.toMatch(/privacy|request|voluntar/i)

    show(cardApi({ reactionIdentity: true, reactionPermanence: true, livePoints: true }, STATES.account_deleted.withFields), <PostItem post={post(T)} />)
    const chip = await screen.findByTestId('reaction-split-badge')
    expect(chip.dataset.case).toBe('deleted')
    fireEvent.click(chip)
    // The deleted member is never named in the explanation either.
    expect(screen.getByTestId('reaction-split-explanation').textContent).not.toContain('Grace')
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// The creator's setting.

function settingApi(value: { available: boolean; keep: boolean; noticeVersion: string } | null, f: Partial<Features> = { reactionPermanence: true }) {
  return {
    livePointsInstalled: async () => true, // these databases have the engine
    features: features(f),
    reactionPersistence: vi.fn(async () => value),
    setReactionPersistence: vi.fn(async () => undefined),
  }
}

describe('005C: the creator setting "Keep reactions if you delete a post"', () => {
  it('switch off: nothing is shown and nothing is read', async () => {
    const api = settingApi({ available: true, keep: false, noticeVersion: PERMANENCE_NOTICE_VERSION }, {})
    const { container } = show(api, <PermanenceSettingPanel />)
    await waitFor(() => expect(api.features).toHaveBeenCalled())
    await settle()
    expect(container.textContent).toBe('')
    expect(api.reactionPersistence).not.toHaveBeenCalled()
  })

  it('before the migration (null) or without the calls: nothing is shown', async () => {
    const api = settingApi(null)
    const { container } = show(api, <PermanenceSettingPanel />)
    await waitFor(() => expect(api.reactionPersistence).toHaveBeenCalled())
    await settle()
    expect(container.textContent).toBe('')
    cleanup()
    const bare = { features: features({ reactionPermanence: true }) }
    const second = show(bare, <PermanenceSettingPanel />)
    await settle()
    expect(second.container.textContent).toBe('')
  })

  it('off by default; a labelled switch with the proposed copy; turning it on saves', async () => {
    const api = settingApi({ available: true, keep: false, noticeVersion: PERMANENCE_NOTICE_VERSION })
    show(api, <PermanenceSettingPanel />)
    const toggle = (await screen.findByRole('switch', { name: 'Keep reactions if you delete a post' })) as HTMLInputElement
    expect(toggle.checked).toBe(false)
    const detail = document.getElementById(toggle.getAttribute('aria-describedby')!)!
    expect(detail.textContent).toBe(PERMANENCE_COPY.settingDetail)
    expect(screen.getByRole('region', { name: 'Keep reactions' })).toBeTruthy()
    expect(screen.getByTestId('permanence-setting').dataset.noticeVersion).toBe('permanence-draft-1')
    fireEvent.click(toggle)
    await waitFor(() => expect(api.setReactionPersistence).toHaveBeenCalledWith(true))
    expect(toggle.checked).toBe(true)
  })

  it('a failed save goes back and says why', async () => {
    const api = settingApi({ available: true, keep: true, noticeVersion: PERMANENCE_NOTICE_VERSION })
    api.setReactionPersistence.mockRejectedValueOnce(new AppApiError('not_available'))
    show(api, <PermanenceSettingPanel />)
    const toggle = (await screen.findByRole('switch')) as HTMLInputElement
    expect(toggle.checked).toBe(true)
    fireEvent.click(toggle)
    await screen.findByRole('alert')
    expect(api.setReactionPersistence).toHaveBeenCalledWith(false)
    expect(toggle.checked).toBe(true)
  })

  it('another notice version, or not available now: it can be turned off but not on', async () => {
    const stale = settingApi({ available: true, keep: false, noticeVersion: 'permanence-v2' })
    const first = show(stale, <PermanenceSettingPanel />)
    await waitFor(() => expect(stale.reactionPersistence).toHaveBeenCalled())
    await settle()
    expect(first.container.textContent).toBe('')
    cleanup()
    const keepOn = settingApi({ available: false, keep: true, noticeVersion: PERMANENCE_NOTICE_VERSION })
    show(keepOn, <PermanenceSettingPanel />)
    const toggle = (await screen.findByRole('switch')) as HTMLInputElement
    expect(toggle.disabled).toBe(false)
    fireEvent.click(toggle)
    await waitFor(() => expect(keepOn.setReactionPersistence).toHaveBeenCalledWith(false))
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// The reaction author's acceptance.

function flowApi(f: Partial<Features>) {
  return {
    livePointsInstalled: async () => true, // these databases have the engine
    features: features(f),
    createReaction: vi.fn(async () => 'take-1'),
    createSequencedReaction: vi.fn(async () => 'take-2'),
    acceptReactionPermanence: vi.fn(async () => undefined),
  }
}
// A reaction is a video (founder decision, Dec 27): the publish step is a chosen video with its caption.
async function write(api: Partial<AppApi>, permanenceOffered?: boolean, caption = 'Love this') {
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
  const onShared = vi.fn()
  show(api, <UploadReaction original={textOriginal} options={{ joining: false, ...(permanenceOffered === undefined ? {} : { permanenceOffered }) }} onShared={onShared} onCancel={vi.fn()} measure={async () => 5000} />)
  fireEvent.change(screen.getByTestId('reaction-upload-input'), { target: { files: [new File(['v'], 'mine.mp4', { type: 'video/mp4' })] } })
  fireEvent.change(await screen.findByTestId('reaction-caption'), { target: { value: caption } })
  return onShared
}

describe('005C: the author accepts at publication, only when offered', () => {
  it('switch off, offered or not: Share reaction exactly as today, nothing accepted', async () => {
    for (const offered of [undefined, false, true]) {
      const api = flowApi({})
      const onShared = await write(api, offered)
      await waitFor(() => expect(api.features).toHaveBeenCalled())
      await settle()
      expect(screen.queryByTestId('permanence-offer')).toBeNull()
      expect(screen.queryByTestId('permanence-choice')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Share reaction' }))
      await waitFor(() => expect(onShared).toHaveBeenCalledWith('take-1'))
      expect(api.acceptReactionPermanence).not.toHaveBeenCalled()
      cleanup()
    }
  })

  it('switch on but not offered (or the field absent, or no acceptance call): Share reaction as today', async () => {
    for (const offered of [undefined, false]) {
      const api = flowApi({ reactionPermanence: true })
      const onShared = await write(api, offered)
      await settle()
      expect(screen.queryByTestId('permanence-offer')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Share reaction' }))
      await waitFor(() => expect(onShared).toHaveBeenCalled())
      expect(api.acceptReactionPermanence).not.toHaveBeenCalled()
      cleanup()
    }
    // The test harness answers any missing call, so the call is named and absent here.
    const noCall = { ...flowApi({ reactionPermanence: true }), acceptReactionPermanence: undefined }
    await write(noCall as Partial<AppApi>, true)
    await settle()
    expect(screen.queryByTestId('permanence-offer')).toBeNull()
    expect(screen.getByRole('button', { name: 'Share reaction' })).toBeTruthy()
  })

  it('offered: the notice and the two choices; keep accepts for the same request id, then publishes', async () => {
    const api = flowApi({ reactionPermanence: true })
    const onShared = await write(api, true)
    const notice = await screen.findByTestId('permanence-offer')
    expect(notice.textContent).toBe(
      'Grace Ade lets reactions keep their post. Your reaction will keep showing it as it is now, even if Grace Ade deletes it later. It can still be removed for privacy, copyright, safety or moderation reasons.',
    )
    expect(notice.dataset.noticeVersion).toBe('permanence-draft-1')
    expect(screen.queryByRole('button', { name: 'Share reaction' })).toBeNull()
    const group = screen.getByRole('group', { name: 'Publish your reaction' })
    const keep = within(group).getByRole('button', { name: 'Publish and keep the original' })
    within(group).getByRole('button', { name: 'Publish without keeping it' })
    expect(keep.getAttribute('aria-describedby')).toContain(notice.id)
    fireEvent.click(keep)
    await waitFor(() => expect(onShared).toHaveBeenCalledWith('take-1'))
    expect(api.acceptReactionPermanence).toHaveBeenCalledTimes(1)
    const [originalId, requestId] = api.acceptReactionPermanence.mock.calls[0] as unknown as [string, string]
    expect(originalId).toBe(O)
    expect(api.createReaction).toHaveBeenCalledWith(O, 'Love this', requestId, { uploadId: 'u1' })
    // Accepted before publishing.
    expect(api.acceptReactionPermanence.mock.invocationCallOrder[0]).toBeLessThan(api.createReaction.mock.invocationCallOrder[0])
  })

  it('offered: without keeping it publishes and accepts nothing', async () => {
    const api = flowApi({ reactionPermanence: true })
    const onShared = await write(api, true)
    fireEvent.click(await screen.findByRole('button', { name: 'Publish without keeping it' }))
    await waitFor(() => expect(onShared).toHaveBeenCalled())
    expect(api.acceptReactionPermanence).not.toHaveBeenCalled()
  })

  it('accepted, the publish failed, then "without": a new request id, so the acceptance is never used', async () => {
    const api = flowApi({ reactionPermanence: true })
    api.createReaction.mockRejectedValueOnce(new AppApiError('network'))
    const onShared = await write(api, true)
    fireEvent.click(await screen.findByRole('button', { name: 'Publish and keep the original' }))
    await screen.findByTestId('reaction-share-error')
    const accepted = (api.acceptReactionPermanence.mock.calls[0] as unknown as [string, string])[1]
    fireEvent.click(screen.getByRole('button', { name: 'Publish without keeping it' }))
    await waitFor(() => expect(onShared).toHaveBeenCalled())
    const used = (api.createReaction.mock.calls[1] as unknown as [string, string, string])[2]
    expect(used).not.toBe(accepted)
  })

  it('the offer withdrawn meanwhile: said once without "Try again", and only Share reaction is left', async () => {
    const api = flowApi({ reactionPermanence: true })
    api.acceptReactionPermanence.mockRejectedValueOnce(new AppApiError('permanence_not_offered'))
    await write(api, true)
    fireEvent.click(await screen.findByRole('button', { name: 'Publish and keep the original' }))
    const error = await screen.findByTestId('reaction-share-error')
    expect(error.textContent).toBe("This post's creator doesn't let reactions keep their post. You can still publish your reaction.")
    expect(api.createReaction).not.toHaveBeenCalled()
    expect(screen.queryByTestId('permanence-offer')).toBeNull()
    expect(screen.getByRole('button', { name: 'Share reaction' })).toBeTruthy()
  })

  it('Upload: the same choice above the buttons', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    const api = flowApi({ reactionPermanence: true })
    const onShared = vi.fn()
    show(api, <UploadReaction original={textOriginal} options={{ joining: false, permanenceOffered: true }} onShared={onShared} onCancel={vi.fn()} measure={async () => 5000} />)
    fireEvent.change(screen.getByTestId('reaction-upload-input'), { target: { files: [new File(['v'], 'mine.mp4', { type: 'video/mp4' })] } })
    const keep = await screen.findByRole('button', { name: 'Publish and keep the original' })
    expect(within(screen.getByTestId('permanence-choice')).getByTestId('permanence-offer')).toBeTruthy()
    fireEvent.click(keep)
    await waitFor(() => expect(onShared).toHaveBeenCalled())
    const requestId = (api.acceptReactionPermanence.mock.calls[0] as unknown as [string, string])[1]
    expect(api.createReaction).toHaveBeenCalledWith(O, '', requestId, { uploadId: 'u1' })
  })
})
