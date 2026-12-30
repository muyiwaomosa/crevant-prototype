// Phone notifications (20270131990000) as the app reads and calls them, and on a database without them.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi } from './api'

function fake(answer: { data?: unknown; error?: unknown }) {
  const calls: Array<{ fn: string; args?: Record<string, unknown> }> = []
  const client = { rpc: async (fn: string, args?: Record<string, unknown>) => (calls.push({ fn, args }), { data: answer.data ?? null, error: answer.error ?? null }) }
  return { api: createSupabaseApi(client as unknown as SupabaseClient, 'u1'), calls }
}
const missing = (fn: string) => ({ error: { code: 'PGRST202', message: `Could not find the function public.${fn}(p) in the schema cache`, details: '', hint: null } })
const DEVICE = { endpoint: 'https://web.push.apple.com/x', p256dh: 'B', auth: 'a' }

describe('phone notifications', () => {
  it('reads the choices, and null when they are not available', async () => {
    const { api, calls } = fake({ data: { available: true, public_key: 'BK', this_device: true, reactions: true, comments: false, mentions: true, likes: true, follows: false, posts: false, quiet_hours: true, show_words: false } })
    expect(await api.pushState!('https://x')).toEqual({ publicKey: 'BK', thisDevice: true, choices: { reactions: true, comments: false, mentions: true, likes: true, follows: false, posts: false, quietHours: true, showWords: false } })
    expect(calls).toEqual([{ fn: 'app_push_state', args: { p_endpoint: 'https://x' } }])
    expect(await fake({ data: { available: false } }).api.pushState!(null)).toBeNull()
  })
  it('saves only what changed; the rest keeps its value', async () => {
    const { api, calls } = fake({})
    await api.savePush!({ quietHours: false })
    expect(calls[0].args).toEqual({ p_reactions: null, p_comments: null, p_mentions: null, p_likes: null, p_follows: null, p_posts: null, p_quiet_hours: false, p_show_words: null })
    await api.addPushDevice!(DEVICE, 'America/Edmonton')
    expect(calls[1]).toEqual({ fn: 'app_push_device_add', args: { p_endpoint: DEVICE.endpoint, p_p256dh: 'B', p_auth: 'a', p_time_zone: 'America/Edmonton' } })
    await api.removePushDevice!(DEVICE.endpoint)
    expect(calls[2]).toEqual({ fn: 'app_push_device_remove', args: { p_endpoint: DEVICE.endpoint } })
  })
  it('on a database without them (member Production before the release): none, and nothing pretends to be saved', async () => {
    expect(await fake(missing('app_push_state')).api.pushState!(null)).toBeNull()
    await expect(fake(missing('app_push_save')).api.savePush!({ likes: false })).rejects.toMatchObject({ code: 'not_available' })
    await expect(fake(missing('app_push_device_add')).api.addPushDevice!(DEVICE, null)).rejects.toMatchObject({ code: 'not_available' })
    await expect(fake(missing('app_push_device_remove')).api.removePushDevice!('x')).rejects.toMatchObject({ code: 'not_available' })
  })
})
