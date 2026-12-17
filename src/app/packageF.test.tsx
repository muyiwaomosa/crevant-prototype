// @vitest-environment jsdom
// SP-PRODUCT-003 v3.1 Package F: the pilot view of My Split. The switch (pilot_split) is off on Staging until the
// founder turns it on; there is then no entry in My Split and /app/split/pilot is not found.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import { toPilotSplit, type AppApi, type Features } from './api'
import { AppApiProvider } from './AppApiContext'
import { PilotSplitEntry, PilotSplitPage, cp } from './pilotSplit'
import { PILOT_SAMPLE as SAMPLE } from '../test/pilotSplitSample'

afterEach(() => cleanup())

const features = (over: Partial<Features>) =>
  vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...over }) as Features)
const on = () => features({ pilotSplit: true, pilotSplitAvailable: true })

function show(over: Partial<AppApi>, node: ReactNode, at = '/app/split/pilot') {
  const api = new Proxy(over, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : () => Promise.reject(new Error(`unexpected call: ${k}`))),
  }) as AppApi
  return render(
    <MemoryRouter initialEntries={[at]}>
      <AppApiProvider api={api}>
        <Routes>
          <Route path="*" element={node} />
        </Routes>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

const pilot = () => vi.fn(async () => toPilotSplit(SAMPLE))

describe('Package F: off', () => {
  it('no entry, and the page is not found, with no pilot call', async () => {
    const myPilotSplit = vi.fn()
    show({ features: features({}), myPilotSplit }, <><PilotSplitEntry /><PilotSplitPage fallback={<p>Not found</p>} /></>)
    expect(await screen.findByText('Not found')).toBeTruthy()
    expect(screen.queryByTestId('split-pilot-entry')).toBeNull()
    expect(myPilotSplit).not.toHaveBeenCalled()
  })

  it('a server without Package F (the switch on but not named) shows nothing either', async () => {
    show({ features: features({ pilotSplit: true }) }, <><PilotSplitEntry /><PilotSplitPage fallback={<p>Not found</p>} /></>)
    expect(await screen.findByText('Not found')).toBeTruthy()
    expect(screen.queryByTestId('split-pilot-entry')).toBeNull()
  })
})

describe('Package F: on', () => {
  it('My Split links to the Pilot preview', async () => {
    show({ features: on() }, <PilotSplitEntry />, '/app/split')
    const link = await screen.findByTestId('split-pilot-entry')
    expect(link.getAttribute('href')).toBe('/app/split/pilot')
  })

  it('shows the four point figures, progress toward 2,500 and the disclosure, with no money anywhere', async () => {
    show({ features: on(), myPilotSplit: pilot() }, <PilotSplitPage fallback={<p>Not found</p>} />)
    await screen.findByTestId('pilot-split')
    expect(screen.getByTestId('pilot-lifetime').textContent).toBe('1,216 CP')
    expect(screen.getByTestId('pilot-available').textContent).toBe('916 CP')
    expect(screen.getByTestId('pilot-pending').textContent).toBe('6 CP')
    expect(screen.getByTestId('pilot-redeemed').textContent).toBe('300 CP')
    const bar = screen.getByRole('progressbar', { name: 'Progress toward 2,500 CP' })
    expect(bar.getAttribute('aria-valuenow')).toBe('916')
    expect(bar.getAttribute('aria-valuemax')).toBe('2500')
    expect(screen.getByTestId('pilot-remaining').textContent).toBe('1,584 CP to go')
    expect(screen.getByTestId('pilot-disclosure').textContent).toMatch(/nothing here is paid, redeemable or guaranteed/)
    expect(document.body.textContent).not.toMatch(/\$|dollar|cents|CA\$|USD|CAD/)
  })

  // The hosted B to F acceptance (e2e/hosted/sp-product-003-bf.hosted.cjs, F1) reads the page this way: the disclosure
  // beside the pilot body in the same parent, and the milestone explanation in the card that holds the list
  // (staging acceptance run #28 looked for both inside the wrong element).
  it('keeps the disclosure beside the pilot body and the milestone explanation in the milestones card', async () => {
    show({ features: on(), myPilotSplit: pilot() }, <PilotSplitPage fallback={<p>Not found</p>} />)
    const body = await screen.findByTestId('pilot-split')
    const disclosure = screen.getByTestId('pilot-disclosure')
    expect(body.contains(disclosure)).toBe(false)
    expect(disclosure.parentElement).toBe(body.parentElement)
    expect(disclosure.textContent).toMatch(/simulation/)
    const list = within(body).getByTestId('pilot-milestones')
    expect(list.textContent).not.toMatch(/Milestones are not worth points/)
    expect(list.parentElement?.textContent).toMatch(/Milestones are not worth points/)
    expect(list.querySelectorAll('[data-testid^="pilot-milestone-"]').length).toBeGreaterThan(0)
  })

  it('lists the qualification checklist with its thresholds, met and not yet', async () => {
    show({ features: on(), myPilotSplit: pilot() }, <PilotSplitPage fallback={<p>Not found</p>} />)
    const list = await screen.findByTestId('pilot-checklist')
    const items = within(list).getAllByRole('listitem')
    expect(items.map((i) => i.getAttribute('data-testid'))).toEqual([
      'pilot-check-points', 'pilot-check-account_age', 'pilot-check-active_days', 'pilot-check-verified', 'pilot-check-policies', 'pilot-check-good_standing',
    ])
    expect(screen.getByTestId('pilot-check-points').textContent).toBe('2,500 CP available (not yet)')
    expect(screen.getByTestId('pilot-check-active_days').textContent).toBe('Active on 8 days in the last 30 (you: 3) (not yet)')
    expect(screen.getByTestId('pilot-check-verified').getAttribute('data-met')).toBe('true')
    expect(screen.getByTestId('pilot-qualification-state').textContent).toMatch(/Every check must be met/)
  })

  it('shows milestones as recognition only, reached or not', async () => {
    show({ features: on(), myPilotSplit: pilot() }, <PilotSplitPage fallback={<p>Not found</p>} />)
    await screen.findByTestId('pilot-milestones')
    expect(screen.getByTestId('pilot-milestone-100').getAttribute('data-reached')).toBe('true')
    expect(screen.getByTestId('pilot-milestone-2500').getAttribute('data-reached')).toBe('false')
    expect(screen.getByTestId('pilot-milestone-2500').textContent).toMatch(/Unlock Your Split/)
    expect(screen.getByText('Recognition for your lifetime points. Milestones are not worth points.')).toBeTruthy()
  })

  it('shows relationship progression, readers by level and points per post', async () => {
    show({ features: on(), myPilotSplit: pilot() }, <PilotSplitPage fallback={<p>Not found</p>} />)
    const rels = await screen.findAllByTestId('pilot-relationship')
    expect(rels).toHaveLength(2)
    expect(rels[0].textContent).toMatch(/Ana Ruiz/)
    expect(rels[0].textContent).toMatch(/6 CP a read · 3 weeks · 1 more week to Regular \(8 CP\)/)
    expect(rels[1].textContent).toMatch(/the top level/)
    expect(screen.getByTestId('pilot-readers').textContent).toBe('Your readers: 1 Growing.')
    const post = screen.getByTestId('pilot-post')
    expect(post.textContent).toMatch(/Bread from scratch/)
    expect(post.textContent).toMatch(/10 CP · 1 read · 4 CP from reactions/)
    expect(within(post).getByRole('link').getAttribute('href')).toBe('/app/post/11111111-1111-4111-8111-111111111111')
  })

  it('says so plainly when there is nothing yet, and when the server has no answer', async () => {
    const empty = toPilotSplit({ ...SAMPLE, relationships: [], readers_by_level: [], posts: [] })
    show({ features: on(), myPilotSplit: vi.fn(async () => empty) }, <PilotSplitPage fallback={<p>Not found</p>} />)
    expect(await screen.findByTestId('pilot-relationships-empty')).toBeTruthy()
    expect(screen.getByTestId('pilot-posts-empty')).toBeTruthy()
    expect(screen.queryByTestId('pilot-readers')).toBeNull()
    cleanup()
    show({ features: on(), myPilotSplit: vi.fn(async () => null) }, <PilotSplitPage fallback={<p>Not found</p>} />)
    expect(await screen.findByText('Not available yet')).toBeTruthy()
  })

  it('shows an error when the read fails', async () => {
    show({ features: on(), myPilotSplit: vi.fn(async () => Promise.reject(new Error('boom'))) }, <PilotSplitPage fallback={<p>Not found</p>} />)
    expect(await screen.findByRole('alert')).toBeTruthy()
  })

  it('formats tenths of a point', () => {
    expect(cp(2.5)).toBe('2.5 CP')
    expect(cp(2500)).toBe('2,500 CP')
  })
})
