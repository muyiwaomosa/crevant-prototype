// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import { AppApiError, type AppApi, type AudienceInsights, type CoverLink, type CoverStatus, type Member, type Post, type PostInsightsDetail } from './api'
import { clampCoverOffset, coverFileProblem, coverFrameScale, coverSourceRect, FRAME_H, FRAME_W, moveFocus, resetCoverCache } from './covers'
import { modelFromBasic, modelFromDetail, watchTime } from './postInsights'

/**
 * SP-UX-001 UX-19 (custom profile covers) and UX-24 (Post insights in three
 * views, the Insights hub's top posts), against the real members area with a
 * small in-memory data layer: every method not given here answers null, as a
 * database without the function would.
 */

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const PRIYA = { id: '00000000-0000-4000-8000-000000000002', username: 'priya', displayName: 'Priya Raman' }
const VIEWER_IDS = ['00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2']
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()

const post = (id: string, author: typeof ME, body: string, extra: Partial<Post> = {}): Post => ({
  id,
  author,
  body,
  createdAt: ago(5),
  likeCount: 7,
  commentCount: 3,
  likedByMe: false,
  authorInMyClique: false,
  isMine: author.id === ME.id,
  media: null,
  ...extra,
})
const MINE = post('p-mine', ME, 'Pepper soup for a grey evening')
const MY_VIDEO = post('p-video', ME, 'How I fold dumplings', { media: { kind: 'video', width: 1080, height: 1920, description: null } as never })
const THEIRS = post('p-theirs', PRIYA, 'Lunch bowl today')

const member = (m: typeof ME, isMe: boolean): Member => ({
  ...m,
  postCount: 1,
  followerCount: 4,
  followingCount: 2,
  followedByMe: false,
  inMyClique: false,
  isMe,
})

function detail(over: Partial<PostInsightsDetail> = {}): PostInsightsDetail {
  return {
    suppressed: false,
    threshold: 5,
    mediaKind: null,
    overview: {
      uniqueViewers: 20,
      engagedViewers: 8,
      passiveViewers: 12,
      engagementRate: 0.4,
      likes: 6,
      comments: 0,
      saves: 2,
      reposts: 1,
      shareTaps: 3,
      sharers: 2,
      verifiedShares: 1,
      shareLinkVisitors: 2,
      shareLinkVisitorsEngaged: 1,
      totalViews: null,
    },
    audience: { existingConnectionViewers: 14, discoveryViewers: 6, cliqueViewers: 4, generalViewers: 16, newViewers: 5, returningViewers: 15 },
    attention: { video: null, viewingTimeMs: null },
    notMeasured: ['total_views', 'repeat_viewing', 'viewing_time'],
    ...over,
  }
}
const SUPPRESSED: PostInsightsDetail = {
  ...detail(),
  suppressed: true,
  overview: Object.fromEntries(Object.keys(detail().overview).map((k) => [k, null])) as PostInsightsDetail['overview'],
  audience: Object.fromEntries(Object.keys(detail().audience).map((k) => [k, null])) as PostInsightsDetail['audience'],
}

type Calls = { uploads: Blob[]; focus: Array<[number, number]>; removes: number; detail: string[] }

function makeApi(over: Partial<AppApi> = {}) {
  const calls: Calls = { uploads: [], focus: [], removes: 0, detail: [] }
  const known: Partial<AppApi> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true }) as never,
    feed: async () => [],
    post: async (id: string) => [MINE, MY_VIDEO, THEIRS].find((p) => p.id === id) ?? null,
    member: async (u: string) => (u === ME.username ? member(ME, true) : u === PRIYA.username ? member(PRIYA, false) : null),
    memberPosts: async () => [],
    memberDetails: async () => ({ identity: null, bio: null, followReason: null, topics: [] }) as never,
    memberWebsite: async () => null,
    avatarLinks: async () => ({}),
    comments: async () => [],
    topics: async () => [],
    myNotices: async () => [],
    relationships: async () => [],
    following: async () => [],
    postMeta: async () => ({}),
    photoLinks: async () => ({}),
    myPointsHistory: async () => [],
    mySimulatedEarnings: async () => [],
    postInsightsDetail: async (id: string) => {
      calls.detail.push(id)
      return detail()
    },
    uploadCover: async (b: Blob) => {
      calls.uploads.push(b)
    },
    setCoverFocus: async (x: number, y: number) => {
      calls.focus.push([x, y])
      return null
    },
    removeCover: async () => {
      calls.removes++
      return true
    },
    ...over,
  }
  const api = new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi
  return { api, known, calls }
}

const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: SESSION }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient

function renderAt(path: string, api: AppApi) {
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
  window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  return render(
    <AuthProvider client={auth}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)))

// ---------------------------------------------------------------------------
// The browser's image and canvas, which jsdom doesn't have.

