// @vitest-environment jsdom
// Premium redesign v8 (20270131400000; founder decisions Dec 25, 2026): the Champions opt-in wording, the re-opt-in
// prompt, and the rows' member id and interest.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AppApi, ChampionsBoard, ChampionsPeriod, Features } from './api'
import { createSupabaseApi, toChampionsBoard, toChampionsPeriodBoard } from './api'
import { AppApiProvider } from './AppApiContext'
import {
  ChampionsPage,
  CURRENT_OPT_IN_WORDING,
  REOPT_IN_PROMPT,
  SHOW_ME_DETAIL,
  SHOW_ME_DETAIL_V8,
  needsReOptIn,
  optInWordingToRecord,
  showMeDetail,
} from './champions'
import { clearSessionCaches } from './sessionCaches'

afterEach(() => {
  cleanup()
  clearSessionCaches()
})

const OLD = 'Let other members see your display name, ranking, approximate Connection Points and progress. Your private activity and Clique membership stay private. You can turn this off anytime.'
const NEW = 'Let other members see your display name, profile photo, main interest, ranking, approximate Connection Points and progress. Your private activity and Clique membership stay private. You can turn this off anytime.'
const ID = '00000000-0000-4000-8000-000000000a01'

describe('the opt-in wording', () => {
  it('keeps both approved texts word for word, and the prompt', () => {
    expect(SHOW_ME_DETAIL).toBe(OLD)
    expect(SHOW_ME_DETAIL_V8).toBe(NEW)
    expect(REOPT_IN_PROMPT).toBe('Turn on again to show your photo')
    expect(CURRENT_OPT_IN_WORDING).toBe('2026-12-25')
  })

  it('shows the new text only when the server reports it as current (member Production keeps the old)', () => {
    expect(showMeDetail({ optInWording: '2026-12-25' })).toBe(NEW)
    expect(showMeDetail({})).toBe(OLD)
    expect(showMeDetail({ optInWording: null })).toBe(OLD)
    expect(showMeDetail({ optInWording: '2030-01-01' })).toBe(OLD)
    expect(showMeDetail(null)).toBe(OLD)
    expect(optInWordingToRecord({ optInWording: '2026-12-25' })).toBe('2026-12-25')
    expect(optInWordingToRecord({})).toBeUndefined()
  })

  it('offers the prompt only to a shown member on an earlier or missing wording', () => {
    expect(needsReOptIn({ showInChampions: true, optInWording: '2026-12-25', myOptInWording: null })).toBe(true)
    expect(needsReOptIn({ showInChampions: true, optInWording: '2026-12-25', myOptInWording: '2025-01-01' })).toBe(true)
    expect(needsReOptIn({ showInChampions: true, optInWording: '2026-12-25' })).toBe(true)
    expect(needsReOptIn({ showInChampions: true, optInWording: '2026-12-25', myOptInWording: '2026-12-25' })).toBe(false)
    expect(needsReOptIn({ showInChampions: false, optInWording: '2026-12-25', myOptInWording: null })).toBe(false)
    expect(needsReOptIn({ showInChampions: true, myOptInWording: null })).toBe(false)
  })
})

describe('parsing', () => {
  it('keeps a well-formed member id and the interest (anything else dropped)', () => {
    const b = toChampionsBoard(
      {
        show_in_champions: true, me: null,
        rows: [
          { position: 1, display_name: 'Ada', points: 210, member_id: ID, interest: 'Food & cooking', username: 'leak' },
          { position: 2, display_name: 'Ben', points: 180, member_id: 'x', interest: '' },
          { position: 3, display_name: 'Cy', points: 170 },
        ],
      },
      'week',
    )
    expect(b.rows).toEqual([
      { position: 1, displayName: 'Ada', points: 210, memberId: ID, interest: 'Food & cooking' },
      { position: 2, displayName: 'Ben', points: 180 },
      { position: 3, displayName: 'Cy', points: 170 },
    ])
    const p = toChampionsPeriodBoard({ show_in_champions: true, me: null, rows: [{ position: 1, display_name: 'Ada', points: 210, movement: 1, rising: true, member_id: ID }], rising: [] }, 'week')
    expect(p?.rows[0]).toEqual({ position: 1, displayName: 'Ada', points: 210, movement: 1, rising: true, memberId: ID })
  })

  it('records the wording only when given (the earlier call otherwise), and reads the wording; null when missing or off', async () => {
    const calls: Array<{ fn: string; args: unknown }> = []
    const answers: Array<{ data?: unknown; error?: unknown }> = [
      { data: { show_in_champions: true } },
      { data: { show_in_champions: true } },
      { data: { opt_in_wording: '2026-12-25', show_in_champions: true, my_opt_in_wording: null } },
      { error: { code: 'PGRST202', message: 'Could not find the function public.app_champions_opt_in without parameters in the schema cache' } },
      { error: { code: 'P0001', message: 'not_available' } },
      { error: { code: 'P0001', message: 'no_pilot_access' } },
    ]
    const client = { rpc: async (fn: string, args: unknown) => (calls.push({ fn, args }), { data: null, error: null, ...answers.shift() }) }
    const api = createSupabaseApi(client as unknown as SupabaseClient, 'u1')
    await api.setShowInChampions!(true, '2026-12-25')
    await api.setShowInChampions!(true)
    expect(calls).toEqual([
      { fn: 'app_champions_set_show', args: { p_show: true, p_wording: '2026-12-25' } },
      { fn: 'app_champions_set_show', args: { p_show: true } },
    ])
    expect(await api.championsOptIn!()).toEqual({ showInChampions: true, optInWording: '2026-12-25', myOptInWording: null })
    expect(await api.championsOptIn!()).toBeNull()
    expect(await api.championsOptIn!()).toBeNull()
    await expect(api.championsOptIn!()).rejects.toBeTruthy()
  })
})

