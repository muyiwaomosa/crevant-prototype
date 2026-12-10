// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import { clearLoadCache } from './loadCache'
import { RecognitionNote, memberStatus } from './quickFeedback'
import { ACTION_LABEL, GAM2_ACTIONS, SOURCE_OF, actionLabel } from './pointsLabels'
import { AppApiError, messageFor, type AppApi, type FeedbackEntry, type Features, type MyFeedbackItem } from './api'

/**
 * SP-UX-002 v1.3, stream S6: Quick Feedback, My feedback and the founder's
 * duplicate link and recognition, against the real members area with an
 * in-memory data layer (every method not given answers null, as a database
 * without the function would). Each switch is checked off (exactly as before)
 * and on. The database enforces recognition (810_ux13_feedback_recognition).
 */

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
const EARLIER = '00000000-0000-4000-8000-0000000000e1'

const item = (id: string, status: MyFeedbackItem['status'], type: MyFeedbackItem['type'] = 'feature'): MyFeedbackItem => ({
  id,
  type,
  feature: 'other',
  body: `Idea ${id}`,
  status,
  createdAt: ago(48),
  updatedAt: ago(2),
})

const entry = (status: FeedbackEntry['status']): FeedbackEntry => ({
  id: '00000000-0000-4000-8000-0000000000f1',
  category: 'feature',
  feature: 'other',
  body: 'Let me pin a post to my profile.',
  status,
  cohort: 'creator',
  submitterUsername: 'grace',
  submitterName: 'Grace Mensah',
  createdAt: ago(72),
  updatedAt: ago(3),
  notes: [],
  history: [],
})

type Calls = Record<string, unknown[][]>
function makeApi(switches: Partial<Features>, over: Partial<AppApi> = {}, founder = false) {
  const calls: Calls = {}
  const record =
    (k: string, answer: unknown = undefined) =>
    async (...args: unknown[]) => {
      ;(calls[k] ??= []).push(args)
      return answer as never
    }
  const known: Partial<AppApi> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, ...switches }) as Features,
    topics: async () => [],
    myNotices: async () => [],
    relationships: async () => [],
    unseenCreators: async () => [],
    following: async () => [],
    homeFeed: async () => [],
    homePriority: async () => [],
    sendFeedback: record('sendFeedback'),
    myFeedback: record('myFeedback', []),
    ...over,
  }
  const api = new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi
  return { api, calls, record }
}

const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: SESSION }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient

let here = ''
function Probe() {
  const l = useLocation()
  here = l.pathname
  return null
}

