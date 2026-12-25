// @vitest-environment jsdom
/**
 * Premium redesign v8 (design_v3), Community Champions photos and interests (founder decisions Dec 25, 2026; board
 * fields from 20270131400000). A row the board sent with a member id shows that member's public profile photo, signed
 * through avatarLinks; a row without one shows initials, as today. The interest line shows only when the board sent one.
 * Both skins, with and without the period tabs, and nothing of it with design_v3 off.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { AppApi, ChampionRow, ChampionsBoard, ChampionsPeriod, ChampionsPeriodBoard, ChampionsScope, Features } from './api'
import { AppApiProvider } from './AppApiContext'
import { AvatarProvider } from './avatars'
import { ChampionsPage } from './champions'
import { clearSessionCaches } from './sessionCaches'

afterEach(() => {
  cleanup()
  clearSessionCaches()
  document.documentElement.removeAttribute('data-theme')
})

const BASE: Features = { ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true }
const SKINS = ['light', 'dark'] as const
const skin = (s: (typeof SKINS)[number]) => {
  if (s === 'dark') document.documentElement.setAttribute('data-theme', 'dark')
  else document.documentElement.removeAttribute('data-theme')
}

const NAMES = ['Imani Okafor', 'Benny Laurent', 'Noor Haddad', 'Ayo Adebayo', 'You Me']
/** Rows 1, 2 and 4 carry an id and an interest; row 3 an interest only; row 5 (the member) neither. */
const FIELDS: Array<Pick<ChampionRow, 'memberId' | 'interest'>> = [
  { memberId: 'm-imani', interest: 'Food & cooking' },
  { memberId: 'm-benny', interest: 'Comedy' },
  { interest: 'Art' },
  { memberId: 'm-ayo', interest: 'Gaming' },
  {},
]
const PICTURED: Record<string, string> = { 'm-imani': 'https://img.test/imani.jpg', 'm-benny': 'https://img.test/benny.jpg', 'm-ayo': 'https://img.test/ayo.jpg' }

function rows(withFields: boolean) {
  return NAMES.map((displayName, i) => ({ position: i + 1, displayName, points: i === 4 ? 1234 : 1680 - i * 110, ...(withFields ? FIELDS[i] : {}) }))
}
const periodBoard = (scope: ChampionsScope, withFields: boolean): ChampionsPeriodBoard => ({
  scope,
  showInChampions: true,
  me: { position: 5, points: 1234, movement: null },
  rows: rows(withFields).map((r) => ({ ...r, movement: null, rising: false })),
  rising: [],
})
const todayBoard = (period: ChampionsPeriod, withFields: boolean): ChampionsBoard => ({ period, showInChampions: true, me: { position: 5, points: 1234 }, rows: rows(withFields) })

function champsApi(o: { v3?: boolean; periods?: boolean; fields?: boolean; links?: Record<string, string> }) {
  const features = { ...BASE, communityChampions: true, championsPeriods: o.periods !== false, designV2: true, designV3: o.v3 !== false } as Features
  const links = o.links ?? PICTURED
  const avatarLinks = vi.fn(async (ids: string[]) => Object.fromEntries(ids.filter((id) => links[id]).map((id) => [id, { url: links[id], updatedAt: null }])))
  const api = {
    features: async () => features,
    champions: async (p: ChampionsPeriod) => todayBoard(p, o.fields !== false),
    championsPeriod: async (s: ChampionsScope) => periodBoard(s, o.fields !== false),
    championsOptIn: async () => ({ optInWording: '2026-12-25', myOptInWording: '2026-12-25', showInChampions: true }),
    setShowInChampions: async (show: boolean) => show,
    avatarLinks,
  } as unknown as AppApi
  return { api, avatarLinks }
}

