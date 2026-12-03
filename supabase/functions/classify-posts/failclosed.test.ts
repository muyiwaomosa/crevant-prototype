// Fail-closed budget and error controls (SP-MVP-EXT-001 stream A, round 3,
// founder direction Dec 3 section 6). The worker against a small in-memory
// model of the database (the gate, claim, release and complete rules of
// 20270105000000, 20270109000000 and 20270114000000) and the Anthropic adapter
// with an injected fake client. No network, no key, no paid call: every
// "provider" here is a function in this file. tests-local 601 proves the same
// rules in the database itself.
import { describe, expect, it } from 'vitest'
import seed from '../../../src/test/classification-taxonomy-seed.json'
import { runWorker, type Deps, type RpcResult } from './handler.ts'
import {
  anthropicProvider, attemptEstimateMicroUsd, LONG_PROMPT_TOKENS, stubProvider, US_INFERENCE_MULTIPLIER, usageOf,
  type ClassifierProvider, type MessagesClient,
} from './providers.ts'
import { parseSnapshot, type TaxonomySnapshot } from './validator.ts'

const tax = parseSnapshot(seed) as TaxonomySnapshot
const PRICES = { price_input_per_mtok_usd: 0.1, price_output_per_mtok_usd: 0.5 }

interface FakeJob { id: number; input: string; attempts: number; status: 'queued' | 'failed' | 'running' | 'done' | 'dead'; lease: string | null; error?: string }
interface Ledger { job: number; cost: number }

/** The database rules, in memory (intel.gate, svc_classify_claim, _release and _complete). */
function fakeDb(opts: {
  provider?: 'stub' | 'anthropic'; daily?: number | null; monthly?: number | null; on?: boolean; real?: boolean; shadow?: boolean
  prices?: { price_input_per_mtok_usd: number; price_output_per_mtok_usd: number }; inputs?: string[]; maxAttempts?: number
  spentToday?: number; spentEarlierThisMonth?: number
} = {}) {
  const o = { provider: 'anthropic' as 'stub' | 'anthropic', daily: 3, monthly: 20, on: true, real: true, shadow: true, prices: PRICES, maxAttempts: 5, ...opts }
  const jobs: FakeJob[] = (o.inputs ?? ['Five ways to budget as a family']).map((input, i) => ({ id: i + 1, input, attempts: 0, status: 'queued', lease: null }))
  const ledger: Ledger[] = []
  const micro = (usd: number | null) => (usd === null ? null : Math.round(usd * 1_000_000))
  const spent = () => (o.spentToday ?? 0) + ledger.reduce((a, l) => a + l.cost, 0)
  const settings = () => ({
    provider: o.provider, model: o.provider === 'stub' ? 'stub-keyword-v1' : 'claude-haiku-5-5', prompt_version: 'p1', taxonomy_version: tax.version,
    accept_threshold: 0.85, review_threshold: 0.7, calibration: { '*:*:explicit': 0.9, '*:*:implied': 0.75, '*:*:weak': 0.5 },
    shadow_mode: o.shadow, ...o.prices, max_attempts: o.maxAttempts, batch_size: 10,
    real_provider_switch: o.real, caps_set: o.daily !== null && o.monthly !== null,
  })
  const gate = (est: number) => {
    const day = spent()
    const month = day + (o.spentEarlierThisMonth ?? 0)
    const d = micro(o.daily), m = micro(o.monthly)
    const external = o.provider !== 'stub'
    const state = !o.on ? 'off'
      : d === null || m === null ? 'caps_not_set'
      : external && !o.real ? 'real_provider_off'
      : external && !o.shadow ? 'shadow_required'
      : external && !(o.prices.price_input_per_mtok_usd > 0 && o.prices.price_output_per_mtok_usd > 0) ? 'prices_not_set'
      : month + Math.max(est, 0) > m || month >= m ? 'monthly_cap_reached'
      : day + Math.max(est, 0) > d || day >= d ? 'daily_cap_reached'
      : 'ok'
    return { go: state === 'ok', state, settings: settings() }
  }
  const calls: string[] = []
  const rpc = async (fn: string, body: Record<string, unknown>): Promise<RpcResult> => {
    calls.push(fn)
    switch (fn) {
      case 'svc_classify_gate': return { ok: true, data: gate(Number(body.p_estimate_micro_usd)) }
      case 'svc_classify_taxonomy': return { ok: true, data: seed }
      case 'svc_classify_claim': {
        const g = gate(0)
        if (!g.go) return { ok: true, data: { state: g.state, settings: g.settings, jobs: [] } }
        const ready = jobs.filter((j) => j.status === 'queued' || j.status === 'failed')
        for (const j of ready) { j.status = 'running'; j.attempts++; j.lease = `00000000-0000-4000-8000-${String(j.id).padStart(12, '0')}` }
        return { ok: true, data: { state: 'ok', settings: g.settings, jobs: ready.map((j) => ({ id: j.id, lease: j.lease, attempts: j.attempts,
          taxonomy_version: tax.version, content_type: 'text', input: j.input, content_hash: 'a'.repeat(64) })) } }
      }
      case 'svc_classify_release': {
        const j = jobs.find((x) => x.id === body.p_job && x.lease === body.p_lease)
        if (j) { j.status = 'queued'; j.attempts--; j.lease = null }
        return { ok: true, data: !!j }
      }
      case 'svc_classify_complete': {
        const r = body.p_result as { outcome: string; error?: string; usage?: { cost_micro_usd: number } }
        // Spend is recorded whatever happens next (svc_classify_complete).
        if (r.usage) ledger.push({ job: Number(body.p_job), cost: r.usage.cost_micro_usd })
        const j = jobs.find((x) => x.id === body.p_job && x.lease === body.p_lease)
        if (!j) return { ok: true, data: 'lease_lost' }
        j.lease = null
        j.error = r.error
        if (r.outcome === 'retry' || r.outcome === 'dead') {
          if (r.outcome === 'dead' || j.attempts >= o.maxAttempts) { j.status = 'dead'; return { ok: true, data: 'dead' } }
          j.status = 'failed'
          return { ok: true, data: 'retry' }
        }
        j.status = 'done'
        return { ok: true, data: 'stored' }
      }
      default: return { ok: true, data: null }
    }
  }
  return { o, jobs, ledger, calls, rpc, spent }
}