function renderAt(path: string, api: AppApi) {
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
  window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  return render(
    <AuthProvider client={auth}>
      <MemoryRouter initialEntries={[path]}>
        <Probe />
        <Routes>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

afterEach(() => {
  cleanup()
  clearLoadCache()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

const QUICK = { ux13Feedback: true }
const BOTH = { ux13Feedback: true, feedbackRecognition: true }

describe('Quick Feedback (ux13_feedback, baseline m08)', () => {
  it('switch off: the form is exactly the earlier one and My feedback is not there', async () => {
    const { api, calls } = makeApi({})
    renderAt('/app/feedback', api)
    expect(await screen.findByRole('heading', { name: 'Help us improve Splitpost' })).toBeTruthy()
    expect(screen.queryByTestId('quick-feedback')).toBeNull()
    for (const label of ['Report a problem', 'Suggest an improvement', 'Share something I like']) expect(await screen.findByRole('radio', { name: label })).toBeTruthy()
    cleanup()
    clearLoadCache()
    renderAt('/app/feedback/mine', api)
    expect(await screen.findByText("This page isn't available")).toBeTruthy()
    expect(calls.myFeedback).toBeUndefined()
    // Recognition alone does nothing without Quick Feedback.
    cleanup()
    clearLoadCache()
    renderAt('/app/feedback', makeApi({ feedbackRecognition: true }).api)
    expect(await screen.findByRole('heading', { name: 'Help us improve Splitpost' })).toBeTruthy()
  })

  it('switch on: four types, the too-short error, one send, and the confirmation', async () => {
    const { api, calls } = makeApi(QUICK)
    renderAt('/app/feedback', api)
    const form = await screen.findByTestId('quick-feedback')
    expect(within(form).getByRole('heading', { name: 'Help Shape Splitpost' })).toBeTruthy()
    for (const label of ['Feature suggestion', 'Experience idea', 'Bug report', 'General feedback']) expect(screen.getByRole('radio', { name: label })).toBeTruthy()
    expect((screen.getByRole('radio', { name: 'Feature suggestion' }) as HTMLInputElement).checked).toBe(true)
    // No recognition wording while feedback_recognition is off.
    expect(screen.getByTestId('quick-feedback-note').textContent).not.toMatch(/recogni|Connection Points/i)
    fireEvent.click(screen.getByRole('radio', { name: 'Bug report' }))
    const box = screen.getByRole('textbox', { name: 'Your message' }) as HTMLTextAreaElement
    expect(box.placeholder).toBe('What happened, and what did you expect?')
    fireEvent.change(box, { target: { value: 'too short' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Add a few more words so the team can act on it.')
    expect(calls.sendFeedback).toBeUndefined()
    fireEvent.change(box, { target: { value: 'The feed did not refresh after posting.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }))
    expect((await screen.findByRole('status')).textContent).toMatch(/Thanks, Ada\. We've got it\./)
    expect(calls.sendFeedback).toHaveLength(1)
    expect(calls.sendFeedback[0][0]).toEqual({ category: 'bug', feature: 'other', body: 'The feed did not refresh after posting.' })
    expect(screen.getByRole('status').textContent).not.toMatch(/recogni/i)
    expect(screen.getByRole('link', { name: 'Track it in My feedback' }).getAttribute('href')).toBe('/app/feedback/mine')
  })

  it('with feedback_recognition on too, the form says how recognition works', async () => {
    renderAt('/app/feedback', makeApi(BOTH).api)
    const note = await screen.findByTestId('quick-feedback-note')
    expect(note.textContent).toMatch(/50 Connection Points/)
    expect(note.textContent).toMatch(/can't be redeemed/)
    expect(note.textContent).toMatch(/Nothing is given just for sending feedback/)
  })
})

describe('My feedback (ux13_feedback)', () => {
  const items = [item('a', 'new'), item('b', 'accepted', 'experience'), item('c', 'verified'), item('d', 'linked', 'bug'), item('e', 'recognised')]

  it('lists the member’s own submissions with their statuses; five steps while recognition is off', async () => {
    const { api, record } = makeApi(QUICK)
    api.myFeedback = record('myFeedback', items)
    renderAt('/app/feedback/mine', api)
    const rows = await screen.findAllByTestId('my-feedback-item')
    expect(rows).toHaveLength(5)
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Submitted'),
      expect.stringContaining('Accepted'),
      expect.stringContaining('Verified'),
      expect.stringContaining('Someone suggested this first'),
      expect.stringContaining('Recognised'),
    ])
    expect(within(rows[1]).getByText(/^Experience idea/)).toBeTruthy()
    expect(within(rows[0]).getAllByRole('listitem')).toHaveLength(5)
    expect(document.body.textContent).not.toMatch(/Connection Points|Recognition goes to/)
  })

  it('with recognition on: six steps and the recognition wording', async () => {
    const { api, record } = makeApi(BOTH)
    api.myFeedback = record('myFeedback', items)
    renderAt('/app/feedback/mine', api)
    const rows = await screen.findAllByTestId('my-feedback-item')
    expect(within(rows[0]).getAllByRole('listitem')).toHaveLength(6)
    expect(rows[3].textContent).toMatch(/Recognition goes to the first verified submission/)
    expect(rows[4].textContent).toMatch(/Recognised with 50 Connection Points \(recognition only, not redeemable\)/)
  })

  it('degrades when app_my_feedback is not there', async () => {
    const { api } = makeApi(QUICK, { myFeedback: async () => null })
    renderAt('/app/feedback/mine', api)
    expect(await screen.findByText("This page isn't available")).toBeTruthy()
  })

  it('maps every status, including closed', () => {
    expect(memberStatus('closed').label).toBe('Closed')
    expect(memberStatus('building').label).toBe('Being built')
  })
})

describe('The founder’s inbox (ux13_feedback, feedback_recognition)', () => {
  const at = (status: FeedbackEntry['status']) => `/app/feedback/inbox/${entry(status).id}`

  it('switch off: no new statuses and no tools', async () => {
    const { api } = makeApi({}, { feedbackEntry: async () => entry('new') }, true)
    renderAt(at('new'), api)
    const select = (await screen.findByRole('combobox', { name: 'Status' })) as HTMLSelectElement
    expect([...select.options].map((o) => o.value)).not.toContain('accepted')
    expect(screen.queryByTestId('founder-feedback-tools')).toBeNull()
  })

  it('switch on: the new statuses and the duplicate link', async () => {
    const { api, record } = makeApi(QUICK, { feedbackEntry: async () => entry('new') }, true)
    api.founderLinkFeedback = record('founderLinkFeedback')
    renderAt(at('new'), api)
    const select = (await screen.findByRole('combobox', { name: 'Status' })) as HTMLSelectElement
    const values = [...select.options].map((o) => o.value)
    for (const s of ['accepted', 'building', 'verified']) expect(values).toContain(s)
    expect(values).not.toContain('recognised')
    expect(values).not.toContain('linked')
    const tools = screen.getByTestId('founder-feedback-tools')
    // No recognition without feedback_recognition.
    expect(within(tools).queryByRole('button', { name: 'Recognise' })).toBeNull()
    fireEvent.change(within(tools).getByRole('textbox', { name: 'Duplicate of an earlier submission' }), { target: { value: `https://x.test/app/feedback/inbox/${EARLIER}` } })
    fireEvent.click(within(tools).getByRole('button', { name: 'Link as duplicate' }))
    expect(await within(tools).findByText('Linked to the earlier submission.')).toBeTruthy()
  })

  it('recognition: only on a verified submission, with a reason; reversal when recognised', async () => {
    const recognise: unknown[][] = []
    const reverse: unknown[][] = []
    const on = makeApi(BOTH, { feedbackEntry: async () => entry('verified') }, true)
    on.api.founderRecogniseFeedback = async (...a: unknown[]) => {
      recognise.push(a)
      return { award: 1, status: 'recognised' } as never
    }
    renderAt(at('verified'), on.api)
    const tools = await screen.findByTestId('founder-feedback-tools')
    fireEvent.click(within(tools).getByRole('button', { name: 'Recognise' }))
    expect(await within(tools).findByText(messageFor(new AppApiError('reason_required')))).toBeTruthy()
    expect(recognise).toHaveLength(0)
    fireEvent.change(within(tools).getByRole('textbox', { name: 'Recognise this verified submission' }), { target: { value: 'Shipped in the December release' } })
    fireEvent.click(within(tools).getByRole('button', { name: 'Recognise' }))
    await waitFor(() => expect(recognise).toEqual([[entry('verified').id, 'Shipped in the December release']]))
    cleanup()
    clearLoadCache()
    const done = makeApi(BOTH, { feedbackEntry: async () => entry('recognised') }, true)
    done.api.founderReverseFeedbackRecognition = async (...a: unknown[]) => {
      reverse.push(a)
    }
    renderAt(at('recognised'), done.api)
    const t2 = await screen.findByTestId('founder-feedback-tools')
    expect(within(t2).queryByRole('button', { name: 'Link as duplicate' })).toBeNull()
    fireEvent.change(within(t2).getByRole('textbox', { name: 'Reverse the recognition' }), { target: { value: 'Awarded in error' } })
    fireEvent.click(within(t2).getByRole('button', { name: 'Reverse recognition' }))
    await waitFor(() => expect(reverse).toEqual([[entry('recognised').id, 'Awarded in error']]))
    // A new or accepted submission can't be recognised.
    cleanup()
    clearLoadCache()
    renderAt(at('accepted'), makeApi(BOTH, { feedbackEntry: async () => entry('accepted') }, true).api)
    const t3 = await screen.findByTestId('founder-feedback-tools')
    expect(within(t3).queryByRole('button', { name: 'Recognise' })).toBeNull()
    expect(here).toBe(at('accepted'))
  })
})

describe('Recognition in My Split (feedback_recognition)', () => {
  it('the history label is Feedback recognition; the schedule list is unchanged', () => {
    expect(actionLabel('feedback_recognition')).toBe('Feedback recognition')
    expect(ACTION_LABEL.feedback_recognition).toBe('Feedback recognition')
    expect(SOURCE_OF.feedback_recognition).toBe('Feedback recognition')
    expect(GAM2_ACTIONS as readonly string[]).not.toContain('feedback_recognition')
  })

  it('the note under Recognized shows only when recognition points stand', () => {
    const { container, rerender } = render(<RecognitionNote recognition={null} />)
    expect(container.textContent).toBe('')
    rerender(<RecognitionNote recognition={{ points: 0, awards: 0 }} />)
    expect(container.textContent).toBe('')
    rerender(<RecognitionNote recognition={{ points: 50, awards: 1 }} />)
    expect(screen.getByTestId('split-recognition-note').textContent).toBe('Recognized includes 50 for feedback that shipped. Recognition points can\'t be redeemed.')
  })
})
