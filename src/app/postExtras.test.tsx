// @vitest-environment jsdom
// Splitpost v8.1 (20270131600000): the batched read of post skins and stories, and saving them with a new post. Only
// with design_v3 on; without the migration (null) every post is Auto and nothing is offered; a failed save after
// publishing leaves the post as published.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import { AppApiProvider } from './AppApiContext'
import type { AppApi, Features, PostExtras } from './api'
import { rememberPostExtras, usePostExtras, usePostExtrasAvailable, usePostSkin } from './postExtras'
import { createMemberPost } from './publishingStore'

afterEach(cleanup)

const SESSION = { access_token: 't', refresh_token: 'r', user: { id: 'me', email: 'me@example.test' } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: SESSION }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient

function makeApi(designV3: boolean, extras: Partial<AppApi>): AppApi {
  const known: Partial<AppApi> = { features: async () => ({ designV3 }) as Features, ...extras }
  return new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : undefined) }) as AppApi
}
function Wrap({ api, children }: { api: AppApi; children: ReactNode }) {
  return (
    <AuthProvider client={auth}>
      <AppApiProvider api={api}>{children}</AppApiProvider>
    </AuthProvider>
  )
}
function Card({ id }: { id: string }) {
  const x = usePostExtras(id)
  const skin = usePostSkin(id)
  return <p data-testid={`card-${id}`}>{`${skin ?? 'auto'}|${x?.story ?? ''}`}</p>
}
function Offer() {
  return <p data-testid="offer">{String(usePostExtrasAvailable())}</p>
}

describe('post extras', () => {
  it('every card of one moment is one read; unknown skins are Auto; the answer is kept', async () => {
    const postExtras = vi.fn(async (ids: string[]): Promise<Record<string, PostExtras>> => (ids.length ? { a: { skin: 'berry', story: 'Story A' }, b: { skin: 'glitter', story: null } } : {}))
    const api = makeApi(true, { postExtras, setPostExtras: vi.fn() })
    render(
      <Wrap api={api}>
        <Card id="a" />
        <Card id="b" />
        <Card id="c" />
        <Offer />
      </Wrap>,
    )
    await waitFor(() => expect(screen.getByTestId('card-a').textContent).toBe('berry|Story A'))
    expect(screen.getByTestId('card-b').textContent).toBe('auto|')
    expect(screen.getByTestId('card-c').textContent).toBe('auto|')
    const reads = postExtras.mock.calls.map((c) => c[0])
    expect(reads.filter((ids) => ids.length > 0)).toEqual([['a', 'b', 'c']])
    await waitFor(() => expect(screen.getByTestId('offer').textContent).toBe('true'))
  })

  it('without the migration (null): Auto, no story, nothing offered, and no more reads', async () => {
    const postExtras = vi.fn(async () => null)
    const api = makeApi(true, { postExtras, setPostExtras: vi.fn() })
    const { rerender } = render(
      <Wrap api={api}>
        <Card id="a" />
        <Offer />
      </Wrap>,
    )
    // The probe and the first card's read (asked together, before either answered).
    await waitFor(() => expect(postExtras).toHaveBeenCalledTimes(2))
    await act(async () => new Promise((r) => setTimeout(r, 60)))
    expect(screen.getByTestId('card-a').textContent).toBe('auto|')
    expect(screen.getByTestId('offer').textContent).toBe('false')
    const n = postExtras.mock.calls.length
    rerender(
      <Wrap api={api}>
        <Card id="a" />
        <Card id="z" />
        <Offer />
      </Wrap>,
    )
    await act(async () => new Promise((r) => setTimeout(r, 60)))
    expect(postExtras.mock.calls.length).toBe(n)
  })

  it('design_v3 off: never read, never offered', async () => {
    const postExtras = vi.fn(async () => ({}))
    const api = makeApi(false, { postExtras, setPostExtras: vi.fn() })
    render(
      <Wrap api={api}>
        <Card id="a" />
        <Offer />
      </Wrap>,
    )
    await act(async () => new Promise((r) => setTimeout(r, 60)))
    expect(postExtras).not.toHaveBeenCalled()
    expect(screen.getByTestId('offer').textContent).toBe('false')
  })

  it('what the author just saved shows at once', async () => {
    const api = makeApi(true, { postExtras: vi.fn(async () => ({})), setPostExtras: vi.fn() })
    render(
      <Wrap api={api}>
        <Card id="n" />
      </Wrap>,
    )
    await act(async () => new Promise((r) => setTimeout(r, 40)))
    act(() => rememberPostExtras(api, 'n', { skin: 'violet', story: 'Fresh' }))
    expect(screen.getByTestId('card-n').textContent).toBe('violet|Fresh')
    act(() => rememberPostExtras(api, 'n', { skin: null, story: null }))
    expect(screen.getByTestId('card-n').textContent).toBe('auto|')
  })
})

describe('publishing with a skin and a story', () => {
  const base = { text: 'Into the fire', requestId: 'req-1' }
  it('saves them once the post exists (the story trimmed); nothing is saved for Auto with no story', async () => {
    const setPostExtras = vi.fn(async () => undefined)
    const api = { createPost: vi.fn(async () => 'p1'), setPostExtras } as unknown as AppApi
    expect(await createMemberPost(api, { ...base, extras: { skin: 'forest', story: '  Long story  ' } })).toBe('p1')
    expect(setPostExtras).toHaveBeenCalledWith('p1', 'forest', 'Long story')
    setPostExtras.mockClear()
    await createMemberPost(api, { ...base, extras: { skin: null, story: '   ' } })
    expect(setPostExtras).not.toHaveBeenCalled()
  })

  it('a failed save leaves the post published (Auto, no story): the publish still succeeds', async () => {
    const api = { createPost: vi.fn(async () => 'p2'), setPostExtras: vi.fn(async () => Promise.reject(new Error('offline'))) } as unknown as AppApi
    await expect(createMemberPost(api, { ...base, extras: { skin: 'berry', story: 'S' } })).resolves.toBe('p2')
  })
})