let imageSize = { w: 3000, h: 2000 }
beforeEach(() => {
  resetCoverCache()
  imageSize = { w: 3000, h: 2000 }
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: () => 'blob:cover',
      revokeObjectURL: () => {},
    }),
  )
  class FakeImage {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    naturalWidth = 0
    naturalHeight = 0
    private _src = ''
    get src() {
      return this._src
    }
    set src(v: string) {
      this._src = v
      this.naturalWidth = imageSize.w
      this.naturalHeight = imageSize.h
      setTimeout(() => (imageSize.w > 0 ? this.onload?.() : this.onerror?.()), 0)
    }
  }
  vi.stubGlobal('Image', FakeImage)
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({ fillRect() {}, drawImage() {}, fillStyle: '', imageSmoothingQuality: 'low' })) as never
  HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback, type?: string) {
    cb(new Blob([new Uint8Array(200_000)], { type: type ?? 'image/png' }))
  }
})
afterEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.unstubAllGlobals()
})

const STATUS = (over: Partial<CoverStatus> = {}): CoverStatus => ({ enabled: true, width: 1500, height: 600, maxBytes: 307200, cover: null, changesLeftToday: 10, ...over })
const LINK: CoverLink = { url: 'https://example.test/cover.jpg', focalX: 0.5, focalY: 0.3, updatedAt: ago(1) }

function choosePhoto(file: File) {
  fireEvent.change(screen.getByTestId('cover-file'), { target: { files: [file] } })
}
const photoFile = (name = 'beach.jpg', size = 2_000_000, type = 'image/jpeg') => {
  const f = new File([new Uint8Array(8)], name, { type })
  Object.defineProperty(f, 'size', { value: size })
  return f
}

// ---------------------------------------------------------------------------

describe('UX-19: crop and focal point maths', () => {
  it('the photo always covers the 2.5:1 frame, and the crop is the frame in the photo’s own pixels', () => {
    expect(FRAME_W / FRAME_H).toBe(2.5)
    const s = coverFrameScale(3000, 2000)
    expect(s).toBe(0.1) // 300 / 3000 beats 120 / 2000
    expect(clampCoverOffset(10, 10, 300, 200)).toEqual({ x: 0, y: 0 })
    expect(clampCoverOffset(-500, -500, 300, 200)).toEqual({ x: 0, y: -80 })
    expect(coverSourceRect({ x: 0, y: -40, scale: 0.1 })).toEqual({ sx: -0, sy: 400, sw: 3000, sh: 1200 })
  })
  it('the focal point stays inside 0 to 1 and is rounded as the server stores it', () => {
    expect(moveFocus({ x: 0.98, y: 0.02 }, 0.05, -0.05)).toEqual({ x: 1, y: 0 })
    expect(moveFocus({ x: 0.5, y: 0.5 }, 0.05, 0)).toEqual({ x: 0.55, y: 0.5 })
  })
  it('only photos, at most 15 MB, with the reason in words', () => {
    expect(coverFileProblem({ name: 'a.mov', type: 'video/quicktime', size: 10 })).toMatch(/Covers are photos only/)
    expect(coverFileProblem({ name: 'a.pdf', type: 'application/pdf', size: 10 })).toBe('Please choose a photo (JPEG, PNG, WebP or HEIC).')
    expect(coverFileProblem({ name: 'a.jpg', type: 'image/jpeg', size: 16 * 1024 * 1024 })).toBe('That photo is too large. Please choose one under 15 MB.')
    expect(coverFileProblem({ name: 'a.heic', type: '', size: 10 })).toBeNull()
  })
})

