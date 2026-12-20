// @vitest-environment jsdom
// SP-UX-002 v1.3 S7: Community Champions in the app (AC-7.3-1, AC-7.3-P7 app half). The database side, P1 and
// the counted categories are proven in supabase/tests-local/830_ux13_champions.sql.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AppApi, ChampionsBoard, ChampionsPeriod, Features } from './api'
import { AppApiError, createSupabaseApi, toChampionsBoard } from './api'
import { AppApiProvider } from './AppApiContext'
import { ChampionsEntry, ChampionsPage } from './champions'
import { BlockButton } from './governance'
import { readLoadCache, writeLoadCache } from './loadCache'
import { clearSessionCaches } from './sessionCaches'

afterEach(() => {
  cleanup()
  clearSessionCaches()
})

// ---------------------------------------------------------------------------
// The data layer.

type Answer = { data?: unknown; error?: unknown }
function fakeClient(answers: Answer[]) {
  const calls: Array<{ fn: string; args: Record<string, unknown> | undefined }> = []
  const client = {
    async rpc(fn: string, args?: Record<string, unknown>) {
      calls.push({ fn, args })
      const a = answers.shift()
      if (!a) throw new Error('unexpected extra call')
      return { data: a.data ?? null, error: a.error ?? null }
    },
  }
  return { api: createSupabaseApi(client as unknown as SupabaseClient, 'u1'), calls }
}
const missing = (fn: string, params: string) => ({
  code: 'PGRST202',
  message: `Could not find the function public.${fn}(${params}) in the schema cache`,
  details: '',
  hint: null,
})
const refusal = (code: string) => ({ code: 'P0001', message: code, details: '', hint: '' })

describe('SP-UX-002 v1.3 S7: the Champions data layer', () => {
  it('reads the ranking for a period, keeping only display name, position and points', async () => {
    const { api, calls } = fakeClient([
      {
        data: {
          period: 'month',
          show_in_champions: true,
          me: { position: 2, points: 70 },
          rows: [
            { position: 2, display_name: 'Marcus H.', points: 70, username: 'leak', member_id: 'x' },
            { position: 1, display_name: 'Adaeze N.', points: 80 },
            { position: 'bad', display_name: 'Nope', points: 1 },
          ],
        },
      },
    ])
    expect(await api.champions!('month')).toEqual({
      period: 'month',
      showInChampions: true,
      me: { position: 2, points: 70 },
      rows: [
        { position: 1, displayName: 'Adaeze N.', points: 80 },
        { position: 2, displayName: 'Marcus H.', points: 70 },
      ],
    })
    expect(calls).toEqual([{ fn: 'app_champions', args: { p_period: 'month' } }])
  })

  it('is null before the function exists and while the switch is off; other refusals are errors', async () => {
    expect(await fakeClient([{ error: missing('app_champions', 'p_period') }]).api.champions!('week')).toBeNull()
    expect(await fakeClient([{ error: refusal('not_available') }]).api.champions!('week')).toBeNull()
    await expect(fakeClient([{ error: refusal('invalid_request') }]).api.champions!('week')).rejects.toBeInstanceOf(AppApiError)
  })

  it('saves the member’s own choice, and refuses before the function exists', async () => {
    const { api, calls } = fakeClient([{ data: { show_in_champions: false } }])
    expect(await api.setShowInChampions!(false)).toBe(false)
    expect(calls).toEqual([{ fn: 'app_champions_set_show', args: { p_show: false } }])
    await expect(fakeClient([{ error: missing('app_champions_set_show', 'p_show') }]).api.setShowInChampions!(true)).rejects.toMatchObject({ code: 'not_available' })
  })

  it('reads the switch from app_features (absent means off)', async () => {
    expect((await fakeClient([{ data: { community_champions: true } }]).api.features())?.communityChampions).toBe(true)
    expect((await fakeClient([{ data: { ads: true } }]).api.features())?.communityChampions).toBe(false)
  })

  it('treats a malformed answer as nobody ranked and not shown', () => {
    expect(toChampionsBoard(null, 'all')).toEqual({ period: 'all', showInChampions: false, me: null, rows: [] })
  })
})

// ---------------------------------------------------------------------------
// The page.

/** A server that applies the member's choice on every read, like app_champions. */
function server(opts: { on?: boolean } = {}) {
  const others = [
    { displayName: 'Adaeze N.', points: 212 },
    { displayName: 'Marcus H.', points: 188 },
  ]
  const state = { show: false, blocked: new Set<string>() }
  const champions = vi.fn(async (period: ChampionsPeriod): Promise<ChampionsBoard | null> => {
    const list = [...others, ...(state.show ? [{ displayName: 'You Me', points: 36 }] : [])]
      .filter((r) => !state.blocked.has(r.displayName))
      .sort((a, b) => b.points - a.points)
      .map((r, i) => ({ position: i + 1, ...r }))
    const me = list.find((r) => r.displayName === 'You Me')
    return { period, showInChampions: state.show, me: me ? { position: me.position, points: me.points } : null, rows: list }
  })
  const setShowInChampions = vi.fn(async (show: boolean) => {
    state.show = show
    return show
  })
  const features = vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, communityChampions: opts.on !== false }) as Features)
  const base: Partial<AppApi> = { champions, setShowInChampions, features, block: vi.fn(async () => undefined) }
  const api = new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : () => Promise.reject(new Error(`unexpected call: ${k}`))),
  }) as AppApi
  return { api, state, champions, setShowInChampions }
}