function server(wording: { optInWording?: string | null; myOptInWording?: string | null }, show: boolean) {
  const state = { show, mine: wording.myOptInWording ?? null }
  const champions = vi.fn(async (period: ChampionsPeriod): Promise<ChampionsBoard | null> => ({
    period, showInChampions: state.show, me: null, rows: [{ position: 1, displayName: 'Ada N.', points: 210 }],
  }))
  const championsOptIn = vi.fn(async () => ({ showInChampions: state.show, optInWording: wording.optInWording ?? null, myOptInWording: state.show ? state.mine : null }))
  const setShowInChampions = vi.fn(async (s: boolean, w?: string) => {
    state.show = s
    state.mine = s ? (w ?? null) : null
    return s
  })
  const features = vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, communityChampions: true }) as Features)
  const base: Partial<AppApi> = { champions, setShowInChampions, features, ...('optInWording' in wording ? { championsOptIn } : {}) }
  const api = new Proxy(base, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : () => Promise.reject(new Error(`unexpected call: ${k}`))) }) as AppApi
  return { api, setShowInChampions }
}

function renderPage(api: AppApi) {
  return render(
    <MemoryRouter initialEntries={['/app/split/champions']}>
      <AppApiProvider api={api}>
        <Routes>
          <Route path="/app/split/champions" element={<ChampionsPage />} />
        </Routes>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

describe('the Champions page', () => {
  it('member Production (no wording reported): today\'s text, the earlier call, no prompt', async () => {
    const { api, setShowInChampions } = server({}, false)
    renderPage(api)
    expect((await screen.findByTestId('champions-show-detail')).textContent).toBe(OLD)
    fireEvent.click(screen.getByRole('switch', { name: 'Show me on the Splitpost leaderboard' }))
    await waitFor(() => expect(setShowInChampions).toHaveBeenLastCalledWith(true))
    expect(screen.queryByTestId('champions-reoptin')).toBeNull()
  })

  it('the new wording current: the new text, and turning it on records it', async () => {
    const { api, setShowInChampions } = server({ optInWording: '2026-12-25', myOptInWording: null }, false)
    renderPage(api)
    expect((await screen.findByTestId('champions-show-detail')).textContent).toBe(NEW)
    expect(screen.queryByTestId('champions-reoptin')).toBeNull()
    fireEvent.click(screen.getByRole('switch', { name: 'Show me on the Splitpost leaderboard' }))
    await waitFor(() => expect(setShowInChampions).toHaveBeenLastCalledWith(true, '2026-12-25'))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Show me on the Splitpost leaderboard' }).getAttribute('aria-checked')).toBe('true'))
    expect(screen.queryByTestId('champions-reoptin')).toBeNull()
  })

  it('shown under the old wording: the prompt, which records the new wording and then goes away', async () => {
    const { api, setShowInChampions } = server({ optInWording: '2026-12-25', myOptInWording: null }, true)
    renderPage(api)
    const prompt = await screen.findByTestId('champions-reoptin')
    expect(prompt.textContent).toBe('Turn on again to show your photo')
    fireEvent.click(prompt)
    await waitFor(() => expect(setShowInChampions).toHaveBeenLastCalledWith(true, '2026-12-25'))
    await waitFor(() => expect(screen.queryByTestId('champions-reoptin')).toBeNull())
  })
})
