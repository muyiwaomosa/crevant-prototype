// Splitpost v8.3 (20270131970000): reactions are videos. The server refuses a new written, photo or shared-comment
// reaction with reaction_video_required; every way the app publishes a take shows the same friendly message.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, createSupabaseApi, messageFor, toAppError } from './api'

const refusal = { code: 'P0001', message: 'reaction_video_required', details: '', hint: null }
function refusingClient() {
  const client = { async rpc() { return { data: null, error: refusal } } }
  return createSupabaseApi(client as unknown as SupabaseClient, 'u1')
}
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const MESSAGE = 'Reactions are videos now. Add a comment instead.'

describe('v8.3: reactions are videos', () => {
  it('maps the refusal to its message', () => {
    const e = toAppError(refusal)
    expect(e).toBeInstanceOf(AppApiError)
    expect(e.code).toBe('reaction_video_required')
    expect(messageFor(e)).toBe(MESSAGE)
  })

  it('shows it for a written take, a sequence without a clip and a shared comment', async () => {
    const api = refusingClient()
    const calls = [
      () => api.createReaction!(id(1), 'Words only', id(2), null),
      () => api.createSequencedReaction!(id(1), 'Lines', id(3), [{ placement: 'after', text: 'Only text' }]),
      () => api.createCommentReaction!(id(4), 'Quote', id(5), null),
    ]
    for (const call of calls) {
      const err = await call().catch((e: unknown) => e)
      expect(err).toBeInstanceOf(AppApiError)
      expect(messageFor(err)).toBe(MESSAGE)
    }
  })
})
