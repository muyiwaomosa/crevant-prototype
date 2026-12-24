// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import { AppApiProvider } from './AppApiContext'
import { MediaProvider } from './media'
import { VideoProvider } from './video'
import { MosaicGrid, columnsFor, layoutMasonry, mosaicKind, textTone, tileRatio } from './mosaicGrid'
import { TILE_EXCERPT, tileExcerpt, tileLabel } from './profileGrid'
import type { AppApi, Features, Post, PostReactionInfo } from './api'

/** SP-PRODUCT-006A: the shared mosaic grid (Discover, Saved, Profile). */

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const GRACE = { id: '00000000-0000-4000-8000-000000000021', username: 'grace', displayName: 'Grace Mensah' }
const post = (id: string, body: string, media: Post['media'] = null): Post => ({
  id,
  author: GRACE,
  body,
  createdAt: new Date().toISOString(),
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  authorInMyClique: false,
  isMine: false,
  media,
})
const photo = (id: string, w = 1200, h = 900) => post(id, `Photo ${id}`, { kind: 'photo', width: w, height: h, description: null })
const video = (id: string, poster: boolean) => post(id, `Video ${id}`, { kind: 'video', width: 720, height: 1280, description: null, durationMs: 12_000, poster })

const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: SESSION }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient

function makeApi(over: Partial<AppApi> = {}) {
  const asked = { photos: [] as string[], videos: [] as string[] }
  const known: Partial<AppApi> = {
    features: async () => ({ photos: true, reactionsAvailable: true, reactionIdentity: true }) as Features,
    photoStatus: async () => true,
    photoLinks: async (ids: string[]) => {
      asked.photos.push(...ids)
      return Object.fromEntries(ids.filter((i) => i !== 'gone').map((i) => [i, { feed: `/feed/${i}.jpg`, full: `/full/${i}.jpg` }]))
    },
    videoStatus: async () => null as never,
    videoLinks: async (ids: string[]) => {
      asked.videos.push(...ids)
      return Object.fromEntries(ids.map((i) => [i, { src: `/video/${i}.mp4`, poster: `/poster/${i}.jpg` }]))
    },
    postReactions: async (ids: string[]) =>
      Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: false, reaction: i.startsWith('r') ? ({ originalId: 'x' } as never) : null } satisfies PostReactionInfo])),
    ...over,
  }
  const api = new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi
  return { api, asked }
}

function show(posts: Post[], api: AppApi, extra: Partial<Parameters<typeof MosaicGrid>[0]> = {}) {
  return render(
    <AuthProvider client={auth}>
      <MemoryRouter>
        <AppApiProvider api={api}>
          <MediaProvider>
            <VideoProvider>
              <MosaicGrid posts={posts} label="Popular posts" {...extra} />
            </VideoProvider>
          </MediaProvider>
        </AppApiProvider>
      </MemoryRouter>
    </AuthProvider>,
  )
}

afterEach(cleanup)

describe('mosaic layout', () => {
  it('columns: 2 on phones, 3 at tablet widths, 4 in the desktop layout; never tiles narrower than about 120px', () => {
    expect([320, 390, 430, 699].map((w) => columnsFor(w - 24, w))).toEqual([2, 2, 2, 2])
    expect([700, 899].map((w) => columnsFor(560, w))).toEqual([3, 3])
    expect([900, 1280, 1600].map((w) => columnsFor(576, w))).toEqual([4, 4, 4])
    // A narrow container on a wide screen keeps tiles usable.
    expect(columnsFor(300, 1280)).toBe(2)
    expect(columnsFor(400, 1280)).toBe(3)
  })

  it('places each tile in the shortest column, in list order, with its height from its own shape', () => {
    // Column width 100, gap 10: a square is 100 + 10 = 110px (28 rows of 4px, rounded up), a 1:2 portrait 200 + 10.
    const at = layoutMasonry([{ ratio: 1 }, { ratio: 0.5 }, { ratio: 1 }, { ratio: 1 }], 2, 100, 10)
    expect(at.map((p) => p.column)).toEqual([0, 1, 0, 1])
    expect(at[0]).toEqual({ column: 0, span: 1, rowStart: 1, rows: 28 })
    // The second tile is in column 1 from the top; the third goes under the first (column 0 is shorter).
    expect(at[1].rowStart).toBe(1)
    expect(at[2].rowStart).toBe(29)
    // A tile spanning two columns starts below both.
    const wide = layoutMasonry([{ ratio: 1 }, { ratio: 1, span: 2 }], 3, 100, 10)
    expect(wide[1]).toMatchObject({ column: 1, span: 2, rowStart: 1 })
    const after = layoutMasonry([{ ratio: 1 }, { ratio: 1, span: 2 }, { ratio: 1 }], 3, 100, 10)
    expect(after[2].column).toBe(0)
    expect(after[2].rowStart).toBe(29)
  })

  it('tile shapes come from the stored media size, held between 3:4 and 16:10; text by length; kinds and tones are stable', () => {
    expect(tileRatio(photo('a', 1200, 900))).toBeCloseTo(4 / 3)
    expect(tileRatio(photo('b', 1000, 4000))).toBe(0.75)
    expect(tileRatio(photo('c', 4000, 1000))).toBe(1.6)
    expect(tileRatio(post('t', 'Short'))).toBeGreaterThan(tileRatio(post('u', 'x'.repeat(300))))
    expect(mosaicKind(photo('a'))).toBe('photo')
    expect(mosaicKind(video('v', true))).toBe('video')
    expect(mosaicKind(post('t', 'Words'))).toBe('text')
    const tones = new Set(Array.from({ length: 30 }, (_, i) => textTone(`post-${i}`)))
    expect([...tones].sort()).toEqual(['cobalt', 'mint', 'soft'])
    expect(textTone('post-7')).toBe(textTone('post-7'))
  })
})

