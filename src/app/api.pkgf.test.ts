// SP-PRODUCT-003 v3.1 Package F (20270127400000): the member's pilot view of My Split as the app calls it, and how it
// degrades on a database without it (member Production until a release is approved).
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi, toPilotSplit } from './api'
import { PILOT_POST as POST, PILOT_SAMPLE as SAMPLE } from '../test/pilotSplitSample'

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
const missing = (fn: string) => ({ code: 'PGRST202', message: `Could not find the function public.${fn} without parameters in the schema cache`, details: '', hint: null })

describe('Package F: the pilot view', () => {
  it('reads points, progress, the checklist in a fixed order, levels, relationships, posts and milestones', () => {
    const p = toPilotSplit(SAMPLE)!
    expect(p.points).toEqual({ lifetime: 1216, available: 916, pending: 6, simulatedRedeemed: 300 })
    expect(p.progress).toEqual({ target: 2500, available: 916, remaining: 1584 })
    expect(p.qualification.checks.map((c) => c.key)).toEqual(['points', 'account_age', 'active_days', 'verified', 'policies', 'good_standing'])
    expect(p.qualification.checks.filter((c) => c.met).map((c) => c.key)).toEqual(['account_age', 'verified', 'policies', 'good_standing'])
    expect(p.qualification).toMatchObject({ eligible: false, qualified: false, activeDays: 3, requiredActiveDays: 8, windowDays: 30, accountAgeDays: 30, minPoints: 2500 })
    expect(p.levels.map((l) => l.name)).toEqual(['New', 'Growing', 'Regular', 'Loyal', 'Champion'])
    // A relationship without a visible creator is left out.
    expect(p.relationships).toEqual([
      { creator: { id: 'a1', username: 'ana', displayName: 'Ana Ruiz' }, level: 2, levelName: 'Growing', pointsPerRead: 6, weeks: 3, nextLevelName: 'Regular', nextPointsPerRead: 8, weeksToNext: 1 },
      { creator: { id: 'c1', username: 'cam', displayName: 'Cam Lee' }, level: 5, levelName: 'Champion', pointsPerRead: 15, weeks: 14, nextLevelName: null, nextPointsPerRead: null, weeksToNext: null },
    ])
    expect(p.readersByLevel).toEqual([{ level: 2, name: 'Growing', readers: 1 }])
    expect(p.posts).toEqual([{ postId: POST, excerpt: 'Bread from scratch', createdAt: '2026-12-01T10:00:00Z', points: 10, reads: 1, reactionPoints: 4 }])
    expect(p.milestones).toEqual([
      { points: 100, name: 'Getting Started', reached: true },
      { points: 1000, name: 'Active Contributor', reached: true },
      { points: 2500, name: 'Unlock Your Split', reached: false },
    ])
  })

  it('carries no money value, even when the server were to send one', () => {
    const p = toPilotSplit({ ...SAMPLE, cents_per_1000: 300, simulated_cents: 900 })
    expect(JSON.stringify(p)).not.toMatch(/cent|dollar|money|\$/i)
  })

  it('answers null for anything without the expected shape', () => {
    expect(toPilotSplit(null)).toBeNull()
    expect(toPilotSplit([])).toBeNull()
    expect(toPilotSplit({ points: {} })).toBeNull()
  })

  it('calls app_my_pilot_split, and answers null on a database without Package F', async () => {
    const a = fakeClient([{ data: SAMPLE }])
    expect((await a.api.myPilotSplit!())!.points.lifetime).toBe(1216)
    expect(a.calls).toEqual([{ fn: 'app_my_pilot_split', args: undefined }])
    const b = fakeClient([{ error: missing('app_my_pilot_split') }])
    expect(await b.api.myPilotSplit!()).toBeNull()
  })

  it('passes other errors on (not_available while the switch is off)', async () => {
    const a = fakeClient([{ error: { code: 'P0001', message: 'not_available', details: '', hint: null } }])
    await expect(a.api.myPilotSplit!()).rejects.toBeTruthy()
  })

  it('app_features: pilot_split is off unless named and on', async () => {
    const read = async (data: unknown) => fakeClient([{ data }]).api.features!()
    expect(await read({})).toMatchObject({ pilotSplit: false, pilotSplitAvailable: false })
    expect(await read({ pilot_split: false })).toMatchObject({ pilotSplit: false, pilotSplitAvailable: true })
    expect(await read({ pilot_split: true })).toMatchObject({ pilotSplit: true, pilotSplitAvailable: true })
  })
})