/** A fake Messages client: counts calls; answers with the given function. */
function fakeClient(answer: (n: number) => Awaited<ReturnType<MessagesClient['messages']['create']>> | Promise<never>) {
  const counter = { calls: 0 }
  const client: MessagesClient = { messages: { create: async () => { counter.calls++; return answer(counter.calls) } } }
  return { counter, client }
}
const good = (raw = JSON.stringify({ taxonomy_version: tax.version, no_topic_fits: true, topics: [], problems: [], perspectives: [],
  purpose_primary: 'unclear', purpose_secondary: 'none', advice_area: 'none' })) =>
  ({ stop_reason: 'end_turn', content: [{ type: 'text', text: raw }], usage: { input_tokens: 3000, output_tokens: 150 } })

function deps(db: ReturnType<typeof fakeDb>, anthropic: ClassifierProvider): Deps {
  return { serviceRpc: db.rpc, providers: { stub: stubProvider, anthropic }, fallbackTaxonomy: null,
    workerKeyMatches: () => true, now: () => 0, log: () => undefined }
}
const ready = (client: MessagesClient, extra: Partial<Parameters<typeof anthropicProvider>[0]> = {}) =>
  anthropicProvider({ enabled: true, apiKey: 'test-key-not-real-000000', client: async () => client, sleep: async () => undefined, random: () => 0, ...extra })