describe('UX-19: profile covers', () => {
  it('switched off (the default) or before the migration: nothing about covers appears, the branded default shows', async () => {
    for (const status of [STATUS({ enabled: false }), null]) {
      const { api } = makeApi({ coverStatus: async () => status, coverLinks: async () => ({}) })
      renderAt('/app/profile', api)
      const band = await screen.findByTestId('profile-cover-band')
      await settle()
      expect(within(band).getByTestId('profile-cover')).toBeTruthy()
      expect(within(band).queryByTestId('custom-cover')).toBeNull()
      expect(screen.queryByTestId('cover-edit')).toBeNull()
      expect(screen.queryAllByText(/\bcovers?\b/i)).toHaveLength(0)
      cleanup()
      resetCoverCache()
    }
  })

  it('upload: choose a photo, reposition the crop with the keyboard, save a 1500 x 600 JPEG with progress', async () => {
    let status = STATUS()
    let uploaded: Blob | null = null
    let release: () => void = () => {}
    const { api, calls } = makeApi({
      coverStatus: async () => status,
      coverLinks: async () => (uploaded ? { [ME.id]: LINK } : {}),
      uploadCover: async (b: Blob) => {
        await new Promise<void>((r) => (release = r))
        uploaded = b
        status = STATUS({ cover: { focalX: 0.5, focalY: 0.5, updatedAt: ago(0) } })
      },
    })
    renderAt('/app/profile', api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add cover' }))
    const editor = within(await screen.findByTestId('cover-editor'))
    expect(editor.getByText(/No cover yet\. Your profile shows the Splitpost cover\./)).toBeTruthy()
    expect(screen.getByTestId('cover-file').getAttribute('accept')).toBe('image/*,.heic,.heif')
    choosePhoto(photoFile())
    const cropper = await editor.findByRole('application', { name: /Your new cover/ })
    const img = within(cropper).getByRole('img', { name: 'Your new cover, as it will be cropped' })
    const top0 = img.style.top
    // 3000 x 2000 at scale 0.1 is 300 x 200 in the 300 x 120 frame: centred, then moved up by the keyboard.
    expect(top0).toBe(`${(-40 / FRAME_H) * 100}%`)
    fireEvent.keyDown(cropper, { key: 'ArrowDown' })
    expect(img.style.top).toBe(`${(-48 / FRAME_H) * 100}%`)
    fireEvent.click(editor.getByRole('button', { name: 'Zoom in' }))
    expect(editor.getByRole('slider').getAttribute('aria-valuetext')).toBe('120%')
    fireEvent.click(editor.getByRole('button', { name: 'Save cover' }))
    const ring = await screen.findByTestId('cover-progress')
    expect(ring.getAttribute('aria-label')).toBe('Uploading your cover…')
    expect(ring.getAttribute('aria-valuenow')).toBe('75')
    await act(async () => release())
    await waitFor(() => expect(screen.queryByTestId('cover-editor')).toBeNull())
    expect(calls.uploads).toHaveLength(0) // the override above took the upload
    expect(uploaded!.type).toBe('image/jpeg')
    expect((HTMLCanvasElement.prototype.getContext as unknown as { mock: unknown }).mock).toBeTruthy()
    expect(await screen.findByText('Cover added')).toBeTruthy()
    // The new cover shows at once (its link was fetched again), with alt text.
    const cover = await screen.findByTestId('custom-cover')
    expect(cover.getAttribute('alt')).toBe('Cover image for Ada Okafor')
    expect(cover.style.objectPosition).toBe('50.0% 30.0%')
    expect(await screen.findByRole('button', { name: 'Edit cover' })).toBeTruthy()
  })

  it('errors say the real reason: wrong type, too large, too small, switched off, the daily limit', async () => {
    let fail: AppApiError | null = new AppApiError('covers_unavailable')
    const { api } = makeApi({
      coverStatus: async () => STATUS(),
      coverLinks: async () => ({}),
      uploadCover: async () => {
        if (fail) throw fail
      },
    })
    renderAt('/app/profile', api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add cover' }))
    const editor = within(await screen.findByTestId('cover-editor'))
    choosePhoto(photoFile('clip.mp4', 1000, 'video/mp4'))
    expect(await editor.findByText('Covers are photos only. Choose a photo (JPEG, PNG, WebP or HEIC).')).toBeTruthy()
    choosePhoto(photoFile('huge.jpg', 20 * 1024 * 1024))
    expect(await editor.findByText('That photo is too large. Please choose one under 15 MB.')).toBeTruthy()
    imageSize = { w: 600, h: 400 }
    choosePhoto(photoFile('small.jpg'))
    expect(await editor.findByText('That photo is too small for a cover. Choose one at least 750 × 300 pixels.')).toBeTruthy()
    imageSize = { w: 0, h: 0 }
    choosePhoto(photoFile('broken.jpg'))
    expect(await editor.findByText("That photo couldn't be read. Please choose another one.")).toBeTruthy()
    imageSize = { w: 2000, h: 1000 }
    choosePhoto(photoFile())
    fireEvent.click(await editor.findByRole('button', { name: 'Save cover' }))
    expect(await editor.findByText("Profile covers aren't available yet. Your profile shows the Splitpost cover.")).toBeTruthy()
    fail = new AppApiError('cover_limit')
    fireEvent.click(editor.getByRole('button', { name: 'Save cover' }))
    expect(await editor.findByText('You can change your cover 10 times a day. Please try again tomorrow.')).toBeTruthy()
    expect(screen.getByTestId('cover-editor')).toBeTruthy()
  })

  it('reposition: the focal point moves by drag, the arrow keys or the buttons, and only the point is saved (no upload)', async () => {
    const { api, calls } = makeApi({
      coverStatus: async () => STATUS({ cover: { focalX: 0.5, focalY: 0.3, updatedAt: ago(1) } }),
      coverLinks: async () => ({ [ME.id]: LINK }),
    })
    renderAt('/app/profile', api)
    expect((await screen.findByTestId('custom-cover')).style.objectPosition).toBe('50.0% 30.0%')
    fireEvent.click(await screen.findByRole('button', { name: 'Edit cover' }))
    const editor = within(await screen.findByTestId('cover-editor'))
    fireEvent.click(editor.getByRole('button', { name: 'Reposition' }))
    const point = editor.getByRole('application', { name: /What stays in view/ })
    expect(point.getAttribute('data-focus')).toBe('0.5,0.3')
    point.focus()
    fireEvent.keyDown(point, { key: 'ArrowRight' })
    fireEvent.keyDown(point, { key: 'ArrowDown' })
    expect(point.getAttribute('data-focus')).toBe('0.55,0.35')
    fireEvent.click(editor.getByRole('button', { name: 'Move up' }))
    fireEvent.click(editor.getByRole('button', { name: 'Move up' }))
    expect(point.getAttribute('data-focus')).toBe('0.55,0.25')
    expect(screen.getByTestId('cover-focus-value').textContent).toBe('55% across, 25% down')
    fireEvent.click(editor.getByRole('button', { name: 'Save position' }))
    await waitFor(() => expect(calls.focus).toEqual([[0.55, 0.25]]))
    // The api stand-in answers null (as before the migration): the reason, not a silent success.
    expect(await editor.findByText("Profile covers aren't available yet. Your profile shows the Splitpost cover.")).toBeTruthy()
    expect(calls.uploads).toHaveLength(0)
  })

  it('remove asks first; Keep it changes nothing; Remove removes and the default cover returns', async () => {
    let has = true
    const { api, calls } = makeApi({
      coverStatus: async () => STATUS({ cover: has ? { focalX: 0.5, focalY: 0.5, updatedAt: ago(1) } : null }),
      coverLinks: async () => (has ? { [ME.id]: LINK } : {}),
      removeCover: async () => {
        calls.removes++
        has = false
        return true
      },
    })
    renderAt('/app/profile', api)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit cover' }))
    const editor = within(await screen.findByTestId('cover-editor'))
    fireEvent.click(editor.getByRole('button', { name: 'Remove cover' }))
    const confirm = within(editor.getByRole('group', { name: 'Remove your cover?' }))
    expect(confirm.getByText('Remove your cover? The Splitpost cover will show instead.')).toBeTruthy()
    fireEvent.click(confirm.getByRole('button', { name: 'Keep it' }))
    expect(editor.queryByRole('group', { name: 'Remove your cover?' })).toBeNull()
    expect(calls.removes).toBe(0)
    fireEvent.click(editor.getByRole('button', { name: 'Remove cover' }))
    fireEvent.click(within(editor.getByRole('group', { name: 'Remove your cover?' })).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(screen.queryByTestId('cover-editor')).toBeNull())
    expect(calls.removes).toBe(1)
    expect(await screen.findByText('Cover removed')).toBeTruthy()
    await waitFor(() => expect(screen.queryByTestId('custom-cover')).toBeNull())
    expect(await screen.findByRole('button', { name: 'Add cover' })).toBeTruthy()
  })

  it('a cover held while the profile is reviewed says so; another member sees a cover at its focal point and can’t change it', async () => {
    const { api } = makeApi({
      coverStatus: async () => STATUS({ cover: { focalX: 0.5, focalY: 0.5, updatedAt: ago(1) } }),
      coverLinks: async (ids: string[]) => (ids.includes(PRIYA.id) ? { [PRIYA.id]: { ...LINK, focalX: 0.2, focalY: 0.8 } } : {}),
    })
    renderAt('/app/profile', api)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit cover' }))
    expect((await screen.findByTestId('cover-held')).textContent).toMatch(/under review after a report/)
    expect(screen.queryByRole('button', { name: 'Reposition' })).toBeNull()
    cleanup()
    renderAt('/app/u/priya', api)
    const cover = await screen.findByTestId('custom-cover')
    expect(cover.getAttribute('alt')).toBe('Cover image for Priya Raman')
    expect(cover.style.objectPosition).toBe('20.0% 80.0%')
    await settle()
    expect(screen.queryByTestId('cover-edit')).toBeNull()
  })
})

// ---------------------------------------------------------------------------

describe('UX-50: covers switched on, end to end in the members area', () => {
  it('the profile header: the cover across the column, the picture over its edge, then name, bio, counts and the actions; the cover camera sits on the cover', async () => {
    const { api } = makeApi({ coverStatus: async () => STATUS(), coverLinks: async () => ({}) })
    renderAt('/app/profile', api)
    const band = await screen.findByTestId('profile-cover-band')
    const header = screen.getByTestId('profile-header')
    const order = [...header.querySelectorAll<HTMLElement>('[data-testid]')]
      .map((e) => e.dataset.testid)
      .filter((t) => ['profile-cover-band', 'profile-picture', 'profile-identity', 'profile-counts', 'profile-actions'].includes(t!))
    expect(order).toEqual(['profile-cover-band', 'profile-picture', 'profile-identity', 'profile-counts', 'profile-actions'])
    const add = await within(band).findByRole('button', { name: 'Add cover' })
    // Founder directive B4: a small cobalt camera button at the top right of your own cover, with a 44px target.
    expect(add.className).toMatch(/top-1\.5/)
    expect(add.className).toMatch(/right-1\.5/)
    expect(add.className).toMatch(/size-11/)
    expect(add.querySelector('span')!.className).toMatch(/bg-brand-600 text-paper/)
    // Keyboard reachable: a real button, in the tab order.
    add.focus()
    expect(document.activeElement).toBe(add)
  })

  it('a moderator removes a reported profile’s cover from the report (only while covers are on), and the member’s notice says so', async () => {
    const report = {
      id: 'r1',
      targetType: 'profile',
      targetId: PRIYA.id,
      reason: 'spam',
      priority: false,
      openReportsForTarget: 1,
      status: 'open',
      createdAt: ago(2),
      resolvedAt: null,
      details: null,
      snapshot: { display_name: PRIYA.displayName, username: PRIYA.username },
      dataPurged: false,
      targetState: 'live',
      currentBody: null,
      targetOwnerId: PRIYA.id,
    }
    const removed: Array<[string, string]> = []
    let enabled = false
    const { api } = makeApi({
      moderationAccess: async () => ({ available: true, moderator: true }),
      modReport: async () => report as never,
      modMemberRecord: async () => null,
      coverStatus: async () => STATUS({ enabled }),
      coverLinks: async () => ({}),
      modRemoveCover: async (id: string, reason: string) => {
        removed.push([id, reason])
        return true
      },
    })
    renderAt('/app/moderation/r1', api)
    await screen.findByRole('button', { name: 'Dismiss' })
    await settle()
    expect(screen.queryByTestId('mod-cover-panel')).toBeNull()
    cleanup()
    resetCoverCache()
    enabled = true
    renderAt('/app/moderation/r1', api)
    const panel = within(await screen.findByTestId('mod-cover-panel'))
    fireEvent.click(panel.getByRole('button', { name: 'Remove cover' }))
    expect(await panel.findByText('Cover removed. The member gets a notice with the reason.')).toBeTruthy()
    expect(removed).toEqual([[PRIYA.id, 'spam']])
    cleanup()
    const notice = { id: 1, kind: 'cover_removed', targetType: 'profile', targetId: ME.id, reason: 'spam', excerpt: null, endsAt: null, createdAt: ago(1), read: false, appealStatus: null, canAppeal: true, sameModerator: false }
    const odd = { ...notice, id: 2, kind: 'something_new' }
    const { api: member } = makeApi({ myNotices: async () => [notice, odd] as never, coverStatus: async () => STATUS(), coverLinks: async () => ({}) })
    renderAt('/app/notices', member)
    expect(await screen.findByText('We removed your cover image')).toBeTruthy()
    expect(screen.getByText(/broke our community guidelines \(.+\)\. Your profile shows the Splitpost cover\./)).toBeTruthy()
    // A kind this version doesn't know never breaks the page.
    expect(screen.getByText('A notice about your account')).toBeTruthy()
  })

  it('the founder’s Control Center names the profile covers switch and why it stays off', async () => {
    const { api } = makeApi({
      feedbackAccess: async () => ({ available: true, founder: true }),
      founderSwitches: async () => ({
        switches: [{ feature: 'profile_covers', enabled: false, updatedAt: ago(5) }],
        registrationPaused: true,
        externalAccessApproved: false,
        rewardsPaused: false,
        photosEnabled: true,
        recent: [],
      }),
    })
    renderAt('/app/control', api)
    const panel = within(await screen.findByTestId('switches-panel'))
    expect(panel.getByText('Profile covers: Off')).toBeTruthy()
    expect(panel.getByText(/Keep it off until Member Privacy Notice 1\.1/)).toBeTruthy()
    expect(panel.getByRole('button', { name: 'Turn profile covers on' })).toBeTruthy()
  })

  it('SP-UX-003 D9: Control Center names the Reposts, view count and follower list switches instead of raw keys', async () => {
    const { api } = makeApi({
      feedbackAccess: async () => ({ available: true, founder: true }),
      founderSwitches: async () => ({
        switches: [
          { feature: 'profile_reposts', enabled: false, updatedAt: ago(5) },
          { feature: 'post_viewer_counts', enabled: false, updatedAt: ago(5) },
          { feature: 'follow_lists_public', enabled: false, updatedAt: ago(5) },
        ],
        registrationPaused: true,
        externalAccessApproved: false,
        rewardsPaused: false,
        photosEnabled: true,
        recent: [],
      }),
    })
    renderAt('/app/control', api)
    const panel = within(await screen.findByTestId('switches-panel'))
    expect(panel.getByText('Reposts on profiles: Off')).toBeTruthy()
    expect(panel.getByText('Post view counts: Off')).toBeTruthy()
    expect(panel.getByText("Others' follower lists: Off")).toBeTruthy()
    expect(panel.getByText(/once at least 5 have; never who/)).toBeTruthy()
    expect(panel.getByText(/Keep it off until a Member Privacy Notice that discloses it/)).toBeTruthy()
    expect(panel.getByRole('button', { name: 'Turn reposts on profiles on' })).toBeTruthy()
    expect(panel.queryByText(/profile_reposts|post_viewer_counts|follow_lists_public/)).toBeNull()
  })
})

describe('UX-24: Post insights in three views', () => {
  it('Overview: every figure from the detail read; taps on Share are named as taps; not measured is words, never 0', async () => {
    const { api, calls } = makeApi()
    renderAt('/app/post/p-mine/insights', api)
    const views = await screen.findByTestId('insight-views')
    expect(views.getAttribute('data-source')).toBe('detail')
    expect(calls.detail).toEqual(['p-mine'])
    const o = within(screen.getByTestId('insight-view-overview'))
    expect(o.getByTestId('figure-unique').textContent).toBe('People reached20')
    expect(o.getByTestId('figure-engaged').textContent).toBe('People engaged8')
    expect(o.getByTestId('figure-passive').textContent).toBe('Viewed only12')
    expect(o.getByTestId('figure-rate').textContent).toBe('Engagement rate40%')
    expect(o.getByTestId('meter-likes').textContent).toBe('Likes6')
    // A real zero stays a zero (comments were counted and there are none).
    expect(o.getByTestId('meter-comments').textContent).toBe('Comments0')
    expect(o.getByTestId('meter-saves').textContent).toBe('Saves2')
    expect(o.getByTestId('meter-reposts').textContent).toBe('Reposts1')
    expect(o.getByTestId('meter-share-taps').textContent).toBe('Taps on Share3')
    expect(o.getByTestId('figure-total-views').textContent).toBe('Total viewsNot measured yet')
    expect(o.getByTestId('figure-downstream').textContent).toBe('Engagement after a share or repostNot measured yet')
    expect(o.getByText("Taps on Share outside Splitpost. A tap doesn't mean the share was sent.")).toBeTruthy()
    expect(screen.queryByText(/completed shares?/i)).toBeNull()
  })

  it('tabs switch views by click and by the arrow keys; only the current view is exposed', async () => {
    const { api } = makeApi()
    renderAt('/app/post/p-mine/insights', api)
    await screen.findByTestId('insight-views')
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['Overview', 'Audience', 'Attention'])
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
    const panel = (id: string) => screen.getByTestId(`insight-view-${id}`)
    expect(panel('audience').getAttribute('aria-hidden')).toBe('true')
    expect(panel('audience').hasAttribute('inert')).toBe(true)
    fireEvent.click(tabs[1])
    expect(tabs[1].getAttribute('aria-selected')).toBe('true')
    expect(panel('audience').getAttribute('aria-hidden')).toBe('false')
    expect(panel('overview').getAttribute('aria-hidden')).toBe('true')
    tabs[1].focus()
    fireEvent.keyDown(tabs[1], { key: 'ArrowRight' })
    expect(tabs[2].getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(tabs[2])
    fireEvent.keyDown(tabs[2], { key: 'ArrowRight' })
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(tabs[0], { key: 'End' })
    expect(tabs[2].getAttribute('aria-selected')).toBe('true')
    expect(tabs.filter((t) => t.tabIndex === 0)).toEqual([tabs[2]])
    expect(panel('attention').getAttribute('aria-labelledby')).toBe(tabs[2].id)
  })

  it('Audience: followers, Clique, new and returning, engaged and viewed only; how they found it is not measured; never who', async () => {
    const { api } = makeApi()
    renderAt('/app/post/p-mine/insights', api)
    await screen.findByTestId('insight-views')
    const a = within(screen.getByTestId('insight-view-audience'))
    expect(a.getByTestId('split-follow').textContent).toMatch(/Followers14.*Not following6/)
    expect(a.getByTestId('split-clique').textContent).toMatch(/In your Clique4.*Not in your Clique16/)
    expect(a.getByTestId('split-new').textContent).toMatch(/New to your posts5.*Seen your posts before15/)
    expect(a.getByTestId('split-engaged').textContent).toMatch(/Engaged8.*Viewed only12/)
    expect(a.getByTestId('audience-surface').textContent).toMatch(/How they found itNot measured yet\./)
    expect(a.getByText('We never show who viewed. Seeing individual viewers would need a privacy review first.')).toBeTruthy()
    expect(screen.getByTestId('no-identities').textContent).toBe('Totals only. We never show who viewed.')
  })

  it('no member id or person is ever rendered, even if a response carried one', async () => {
    const leaky = { ...detail(), viewer_ids: VIEWER_IDS, viewers: [{ id: VIEWER_IDS[0], display_name: 'Hidden Person' }] } as unknown as PostInsightsDetail
    const { api } = makeApi({ postInsightsDetail: async () => leaky })
    const { container } = renderAt('/app/post/p-mine/insights', api)
    await screen.findByTestId('insight-views')
    const html = container.innerHTML
    for (const id of [...VIEWER_IDS, PRIYA.id]) expect(html).not.toContain(id)
    expect(html).not.toContain('Hidden Person')
    expect(screen.getByTestId('insight-views').querySelectorAll('a, [data-avatar], img')).toHaveLength(0)
  })

  it('Attention: text and photo posts say viewing time comes later; video shows first-watch estimates, labelled, never exact', async () => {
    const { api } = makeApi()
    renderAt('/app/post/p-mine/insights', api)
    await screen.findByTestId('insight-views')
    const t = within(screen.getByTestId('insight-view-attention'))
    expect(t.getByTestId('attention-later').textContent).toMatch(/Viewing time isn't measured yetComing in a later update\./)
    expect(t.queryByTestId('estimate-tag')).toBeNull()
    cleanup()
    const video = {
      estimate: true as const,
      suppressed: false,
      threshold: 5,
      sessions: 9,
      averageWatchMs: 83_500,
      totalWatchMs: 751_500,
      completionRate: 0.5556,
      averagePctWatched: 0.71,
      retention: Array.from({ length: 20 }, (_, i) => 1 - i * 0.03),
    }
    const v = makeApi({ postInsightsDetail: async () => detail({ mediaKind: 'video', attention: { video, viewingTimeMs: null } }) })
    renderAt('/app/post/p-video/insights', v.api)
    await screen.findByTestId('insight-views')
    const at = within(screen.getByTestId('insight-view-attention'))
    expect(at.getByTestId('estimate-tag').textContent).toBe('Estimate')
    expect(at.getByText('From 9 first watches.')).toBeTruthy()
    expect(at.getByTestId('video-average').textContent).toBe('Average watch time~1:24')
    expect(at.getByTestId('video-completion').textContent).toBe('Watched through~56%')
    expect(at.getByTestId('video-pct').textContent).toBe('Average watched~71%')
    expect(at.getByTestId('video-total').textContent).toBe('Total watch time~12:32')
    expect(at.getByTestId('video-retention')).toBeTruthy()
    expect(at.getByText('At the start 100% were watching; at the end 43%.')).toBeTruthy()
    cleanup()
    // Fewer than 5 sessions: the reason, no figure.
    const few = makeApi({
      postInsightsDetail: async () =>
        detail({ mediaKind: 'video', attention: { video: { ...video, suppressed: true, sessions: null, averageWatchMs: null, totalWatchMs: null, completionRate: null, averagePctWatched: null, retention: null }, viewingTimeMs: null } }),
    })
    renderAt('/app/post/p-video/insights', few.api)
    await screen.findByTestId('insight-views')
    const s = within(screen.getByTestId('insight-view-attention'))
    expect(s.getByTestId('video-suppressed').textContent).toMatch(/Watch estimates show after 5 watches/)
    expect(s.queryByTestId('estimate-tag')).toBeNull()
    expect(s.queryByTestId('video-average')).toBeNull()
  })

  it('below 5 viewers every view gives the reason and no figure at all', async () => {
    const { api } = makeApi({ postInsightsDetail: async () => SUPPRESSED })
    renderAt('/app/post/p-mine/insights', api)
    const views = await screen.findByTestId('insight-views')
    expect(within(views).getAllByTestId('insights-suppressed')).toHaveLength(3)
    // The only number is the threshold itself.
    expect(views.textContent!.replaceAll('after 5 viewers', '')).not.toMatch(/\d/)
    expect(within(views).queryByTestId('not-measured')).toBeNull()
  })

  it('creator only: someone else’s post asks the server for nothing; a missing detail read falls back to the original', async () => {
    const asked = vi.fn(async () => detail())
    const { api } = makeApi({ postInsightsDetail: asked })
    renderAt('/app/post/p-theirs/insights', api)
    expect((await screen.findByTestId('post-insights-not-yours')).textContent).toMatch(/Only the person who posted it/)
    expect(asked).not.toHaveBeenCalled()
    expect(screen.queryByTestId('insight-views')).toBeNull()
    cleanup()
    const basic: AudienceInsights = { suppressed: false, threshold: 5, uniqueViewers: 10, engagedViewers: 2, passiveViewers: 8, engagementRate: 0.2, followerViewers: 6, nonFollowerViewers: 4, cliqueViewers: 1, generalViewers: 9 }
    const f = makeApi({ postInsightsDetail: async () => null, postInsights: async () => basic })
    renderAt('/app/post/p-mine/insights', f.api)
    expect((await screen.findByTestId('insight-views')).getAttribute('data-source')).toBe('basic')
    const o = within(screen.getByTestId('insight-view-overview'))
    expect(o.getByTestId('meter-likes').textContent).toBe('Likes7')
    expect(o.getByTestId('meter-share-taps').textContent).toBe('Taps on ShareNot available yet')
    expect(within(screen.getByTestId('insight-view-audience')).getByTestId('split-new').textContent).toBe('New to your posts or returningNot available yet')
    cleanup()
    // Neither read deployed: a plain reason.
    const none = makeApi({ postInsightsDetail: async () => null, postInsights: async () => null })
    renderAt('/app/post/p-mine/insights', none.api)
    expect((await screen.findByTestId('post-insights-unavailable')).textContent).toBe("Insights aren't available for this post yet.")
  })
})

describe('UX-24: insights models and formats (pure)', () => {
  it('null stays null in both models (never 0); the fallback never invents a figure', () => {
    const m = modelFromDetail(detail(), MINE)
    expect(m.overview.shareTaps).toBe(3)
    expect(m.kind).toBe('text')
    const s = modelFromDetail(SUPPRESSED, MINE)
    expect(s.suppressed).toBe(true)
    expect(Object.values(s.overview).every((v) => v === null)).toBe(true)
    const b = modelFromBasic({ suppressed: true, threshold: 5, uniqueViewers: null, engagedViewers: null, passiveViewers: null, engagementRate: null, followerViewers: null, nonFollowerViewers: null, cliqueViewers: null, generalViewers: null }, MINE)
    expect(b.overview.likes).toBeNull()
    expect(modelFromBasic({ ...detailAsBasic(), suppressed: false }, MY_VIDEO).kind).toBe('video')
  })
  it('watch time reads as minutes and seconds', () => {
    expect(watchTime(83_500)).toBe('1:24')
    expect(watchTime(3_725_000)).toBe('1:02:05')
    expect(watchTime(0)).toBe('0:00')
  })
})

function detailAsBasic(): AudienceInsights {
  return { suppressed: false, threshold: 5, uniqueViewers: 10, engagedViewers: 2, passiveViewers: 8, engagementRate: 0.2, followerViewers: 6, nonFollowerViewers: 4, cliqueViewers: 1, generalViewers: 9 }
}

// ---------------------------------------------------------------------------
// SP-PRODUCT-004A: the Insights hub's info bubbles open inside their metric card. A bubble positioned against the
// icon (absolute, right-0, w-56) ran 49px off a 390px phone on the left card and was cut by the swipe track.

describe('Insights hub: metric definitions open inside the card', () => {
  afterEach(cleanup)
  const DEFINITIONS: Record<string, [string, RegExp]> = {
    'hub-reached': ['About people reached', /^Each person who saw at least half of one of your posts on screen, or opened one, in this period\. Each person counts once\.$/],
    'hub-engaged': ['About people engaged', /^Each person who liked, commented, saved, reposted, shared or watched one of your posts through\. Each person counts once\.$/],
    'hub-returning': ['About returning audience', /^People who viewed your posts on 2 or more days in this period\.$/],
    'hub-followers-reached': ['About followers who saw a post', /^Your followers who saw at least one of your posts in this period\.$/],
  }
  // The nearest ancestor that positions an absolutely placed element (by its utility classes: jsdom has no layout).
  const positionedAncestor = (el: Element) => {
    for (let e = el.parentElement; e; e = e.parentElement) if (/(^|\s)(relative|absolute|fixed|sticky)(\s|$)/.test(e.className)) return e
    return null
  }

  it('every definition sits in its card: no fixed width, no offset from the icon, still a details/summary disclosure', async () => {
    const { api } = makeApi()
    renderAt('/app/insights', api)
    await screen.findByTestId('hub-view-overview')
    await settle()
    const infos = screen.getAllByTestId('metric-info')
    expect(infos.map((d) => d.closest('[data-testid^="hub-"]')?.getAttribute('data-testid'))).toEqual(Object.keys(DEFINITIONS))
    for (const details of infos) {
      const card = details.closest('[data-testid^="hub-"]') as HTMLElement
      const [label, text] = DEFINITIONS[card.getAttribute('data-testid')!]
      expect(details.tagName).toBe('DETAILS')
      // The card is the positioning box; the disclosure itself is not, so nothing is placed against the icon.
      expect(card.className).toMatch(/(^|\s)relative(\s|$)/)
      expect(details.className).not.toMatch(/(^|\s)relative(\s|$)/)
      const summary = details.querySelector('summary')!
      expect(within(summary).getByText(label).className).toMatch(/sr-only/)
      // The icon keeps its place at the card's top right, against the card.
      expect(summary.className).toMatch(/(^|\s)absolute(\s|$)/)
      expect(positionedAncestor(summary)).toBe(card)
      // The definition is in the card's flow at the card's width: never absolute, no width, no side offset.
      const bubble = details.querySelector('p')!
      expect(bubble.textContent).toMatch(text)
      expect(bubble.className).not.toMatch(/(^|\s)(absolute|fixed)(\s|$)/)
      expect(bubble.className).not.toMatch(/(^|\s)-?(w|min-w|left|right|inset|inset-x|start|end)-/)
      expect(bubble.parentElement).toBe(details)
      expect(card.contains(bubble)).toBe(true)
    }
  })

  it('opens and closes from the summary, one definition at a time as the member taps', async () => {
    const { api } = makeApi()
    renderAt('/app/insights', api)
    const overview = await screen.findByTestId('hub-view-overview')
    await settle()
    const details = within(overview).getAllByTestId('metric-info')[0] as HTMLDetailsElement
    expect(details.open).toBe(false)
    fireEvent.click(details.querySelector('summary')!)
    await waitFor(() => expect(details.open).toBe(true))
    fireEvent.click(details.querySelector('summary')!)
    await waitFor(() => expect(details.open).toBe(false))
  })
})