describe('MosaicGrid', () => {
  it('uses the recorded take poster even when its parent post has only a caption', async () => {
    const { api } = makeApi({
      features: async () => ({ reactionsAvailable: true, reactionIdentity: true, takeSequencing: true, takeV2: true }) as Features,
      takeSegments: async () => ({ r1: [{ position: 1, placement: 'alongside', atMs: 0, clip: true, text: null, durationMs: 4000 }] }),
      takeClipLinks: async () => ({ 'r1:1': { src: '/clip.mp4', poster: '/reaction.jpg' } }),
    })
    show([post('r1', 'Such a cutie')], api)
    expect((await screen.findByTestId('reaction-clip-poster')).getAttribute('src')).toBe('/reaction.jpg')
    expect(screen.getByTestId('mosaic-video-length').textContent).toBe('0:04')
    expect(document.querySelector('video')).toBeNull()
    expect(screen.getByRole('link').getAttribute('aria-label')).toContain('Such a cutie')
  })

  it('each tile is one link to its post, named for the creator and kind; photos use the feed variant, lazily', async () => {
    const { api } = makeApi()
    show([photo('p1'), post('t1', 'Sunday reading list: three books on slow travel.'), video('v1', true)], api)
    const list = screen.getByRole('list', { name: 'Popular posts' })
    const links = within(list).getAllByRole('link')
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/app/post/p1', '/app/post/t1', '/app/post/v1'])
    expect(links[0].getAttribute('aria-label')).toBe('Photo by Grace Mensah: Photo p1')
    expect(links[1].getAttribute('aria-label')).toBe('Post by Grace Mensah: Sunday reading list: three books on slow travel. @grace')
    expect(links[2].getAttribute('aria-label')).toBe('Video by Grace Mensah, 0:12: Video v1')
    const img = (await within(links[0]).findByTestId('mosaic-photo')) as HTMLImageElement
    expect(img.getAttribute('src')).toBe('/feed/p1.jpg')
    expect(img.getAttribute('loading')).toBe('lazy')
    expect(img.getAttribute('decoding')).toBe('async')
    expect(img.getAttribute('alt')).toBe('')
  })

  it('videos: the poster (lazy) with the video badge; without a poster the branded placeholder, and no video link is even asked for', async () => {
    const { api, asked } = makeApi()
    show([video('v1', true), video('v2', false)], api)
    const [withPoster, without] = screen.getAllByTestId('mosaic-tile')
    const poster = (await within(withPoster).findByTestId('mosaic-poster')) as HTMLImageElement
    expect(poster.getAttribute('src')).toBe('/poster/v1.jpg')
    expect(poster.getAttribute('loading')).toBe('lazy')
    expect(within(withPoster).getByTestId('mosaic-video-badge')).toBeTruthy()
    expect(within(without).getByTestId('mosaic-video-neutral')).toBeTruthy()
    expect(within(without).getByTestId('mosaic-video-badge')).toBeTruthy()
    // SP-PRODUCT-007: the length on the video badge, and in the tile's name (WCAG 2.5.3).
    expect(within(withPoster).getByTestId('mosaic-video-length').textContent).toBe('0:12')
    expect(withPoster.getAttribute('aria-label')).toBe('Video by Grace Mensah, 0:12: Video v1')
    expect(within(without).queryByTestId('mosaic-poster')).toBeNull()
    // The placeholder is branded (midnight to cobalt with a play disc), never an empty tile.
    expect(within(without).getByTestId('mosaic-video-neutral').className).toContain('from-brand-700')
    // Never a <video> element: nothing plays and no file is read.
    expect(document.querySelector('video')).toBeNull()
    await waitFor(() => expect(asked.videos).toEqual(['v1']))
  })

  it('label in name (WCAG 2.5.3): every tile\'s visible text is in its label, in the same order, however long the words', async () => {
    const { api } = makeApi()
    const long = `${'Slow travel, line one.\n'.repeat(20)}The end.`
    show([post('t1', long), post('t2', 'Short words'), photo('p1'), video('v1', false)], api)
    const norm = (t: string | null) => (t ?? '').replace(/\s+/g, ' ').trim()
    const tiles = screen.getAllByTestId('mosaic-tile')
    for (const tile of tiles) {
      const label = norm(tile.getAttribute('aria-label'))
      const visible = norm(Array.from(tile.querySelectorAll('[data-testid="mosaic-text"] > span')).map((e) => e.textContent).join(' '))
      expect(label).toContain(visible)
    }
    // The long post: the tile shows exactly the label's excerpt (cut with an ellipsis), then the @username.
    const first = within(tiles[0]).getByTestId('mosaic-text')
    expect(first.textContent).toBe(`${tileExcerpt(long)}@grace`)
    expect(tileExcerpt(long).length).toBe(TILE_EXCERPT)
    expect(tileExcerpt(long).endsWith('…')).toBe(true)
    expect(tiles[0].getAttribute('aria-label')).toBe(`Post by Grace Mensah: ${norm(tileExcerpt(long))} @grace`)
    expect(tiles[1].getAttribute('aria-label')).toBe('Post by Grace Mensah: Short words @grace')
  })

  it('tileLabel: kind, creator, the video length where the tile shows it, the excerpt and the @username where shown', () => {
    const v = video('v9', true)
    expect(tileLabel(v, {})).toBe('Video by Grace Mensah: Video v9')
    expect(tileLabel(v, { length: true })).toBe('Video by Grace Mensah, 0:12: Video v9')
    expect(tileLabel(v, { length: true, repost: true })).toBe('You reposted. Video by Grace Mensah, 0:12: Video v9')
    expect(tileLabel(photo('p9'), { length: true })).toBe('Photo by Grace Mensah: Photo p9')
    expect(tileLabel(post('t9', 'Two\n\nlines'), { take: true, handle: true })).toBe('Reaction by Grace Mensah: Two lines @grace')
    expect(tileLabel(post('t8', '   '), { handle: false })).toBe('Post by Grace Mensah')
    expect(tileLabel(post('t7', 'x'.repeat(300)), {})).toBe(`Post by Grace Mensah: ${'x'.repeat(TILE_EXCERPT - 1)}…`)
    expect(tileExcerpt('  kept\nbreaks  ')).toBe('kept\nbreaks')
  })

  it('a reaction carries the cobalt-and-mint mark in a white chip and is named a reaction', async () => {
    const { api } = makeApi()
    show([post('r1', 'My take on this'), post('t2', 'Not a reaction')], api)
    const [reaction, plain] = screen.getAllByTestId('mosaic-tile')
    const badge = await within(reaction).findByTestId('mosaic-reaction-badge')
    expect(within(badge).getByTestId('splitpost-reaction-icon')).toBeTruthy()
    await waitFor(() => expect(reaction.getAttribute('aria-label')).toBe('Reaction by Grace Mensah: My take on this @grace'))
    expect(within(plain).queryByTestId('mosaic-reaction-badge')).toBeNull()
    // Badges are decorative: the link's name says what it is.
    expect(badge.closest('[aria-hidden="true"]')).toBeTruthy()
  })

  it('text tiles: the words in one of the three treatments, decorative inside the named link', () => {
    const { api } = makeApi()
    show([post('t1', 'Words first'), post('t2', 'More words'), post('t3', 'And more')], api)
    for (const tile of screen.getAllByTestId('mosaic-tile')) {
      expect(tile.dataset.kind).toBe('text')
      expect(tile.className).toMatch(new RegExp(`sig-tone-${textTone(tile.dataset.postId!)}`))
      expect(within(tile).getByTestId('mosaic-text').getAttribute('aria-hidden')).toBe('true')
    }
  })

  it('a photo whose link is gone shows a quiet placeholder; an unavailable post is a tile without a link, its action kept', async () => {
    const { api } = makeApi()
    show([photo('gone'), post('x1', '')], api, { unavailable: (p) => !p.body, action: (p) => <button type="button">Remove {p.id}</button> })
    expect(await screen.findByTestId('mosaic-missing')).toBeTruthy()
    expect(screen.getByTestId('mosaic-unavailable').textContent).toContain('no longer available')
    expect(screen.getAllByRole('link')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Remove x1' })).toBeTruthy()
    // The action sits beside the link, never inside it.
    expect(screen.getByRole('button', { name: 'Remove gone' }).closest('a')).toBeNull()
  })

  it('tokens: every --sig-* variable is a shared design_v2 token; the stated pairs pass WCAG AA (4.5:1) in light and dark; mint never carries white text', () => {
    const css = readFileSync(join(__dirname, 'mosaicGrid.css'), 'utf8')
    const lightCss = readFileSync(join(__dirname, 'designV2.css'), 'utf8')
    const darkCss = readFileSync(join(__dirname, 'designV2Dark.css'), 'utf8')
    const blockOf = (src: string, open: string) => src.slice(src.indexOf(open), src.indexOf('}', src.indexOf(open)))
    const lightTokens = blockOf(lightCss, ":root[data-design='v2'] {")
    const darkTokens = blockOf(darkCss, ":root[data-design='v2'][data-theme='dark'] {")
    // Porcelain (SP-PRODUCT-007): no colour of its own, in any rule (comments aside), and no per-screen dark block.
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(rules).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i)
    expect(rules).not.toContain("data-theme='dark'")
    const sig = blockOf(css, '.sig {')
    const names = [...sig.matchAll(/--sig-([a-z-]+):\s*([^;]+);/g)]
    expect(names.length).toBeGreaterThan(15)
    for (const [, name, value] of names) expect(value.trim(), `--sig-${name}`).toMatch(/^var\(--color-[a-z0-9-]+\)$/)
    /** A shared token's colour in a theme: the dark block first (then the light one), following var(--color-...). */
    const color = (name: string, dark: boolean, depth = 0): string => {
      const find = (src: string) => src.match(new RegExp(`--color-${name}:\\s*([^;]+);`, 'i'))?.[1].trim().toLowerCase()
      const v = (dark ? find(darkTokens) : undefined) ?? find(lightTokens)
      if (!v) throw new Error(`no token ${name}`)
      const ref = v.match(/^var\(--color-([a-z0-9-]+)\)$/)
      if (ref && depth < 6) return color(ref[1], dark, depth + 1)
      if (!/^#[0-9a-f]{6}$/.test(v)) throw new Error(`token ${name} is not a colour: ${v}`)
      return v
    }
    const of = (n: string, dark: boolean) => {
      const v = sig.match(new RegExp(`--sig-${n}:\\s*var\\(--color-([a-z0-9-]+)\\)`))?.[1]
      if (!v) throw new Error(`no --sig-${n}`)
      return color(v, dark)
    }
    const lum = (hex: string) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    }
    const ratio = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
      return (x + 0.05) / (y + 0.05)
    }
    for (const dark of [false, true]) {
      const T = (n: string) => of(n, dark)
      for (const [fg, bg] of [
        ['on-cobalt', 'cobalt'],
        ['ink', 'mint'],
        ['on-band', 'band'],
        ['text', 'soft'],
        ['text', 'surface'],
        ['muted', 'surface'],
        ['accent', 'surface'],
        ['field-text', 'field-bg'],
        ['chip-text', 'chip'],
      ])
        expect(ratio(T(fg), T(bg)), `${dark ? 'dark' : 'light'}: --sig-${fg} on --sig-${bg} (${T(fg)} on ${T(bg)})`).toBeGreaterThanOrEqual(4.5)
      expect(ratio('#ffffff', T('mint'))).toBeLessThan(4.5)
    }
    expect(css).toMatch(/\.sig-tone-mint \{\s*background: var\(--sig-mint\);\s*color: var\(--sig-ink\);/)
  })
})