describe('the worker refuses before any claim or call', () => {
  const cases: Array<[string, Parameters<typeof fakeDb>[0], string]> = [
    ['caps not set (daily)', { daily: null }, 'caps_not_set'],
    ['caps not set (monthly)', { monthly: null }, 'caps_not_set'],
    ['daily cap zero', { daily: 0 }, 'daily_cap_reached'],
    ['monthly cap zero', { daily: 0, monthly: 0 }, 'monthly_cap_reached'],
    ['daily cap already spent', { spentToday: 3_000_000 }, 'daily_cap_reached'],
    ['monthly cap already spent', { spentEarlierThisMonth: 20_000_000 }, 'monthly_cap_reached'],
    ['classification switched off', { on: false }, 'off'],
    ['real provider switch off', { real: false }, 'real_provider_off'],
    ['shadow mode off', { shadow: false }, 'shadow_required'],
    ['prices not set', { prices: { price_input_per_mtok_usd: 0, price_output_per_mtok_usd: 0.5 } }, 'prices_not_set'],
  ]
  for (const [name, opts, state] of cases) {
    it(`${name}: ${state}, nothing claimed, nothing sent, nothing spent`, async () => {
      const db = fakeDb(opts)
      const { counter, client } = fakeClient(() => good())
      const s = await runWorker(deps(db, ready(client)))
      expect(s.state).toBe(state)
      expect(db.calls).not.toContain('svc_classify_claim')
      expect(counter.calls).toBe(0)
      expect(db.ledger).toEqual([])
      expect(db.jobs.every((j) => j.status === 'queued' && j.attempts === 0)).toBe(true)
    })
  }
  it('caps unset refuse even the free stand-in provider', async () => {
    const db = fakeDb({ provider: 'stub', daily: null })
    expect((await runWorker(deps(db, ready(fakeClient(() => good()).client)))).state).toBe('caps_not_set')
    expect(db.calls).not.toContain('svc_classify_claim')
  })
  it('defence in depth: even if the gate said go, the worker itself refuses a paid provider without the switch, shadow mode, caps or prices', async () => {
    for (const [patch, reason] of [[{ real_provider_switch: false }, 'real_provider_switch_off'], [{ shadow_mode: false }, 'shadow_mode_required'],
      [{ caps_set: false }, 'caps_not_set'], [{ price_input_per_mtok_usd: 0 }, 'prices_not_set'], [{ price_output_per_mtok_usd: 0 }, 'prices_not_set']] as const) {
      const db = fakeDb()
      const rpc = db.rpc
      const lying: Deps['serviceRpc'] = async (fn, body) => {
        const r = await rpc(fn, body)
        if (fn === 'svc_classify_gate' && r.ok) {
          const d = r.data as { settings: Record<string, unknown> }
          return { ok: true, data: { go: true, state: 'ok', settings: { ...d.settings, ...patch } } }
        }
        return r
      }
      const { counter, client } = fakeClient(() => good())
      const runDone: unknown[] = []
      const s = await runWorker({ ...deps(db, ready(client)), serviceRpc: async (fn, body) => {
        if (fn === 'svc_classify_run_done') runDone.push(body.p_error)
        return lying(fn, body)
      } })
      expect(s.state).toBe('provider_refused')
      expect(runDone).toEqual([reason])
      expect(db.calls).not.toContain('svc_classify_claim')
      expect(counter.calls).toBe(0)
    }
  })
  it('the function flag or the key missing: provider unavailable, nothing claimed', async () => {
    for (const p of [anthropicProvider({ enabled: false, apiKey: 'test-key-not-real-000000' }), anthropicProvider({ enabled: true, apiKey: '' })]) {
      const db = fakeDb()
      expect((await runWorker(deps(db, p))).state).toBe('provider_unavailable')
      expect(db.calls).not.toContain('svc_classify_claim')
    }
  })
})

