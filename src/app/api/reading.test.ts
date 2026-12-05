import { describe, expect, it } from 'vitest'
import { AppApiError, createSupabaseApi } from '../api'
import { READING_RPCS, createReadingApi, toReadingStart } from './reading'

type Answer = { data?: unknown; error?: { code?: string; message?: string; details?: string } }

function fakeClient(answers: Answer[]) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = []
  const client = {
    async rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args })
      const a = answers.shift()
      if (!a) throw new Error('unexpected extra call')
      return { data: a.data ?? null, error: a.error ?? null }
    },
  }
  return { client, calls }
}

const missing = (fn: string): Answer => ({
  error: { code: 'PGRST202', message: `Could not find the function public.${fn}(p_post, p_request_id) in the schema cache` },
})

describe('reading session calls (20270106000000, ahead of member Production)', () => {
  it('functions ahead of member Production degrade when missing: every call answers null', async () => {
    const { client } = fakeClient(READING_RPCS.map((fn) => missing(fn)))
    const api = createReadingApi(client as never)
    expect(await api.start('p', 'r')).toBeNull()
    expect(await api.report('s', 'r', [[0, 1]])).toBeNull()
    expect(await api.end('s', 'r', [])).toBeNull()
  })

  it('answers null while the reading_sessions switch is off (not_available)', async () => {
    const off = { error: { code: 'P0001', message: 'not_available' } }
    const { client } = fakeClient([off, off, off])
    const api = createReadingApi(client as never)
    expect(await api.start('p', 'r')).toBeNull()
    expect(await api.report('s', 'r', [])).toBeNull()
    expect(await api.end('s', 'r', [])).toBeNull()
  })

  it('sends the argument names the migration defines, and maps the answers', async () => {
    const { client, calls } = fakeClient([
      { data: { session: 's1', post: 'p1', format: 'photo', status: 'recording', qualified: false, visible_ms: 0, required_ms: 2000, replayed: false, eligible: true,
                max_session_ms: 1800000, report_every_ms: 5000, visible_share: 0.6, interaction_window_ms: 30000, tolerance_ms: 2000, max_intervals: 50,
                min_stretch_ms: 1500, viewport_share: 0.6, scroll_settle_share: 0.25 } },
      { data: { session: 's1', status: 'qualified', qualified: true, visible_ms: 2500, required_ms: 2000, replayed: false } },
      { data: { session: 's1', status: 'qualified', qualified: true, visible_ms: 2500, required_ms: 2000, replayed: true } },
    ])
    const api = createReadingApi(client as never)
    expect(await api.start('p1', 'r1')).toEqual({
      eligible: true,
      format: 'photo',
      state: { session: 's1', status: 'recording', qualified: false, visibleMs: 0, requiredMs: 2000, replayed: false },
      rules: { maxSessionMs: 1800000, reportEveryMs: 5000, visibleShare: 0.6, viewportShare: 0.6, interactionWindowMs: 30000, maxIntervals: 50, minStretchMs: 1500, scrollSettleShare: 0.25 },
    })
    expect(await api.report('s1', 'r2', [[0, 2500]])).toMatchObject({ status: 'qualified', qualified: true, visibleMs: 2500 })
    expect(await api.end('s1', 'r2', [])).toMatchObject({ replayed: true })
    expect(calls).toEqual([
      { fn: 'app_reading_session_start', args: { p_post: 'p1', p_request_id: 'r1' } },
      { fn: 'app_reading_session_report', args: { p_session: 's1', p_request_id: 'r2', p_intervals: [[0, 2500]] } },
      { fn: 'app_reading_session_end', args: { p_session: 's1', p_request_id: 'r2', p_intervals: [] } },
    ])
  })

  it('a server before reading-v3 sends no stretch, viewport or scroll rule: the app uses the founder D1 values', () => {
    const r = toReadingStart({ session: 's1', status: 'recording', eligible: true, visible_share: 0.5, max_intervals: 50 })
    expect(r).toMatchObject({ eligible: true, rules: { visibleShare: 0.5, viewportShare: 0.6, minStretchMs: 1500, scrollSettleShare: 0.25 } })
  })

  it('maps a refusal, and throws other errors', async () => {
    expect(toReadingStart({ session: null, eligible: false, reason: 'own_post', qualified: false })).toEqual({ eligible: false, reason: 'own_post', qualified: false })
    expect(toReadingStart({ session: null, eligible: false, reason: 'already_qualified', qualified: true })).toMatchObject({ qualified: true })
    const { client } = fakeClient([{ error: { code: 'P0001', message: 'not_found' } }])
    await expect(createReadingApi(client as never).start('p', 'r')).rejects.toBeInstanceOf(AppApiError)
  })

  it('reading_sessions is read from app_features, off when absent', async () => {
    const on = fakeClient([{ data: { reading_sessions: true } }])
    expect((await createSupabaseApi(on.client as never, 'u').features())?.readingSessions).toBe(true)
    const absent = fakeClient([{ data: { ads: true } }])
    expect((await createSupabaseApi(absent.client as never, 'u').features())?.readingSessions).toBe(false)
  })
})