function renderAt(api: AppApi, path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppApiProvider api={api}>
        <Routes>
          <Route path="/app/split" element={<ChampionsEntry />} />
          <Route path="/app/split/champions" element={<ChampionsPage />} />
        </Routes>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

describe('SP-UX-002 v1.3 S7: the Champions page', () => {
  it('is reached from My Split; the opt-in is off by default and the member is hidden (AC-7.3-1)', async () => {
    const { api } = server()
    renderAt(api, '/app/split')
    const entry = await screen.findByTestId('split-champions-entry')
    expect(entry.getAttribute('href')).toBe('/app/split/champions')
    expect(within(entry).getByTestId('split-champions-teaser').textContent).toBe('See who’s helping the community most')
    cleanup()
    renderAt(api, '/app/split/champions')
    const toggle = await screen.findByRole('switch', { name: 'Show me on the Splitpost leaderboard' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(screen.getByTestId('champions-me').textContent).toContain('You’re hidden from rankings')
    expect(within(screen.getByTestId('champions-list')).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['1ANAdaeze N.≈ 212 CPabout 212 Connection Points', '2MHMarcus H.≈ 188 CPabout 188 Connection Points'])
  })

  it('opting in and out shows at once, each time read fresh from the server (AC-7.3-P7)', async () => {
    const { api, champions, setShowInChampions } = server()
    renderAt(api, '/app/split/champions')
    const toggle = await screen.findByRole('switch', { name: 'Show me on the Splitpost leaderboard' })
    fireEvent.click(toggle)
    await waitFor(() => expect(screen.getByTestId('champions-me').textContent).toBe('#3You36 verified points this week'))
    expect(setShowInChampions).toHaveBeenLastCalledWith(true)
    expect(screen.getByTestId('champions-list').textContent).toContain('You Me')
    fireEvent.click(screen.getByRole('switch', { name: 'Show me on the Splitpost leaderboard' }))
    await waitFor(() => expect(screen.getByTestId('champions-me').textContent).toContain('You’re hidden from rankings'))
    expect(screen.getByTestId('champions-list').textContent).not.toContain('You Me')
    expect(setShowInChampions).toHaveBeenLastCalledWith(false)
    // Every read went to the server: the first load and one after each choice.
    expect(champions).toHaveBeenCalledTimes(3)
  })

  it('never serves a kept answer: coming back after a block reads again and shows the change without a reload', async () => {
    const { api, state, champions } = server()
    const first = renderAt(api, '/app/split/champions')
    await screen.findByText('Marcus H.')
    first.unmount()
    // Even an entry under the Champions key (none is ever written) is not read.
    writeLoadCache(api, 'champions:week', { period: 'week', showInChampions: false, me: null, rows: [{ position: 1, displayName: 'Stale', points: 1 }] })
    state.blocked.add('Marcus H.')
    renderAt(api, '/app/split/champions')
    await waitFor(() => expect(screen.getByTestId('champions-list').textContent).toBe('1ANAdaeze N.≈ 212 CPabout 212 Connection Points'))
    expect(screen.queryByText('Stale')).toBeNull()
    expect(champions).toHaveBeenCalledTimes(2)
  })

  it('switches between Weekly, Monthly and All-time, reading each fresh', async () => {
    const { api, champions } = server()
    renderAt(api, '/app/split/champions')
    await screen.findByText('Marcus H.')
    fireEvent.click(screen.getByRole('tab', { name: 'Monthly' }))
    await waitFor(() => expect(champions).toHaveBeenLastCalledWith('month'))
    expect(screen.getByText(/earned this month\. Recognition only, no prizes\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'All-time' }))
    await waitFor(() => expect(champions).toHaveBeenLastCalledWith('all'))
    fireEvent.click(screen.getByRole('tab', { name: 'Weekly' }))
    await waitFor(() => expect(champions).toHaveBeenCalledTimes(4))
    fireEvent.click(screen.getByRole('button', { name: 'How rankings work' }))
    expect(screen.getByTestId('champions-how').textContent).toContain('Members who switch this off are skipped, and the ranks close up.')
    // Founder decision (Dec 18): the Counts line never says referral points count, and names no weekly Boost.
    const counts = screen.getByTestId('champions-counts').textContent ?? ''
    expect(counts).toMatch(/^Counts: confirmed Clique points from qualified views/)
    expect(counts).not.toMatch(/referral/i)
    expect(counts).not.toMatch(/boost|weekly bonus/i)
    expect(screen.getByTestId('champions-how').textContent).toContain('Referral points never count on any board')
  })

  it('shows nothing while the switch is off', async () => {
    const { api, champions } = server({ on: false })
    renderAt(api, '/app/split/champions')
    await screen.findByText(/This page/)
    expect(screen.queryByTestId('champions-page')).toBeNull()
    cleanup()
    renderAt(api, '/app/split')
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByTestId('split-champions-entry')).toBeNull()
    expect(champions).not.toHaveBeenCalled()
  })

  it('a block clears anything kept under the Champions key', async () => {
    const { api } = server()
    writeLoadCache(api, 'champions:week', { rows: [] })
    render(
      <MemoryRouter>
        <AppApiProvider api={api}>
          <BlockButton memberId="m2" name="Marcus" onBlocked={() => undefined} />
        </AppApiProvider>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Block Marcus' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Block' }))
    await waitFor(() => expect(readLoadCache(api, 'champions:week')).toBeUndefined())
  })
})