describe('the caps bind on recorded spend, call by call', () => {
  const posts = Array.from({ length: 40 }, (_, i) => `Post number ${i} about saving money and budgeting for a family holiday`)
  it('a daily cap stops the batch: spend never passes it, the rest is given back untouched', async () => {
    const per = attemptEstimateMicroUsd({ text: posts[0] }, { inputPerMTokUsd: 0.1, outputPerMTokUsd: 0.5 }) * 2
    // A cap that allows exactly three calls at the worst-case estimate.
    const db = fakeDb({ daily: (3 * per + 1) / 1_000_000, monthly: 20, inputs: posts })
    const { counter, client } = fakeClient(() => good())
    const s = await runWorker(deps(db, ready(client)))
    expect(s.state).toBe('daily_cap_reached')
    expect(db.spent()).toBeLessThanOrEqual(3 * per + 1)
    // Each call really cost less than its estimate, so more than three fit; the cap still binds before the estimate overshoots.
    expect(counter.calls).toBeGreaterThanOrEqual(3)
    expect(db.spent() + per).toBeGreaterThan(3 * per + 1)
    expect(db.jobs.filter((j) => j.status === 'queued' && j.attempts === 0).length).toBe(posts.length - counter.calls)
  })
  it('a monthly cap binds the same way when earlier days used most of it', async () => {
    const per = attemptEstimateMicroUsd({ text: posts[0] }, { inputPerMTokUsd: 0.1, outputPerMTokUsd: 0.5 }) * 2
    const db = fakeDb({ daily: 3, monthly: 20, spentEarlierThisMonth: 20_000_000 - 2 * per, inputs: posts })
    const { counter, client } = fakeClient(() => good())
    const s = await runWorker(deps(db, ready(client)))
    expect(s.state).toBe('monthly_cap_reached')
    expect(counter.calls).toBeGreaterThanOrEqual(2)
    expect(db.spent() + 20_000_000 - 2 * per).toBeLessThanOrEqual(20_000_000)
  })
  it('the estimate the gate checks covers every attempt the call may make, at the published US price', () => {
    const p = ready(fakeClient(() => good()).client, { maxAttempts: 3 })
    const req = { contentType: 'text' as const, text: 'x'.repeat(200), taxonomyVersion: tax.version, input: { segments: [], transcript: null, media: null } }
    const prices = { inputPerMTokUsd: 0.1, outputPerMTokUsd: 0.5 }
    // (4,000 + 100) input and 1,024 output tokens, times 1.1, per attempt.
    expect(attemptEstimateMicroUsd(req, prices)).toBe(Math.ceil((4100 * 0.1 + 1024 * 0.5) * US_INFERENCE_MULTIPLIER))
    expect(p.estimateMicroUsd(req, prices)).toBe(3 * attemptEstimateMicroUsd(req, prices))
  })
  it('recorded cost: US inference 1.1 times, cache writes 1.25 and reads 0.1 times, five times over 100,000 prompt tokens; no usage reported is never free', () => {
    const prices = { inputPerMTokUsd: 0.1, outputPerMTokUsd: 0.5 }
    expect(usageOf({ input_tokens: 1000, output_tokens: 100 }, prices).cost_micro_usd).toBe(165)
    expect(usageOf({ input_tokens: 100, cache_creation_input_tokens: 4000, cache_read_input_tokens: 0, output_tokens: 100 }, prices).cost_micro_usd)
      .toBe(Math.ceil((100 * 0.1 + 4000 * 0.125 + 100 * 0.5) * 1.1))
    expect(usageOf({ input_tokens: 100, cache_read_input_tokens: 4000, output_tokens: 100 }, prices).cost_micro_usd)
      .toBe(Math.ceil((100 * 0.1 + 4000 * 0.01 + 100 * 0.5) * 1.1))
    expect(usageOf({ input_tokens: LONG_PROMPT_TOKENS + 1, output_tokens: 0 }, prices).cost_micro_usd)
      .toBe(Math.ceil((LONG_PROMPT_TOKENS + 1) * 0.1 * 1.1 * 5))
    expect(usageOf(undefined, prices, 777)).toEqual({ input_tokens: 0, output_tokens: 0, cost_micro_usd: 777 })
    expect(usageOf({ input_tokens: 'lots' }, prices, 777).cost_micro_usd).toBe(777)
  })
})