function renderChamps(api: AppApi) {
  return render(
    <MemoryRouter initialEntries={['/app/split/champions']}>
      <AppApiProvider api={api}>
        <AvatarProvider>
          <Routes>
            <Route path="/app/split/champions" element={<ChampionsPage />} />
          </Routes>
        </AvatarProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

const faceOf = (li: HTMLElement) => li.querySelector<HTMLElement>('.v8c-av')!

describe('v8 Community Champions photos and interests (design_v3)', () => {
  for (const s of SKINS)
    for (const periods of [true, false]) {
      it(`${s}, ${periods ? 'with' : 'without'} periods: photos for members with an id, initials otherwise, interests only when sent`, async () => {
        skin(s)
        const { api, avatarLinks } = champsApi({ periods })
        renderChamps(api)
        const list = await screen.findByTestId('champions-list')
        const items = within(list).getAllByRole('listitem')
        await waitFor(() => expect(items[0].querySelector('img')).toBeTruthy())
        await waitFor(() => expect(items[3].querySelector('img')).toBeTruthy())
        // Signed through avatarLinks, for the ids the board sent and nothing else.
        const asked = avatarLinks.mock.calls.flatMap((c) => c[0]).sort()
        expect(asked).toEqual(['m-ayo', 'm-benny', 'm-imani'])
        // The podium (1, 2) and a row (4) show the photo; decorative (the name says who).
        for (const [i, url] of [
          [0, PICTURED['m-imani']],
          [1, PICTURED['m-benny']],
          [3, PICTURED['m-ayo']],
        ] as const) {
          const face = faceOf(items[i])
          expect(face.dataset.photo).toBe('true')
          expect(face.classList.contains('v8c-av-photo')).toBe(true)
          expect(face.getAttribute('aria-hidden')).toBe('true')
          const img = face.querySelector('img')!
          expect(img.getAttribute('src')).toBe(url)
          expect(img.getAttribute('alt')).toBe('')
          expect(face.textContent).toBe('')
        }
        // No id: initials, as today (the podium's third and the member's own row).
        expect(faceOf(items[2]).querySelector('img')).toBeNull()
        expect(faceOf(items[2]).textContent).toBe('NH')
        expect(faceOf(items[4]).querySelector('img')).toBeNull()
        expect(faceOf(items[4]).textContent).toBe('YM')
        // Interests only where the board sent one.
        expect(items.map((li) => within(li).queryByTestId('champions-row-interest')?.textContent ?? null)).toEqual(['Food & cooking', 'Comedy', 'Art', 'Gaming', null])
        // Names stay the accessible text of each row.
        expect(items.map((li) => li.textContent!.includes(NAMES[items.indexOf(li)]))).toEqual([true, true, true, true, true])
      })

      it(`${s}, ${periods ? 'with' : 'without'} periods: a board without ids or interests shows initials only and asks for no links`, async () => {
        skin(s)
        const { api, avatarLinks } = champsApi({ periods, fields: false })
        renderChamps(api)
        const list = await screen.findByTestId('champions-list')
        const items = within(list).getAllByRole('listitem')
        expect(items.map((li) => faceOf(li).textContent)).toEqual(['IO', 'BL', 'NH', 'AA', 'YM'])
        expect(list.querySelectorAll('img')).toHaveLength(0)
        expect(within(list).queryAllByTestId('champions-row-face')).toHaveLength(0)
        expect(within(list).queryAllByTestId('champions-row-interest')).toHaveLength(0)
        await new Promise((r) => setTimeout(r, 60))
        expect(avatarLinks).not.toHaveBeenCalled()
      })
    }

  it('an id with no picture, or a picture that fails to load, falls back to initials', async () => {
    const { api } = champsApi({ links: { 'm-imani': 'https://img.test/imani.jpg' } })
    renderChamps(api)
    const list = await screen.findByTestId('champions-list')
    const items = within(list).getAllByRole('listitem')
    const img = await waitFor(() => {
      const el = items[0].querySelector('img')
      expect(el).toBeTruthy()
      return el!
    })
    // m-benny has no picture: initials.
    await waitFor(() => expect(faceOf(items[1]).dataset.photo).toBe('false'))
    expect(faceOf(items[1]).textContent).toBe('BL')
    fireEvent.error(img)
    await waitFor(() => expect(faceOf(items[0]).querySelector('img')).toBeNull())
    expect(faceOf(items[0]).textContent).toBe('IO')
  })

  it('design_v3 off: today’s initials and names, no photos, no interests, no links asked', async () => {
    const { api, avatarLinks } = champsApi({ v3: false })
    renderChamps(api)
    const list = await screen.findByTestId('champions-list')
    const items = within(list).getAllByRole('listitem')
    expect(items.map((li) => li.querySelector('[aria-hidden="true"]')!.textContent)).toEqual(['IO', 'BL', 'NH', 'AA', 'YM'])
    expect(list.querySelectorAll('img, .v8c-av, .v8c-interest')).toHaveLength(0)
    expect(list.textContent).not.toContain('Food & cooking')
    await new Promise((r) => setTimeout(r, 60))
    expect(avatarLinks).not.toHaveBeenCalled()
  })

  it('the stylesheet gates the photo and interest rules on design_v3', () => {
    const css = readFileSync(join(__dirname, 'v8', 'split.css'), 'utf8')
    for (const cls of ['.v8c-av-photo', '.v8c-av-img', '.v8c-interest']) {
      const lines = css.split('\n').filter((l) => l.includes(cls) && l.trim().endsWith('{'))
      expect(lines.length).toBeGreaterThan(0)
      for (const l of lines) expect(l.startsWith(':root[data-design-v3]')).toBe(true)
    }
  })
})