describe('provider errors: bounded retries, then the dead letter, with no spend gaps', () => {
  it('a provider that always fails with a server error: two attempts per run, five runs, then dead; every attempt is in the ledger', async () => {
    const db = fakeDb()
    const { counter, client } = fakeClient(() => Promise.reject(Object.assign(new Error('boom'), { status: 500 })) as never)
    const p = ready(client)
    const per = attemptEstimateMicroUsd({ text: db.jobs[0].input }, { inputPerMTokUsd: 0.1, outputPerMTokUsd: 0.5 })
    const states: string[] = []
    for (let run = 0; run < 7; run++) {
      // The job backoff (1, 5, 25, 120, 720 minutes) is the database's; here every run finds the job ready.
      states.push((await runWorker(deps(db, p))).state)
    }
    expect(db.jobs[0].status).toBe('dead')
    expect(db.jobs[0].attempts).toBe(5)
    expect(counter.calls).toBe(10)
    expect(db.ledger).toHaveLength(5)
    expect(db.spent()).toBe(10 * per)
    expect(db.jobs[0].error).toBe('provider_error')
    // After the dead letter nothing is claimed or sent again.
    expect(states.slice(5)).toEqual(['ok', 'ok'])
  })
  it('rate limits and overload are not billed by the provider and are not charged; they still end in the dead letter', async () => {
    const db = fakeDb({ maxAttempts: 2 })
    const { counter, client } = fakeClient(() => Promise.reject(Object.assign(new Error('busy'), { status: 529 })) as never)
    for (let run = 0; run < 3; run++) await runWorker(deps(db, ready(client)))
    expect(db.jobs[0].status).toBe('dead')
    expect(counter.calls).toBe(4)
    expect(db.spent()).toBe(0)
  })
  it('an adapter that throws is charged its estimate (it cannot say whether the provider billed)', async () => {
    const db = fakeDb()
    const throwing: ClassifierProvider = { ...ready(fakeClient(() => good()).client), classify: async () => { throw new Error('bug') } }
    await runWorker(deps(db, throwing))
    expect(db.ledger).toEqual([{ job: 1, cost: throwing.estimateMicroUsd({ contentType: 'text', text: db.jobs[0].input, taxonomyVersion: tax.version,
      input: { segments: [], transcript: null, media: null } }, { inputPerMTokUsd: 0.1, outputPerMTokUsd: 0.5 }) }])
    expect(db.jobs[0].status).toBe('failed')
  })
  it('a reply with no usage is charged the worst-case estimate of the attempt', async () => {
    const db = fakeDb()
    const { client } = fakeClient(() => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{}' }] }))
    await runWorker(deps(db, ready(client)))
    expect(db.ledger[0].cost).toBe(attemptEstimateMicroUsd({ text: db.jobs[0].input }, { inputPerMTokUsd: 0.1, outputPerMTokUsd: 0.5 }))
  })
})

describe('schema failures', () => {
  it('not JSON, then not JSON again: retried once, then unclassified with the error; both calls are in the ledger, no label is stored', async () => {
    const db = fakeDb()
    const { counter, client } = fakeClient(() => good('this is not json'))
    const completes: Array<Record<string, unknown>> = []
    const d = deps(db, ready(client))
    const spy: Deps = { ...d, serviceRpc: async (fn, body) => {
      if (fn === 'svc_classify_complete') completes.push(body.p_result as Record<string, unknown>)
      return d.serviceRpc(fn, body)
    } }
    await runWorker(spy)
    await runWorker(spy)
    expect(counter.calls).toBe(2)
    expect(completes.map((c) => [c.outcome, c.error])).toEqual([['retry', 'not_json'], ['unclassified', 'not_json']])
    expect(completes.every((c) => !('labels' in c))).toBe(true)
    expect(db.ledger).toHaveLength(2)
    expect(db.jobs[0].status).toBe('done')
  })
  it('a reply naming an id outside the taxonomy is never stored as a label', async () => {
    const db = fakeDb()
    const raw = JSON.stringify({ taxonomy_version: tax.version, no_topic_fits: false, topics: [{ id: 'top.made_up', evidence: 'explicit' }], problems: [],
      perspectives: [], purpose_primary: 'unclear', purpose_secondary: 'none', advice_area: 'none' })
    const completes: Array<Record<string, unknown>> = []
    const d = deps(db, ready(fakeClient(() => good(raw)).client))
    await runWorker({ ...d, serviceRpc: async (fn, body) => {
      if (fn === 'svc_classify_complete') completes.push(body.p_result as Record<string, unknown>)
      return d.serviceRpc(fn, body)
    } })
    expect(JSON.stringify(completes)).not.toContain('top.made_up')
  })
})
