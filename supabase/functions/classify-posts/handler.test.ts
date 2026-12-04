// Unit tests for the classify-posts worker pass: the gate before the claim and
// before every call, the provider request carrying only the post's words,
// retries, refusal, the dead letter, releasing jobs when the gate closes, the
// worker key, and that the Anthropic skeleton is never called without its
// key and flag. All database calls are fakes.
import { describe, expect, it } from 'vitest'
import seed from '../../../src/test/classification-taxonomy-seed.json'
import { handle, resultFor, runWorker, type Deps, type RpcResult } from './handler.ts'
import { anthropicProvider, stubProvider, type ClassifierProvider, type ClassifyRequest, type ProviderResult } from './providers.ts'
import { parseSnapshot, type TaxonomySnapshot } from './validator.ts'
import { buildInput } from './input.ts'

const tax = parseSnapshot(seed) as TaxonomySnapshot
const rq = (text: string): ClassifyRequest => ({ contentType: 'text', text, taxonomyVersion: tax.version, input: buildInput({ input: text, content_type: 'text' }) })
const settings = {
  provider: 'stub', model: 'stub-keyword-v1', prompt_version: 'p0', taxonomy_version: tax.version,
  accept_threshold: 0.85, review_threshold: 0.7, calibration: { '*:*:explicit': 0.9, '*:*:implied': 0.75, '*:*:weak': 0.5 },
  shadow_mode: true, price_input_per_mtok_usd: 0.1, price_output_per_mtok_usd: 0.5, max_attempts: 5, batch_size: 10,
}
const job = (id: number, input: string, attempts = 1, content_type: 'text' | 'photo_caption' | 'video_caption' = 'text') =>
  ({ id, lease: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`, attempts, taxonomy_version: tax.version, content_type, input, content_hash: 'a'.repeat(64) })

function fake(opts: { gate?: (n: number, est: number) => Record<string, unknown>; jobs?: unknown[]; taxonomy?: unknown; provider?: ClassifierProvider; fallback?: TaxonomySnapshot | null; complete?: string } = {}) {
  const calls: Array<{ fn: string; body: Record<string, unknown> }> = []
  let gates = 0
  const deps: Deps = {
    serviceRpc: async (fn, body): Promise<RpcResult> => {
      calls.push({ fn, body })
      if (fn === 'svc_classify_gate') {
        gates++
        return { ok: true, data: opts.gate ? opts.gate(gates, Number(body.p_estimate_micro_usd)) : { go: true, state: 'ok', settings } }
      }
      if (fn === 'svc_classify_taxonomy') return { ok: true, data: opts.taxonomy === undefined ? null : opts.taxonomy }
      if (fn === 'svc_classify_claim') return { ok: true, data: { state: 'ok', settings, jobs: opts.jobs ?? [] } }
      if (fn === 'svc_classify_complete') return { ok: true, data: opts.complete ?? ((body.p_result as { outcome: string }).outcome === 'retry' ? 'retry' : 'stored') }
      return { ok: true, data: null }
    },
    providers: { stub: opts.provider ?? stubProvider },
    fallbackTaxonomy: opts.fallback === undefined ? tax : opts.fallback,
    workerKeyMatches: (k) => k === 'k'.repeat(32),
    now: () => 0,
    log: () => undefined,
  }
  return { deps, calls, of: (fn: string) => calls.filter((c) => c.fn === fn) }
}

function recording(result: ProviderResult = { kind: 'ok', raw: '', usage: { input_tokens: 1, output_tokens: 1, cost_micro_usd: 3 } }) {
  const seen: ClassifyRequest[] = []
  const p: ClassifierProvider = {
    name: 'stub', available: true, estimateMicroUsd: () => 42,
    classify: async (req, t) => {
      seen.push(req)
      return result.kind === 'ok' && result.raw === '' ? { ...result, raw: (await stubProvider.classify(req, t, 'm', { inputPerMTokUsd: 0, outputPerMTokUsd: 0 }) as { raw: string }).raw } : result
    },
  }
  return { p, seen }
}

describe('the kill switch and the caps', () => {
  it('switched off: nothing is claimed and no provider is called', async () => {
    const { p, seen } = recording()
    const f = fake({ gate: () => ({ go: false, state: 'off', settings }), jobs: [job(1, 'hello')], provider: p })
    const s = await runWorker(f.deps)
    expect(s.state).toBe('off')
    expect(f.of('svc_classify_claim')).toHaveLength(0)
    expect(seen).toHaveLength(0)
    expect(f.of('svc_classify_run_done')[0].body.p_state).toBe('off')
  })
  it('checks the gate before every call with its estimate, and gives the rest back when it closes', async () => {
    const { p, seen } = recording()
    const f = fake({ gate: (n) => (n <= 2 ? { go: true, state: 'ok', settings } : { go: false, state: 'daily_cap_reached', settings }),
      jobs: [job(1, 'Marriage tips'), job(2, 'Sports night'), job(3, 'Travel diary')], provider: p })
    const s = await runWorker(f.deps)
    expect(seen).toHaveLength(1)
    expect(f.of('svc_classify_gate').map((c) => c.body.p_estimate_micro_usd)).toEqual([0, 42, 42])
    expect(f.of('svc_classify_release').map((c) => c.body.p_job)).toEqual([2, 3])
    expect(s.state).toBe('daily_cap_reached')
  })
  it('a provider that is not available claims nothing (the Anthropic skeleton without its key and flag)', async () => {
    const off = anthropicProvider({ enabled: false, apiKey: '' })
    expect(off.available).toBe(false)
    expect(anthropicProvider({ enabled: true, apiKey: '' }).available).toBe(false)
    expect(anthropicProvider({ enabled: false, apiKey: 'x'.repeat(40) }).available).toBe(false)
    const f = fake({ gate: () => ({ go: true, state: 'ok', settings: { ...settings, provider: 'anthropic' } }), jobs: [job(1, 'x')] })
    f.deps.providers.anthropic = off
    expect((await runWorker(f.deps)).state).toBe('provider_unavailable')
    expect(f.of('svc_classify_claim')).toHaveLength(0)
  })
  it('the Anthropic skeleton refuses to call even if asked directly, and never builds a client', async () => {
    let built = 0
    const p = anthropicProvider({ enabled: false, apiKey: '', client: async () => { built++; throw new Error('never') } })
    expect(await p.classify(rq('x'), tax, 'claude-haiku-5-5', { inputPerMTokUsd: 0, outputPerMTokUsd: 0 }))
      .toEqual({ kind: 'retryable', code: 'provider_unavailable' })
    expect(built).toBe(0)
  })
  it('the Anthropic skeleton (with an injected fake client) sends only the post as data, with the schema, and maps stop reasons', async () => {
    const bodies: Array<Record<string, unknown>> = []
    let stop = 'end_turn'
    const p = anthropicProvider({ enabled: true, apiKey: 'test-key-not-real-000000', client: async () => ({ messages: { create: async (b) => {
      bodies.push(b)
      return { stop_reason: stop, content: [{ type: 'text', text: '{}' }], usage: { input_tokens: 1000, output_tokens: 100 } }
    } } }) })
    const prices = { inputPerMTokUsd: 0.1, outputPerMTokUsd: 0.5 }
    const r = await p.classify(rq('hello'), tax, 'claude-haiku-5-5', prices)
    expect(r).toEqual({ kind: 'ok', raw: '{}', usage: { input_tokens: 1000, output_tokens: 100, cost_micro_usd: 165 } })
    expect(Object.keys(bodies[0]).sort()).toEqual(['cache_control', 'inference_geo', 'max_tokens', 'messages', 'model', 'output_config', 'system'])
    expect(JSON.stringify(bodies[0].messages)).toContain('<post>\\nhello\\n</post>')
    stop = 'refusal'
    expect((await p.classify(rq('x'), tax, 'm', prices)).kind).toBe('refusal')
    stop = 'max_tokens'
    expect((await p.classify(rq('x'), tax, 'm', prices)).kind).toBe('cut_off')
  })
})

describe('the request carries only the post\'s words', () => {
  it('exactly content type, text and taxonomy version reach the provider', async () => {
    const { p, seen } = recording()
    const f = fake({ jobs: [{ ...job(1, 'Five ways to budget'), author_id: 'u', focus_areas: ['x'] }], provider: p })
    await runWorker(f.deps)
    expect(seen).toHaveLength(1)
    expect(Object.keys(seen[0]).sort()).toEqual(['contentType', 'input', 'taxonomyVersion', 'text'])
    expect(seen[0].text).toBe('Five ways to budget')
    // The bundle: the words as typed segments; the transcript and media slots exist, unused and off.
    expect(seen[0].input).toEqual({ segments: [{ kind: 'body', text: 'Five ways to budget' }], transcript: null, media: null })
  })
  it('segments from the claim become the bundle only when they join to the hashed input', async () => {
    const { p, seen } = recording()
    const both = 'Morning run by the lake\nSunrise over the water'
    const f = fake({ jobs: [
      { ...job(1, both, 1, 'photo_caption'), segments: [{ kind: 'body', text: 'Morning run by the lake' }, { kind: 'photo_description', text: 'Sunrise over the water' }] },
      { ...job(2, 'Lake swim after work today', 1, 'photo_caption'), segments: [{ kind: 'body', text: 'something else entirely' }], transcript: 'spoken words', media: [{ kind: 'image', ref: 'x' }] },
    ], provider: p })
    await runWorker(f.deps)
    expect(seen.map((r) => r.input.segments.map((s) => s.kind))).toEqual([['body', 'photo_description'], ['body']])
    expect(seen.map((r) => r.text)).toEqual([both, 'Lake swim after work today'])
    expect(seen.every((r) => r.input.transcript === null && r.input.media === null)).toBe(true)
  })
  it('a photo or video without words is unclassified without a call', async () => {
    const { p, seen } = recording()
    const f = fake({ jobs: [job(1, '   ', 1, 'photo_caption')], provider: p })
    const s = await runWorker(f.deps)
    expect(seen).toHaveLength(0)
    expect((f.of('svc_classify_complete')[0].body.p_result as Record<string, unknown>)).toMatchObject({ outcome: 'unclassified', reasons: ['no_text'] })
    expect(s.unclassified).toBe(1)
  })
  it('posts without meaningful words are unclassified with their reason, never sent, and cost nothing', async () => {
    const { p, seen } = recording()
    const f = fake({ jobs: [
      job(1, 'https://example.com/article'), job(2, '🎉🎉🙌'), job(3, '#blessed #mondaymotivation'), job(4, 'Wow'),
      job(5, 'Finally ran my first marathon today'), job(6, 'New job!'),
    ], provider: p })
    const s = await runWorker(f.deps)
    expect(seen.map((r) => r.text)).toEqual(['Finally ran my first marathon today', 'New job!'])
    const results = f.of('svc_classify_complete').map((c) => c.body.p_result as Record<string, unknown>)
    expect(results.slice(0, 4).map((r) => [r.outcome, r.reasons, 'usage' in r])).toEqual([
      ['unclassified', ['link_only'], false], ['unclassified', ['emoji_only'], false], ['unclassified', ['hashtags_only'], false], ['unclassified', ['too_short'], false],
    ])
    // No gate call with a cost estimate for an ineligible post: only the two eligible posts were priced.
    expect(f.of('svc_classify_gate').map((c) => c.body.p_estimate_micro_usd)).toEqual([0, 42, 42])
    expect(s.unclassified).toBeGreaterThanOrEqual(4)
  })
  it('the eligibility rule comes from the gate settings when the database provides one', async () => {
    const { p, seen } = recording()
    const strict = { ...settings, eligibility: { version: 'elig-test', min_content_words: 4, min_content_letters: 10 } }
    const f = fake({ gate: () => ({ go: true, state: 'ok', settings: strict }), jobs: [job(1, 'New job!'), job(2, 'Started a new job in design today')], provider: p })
    await runWorker(f.deps)
    expect(seen.map((r) => r.text)).toEqual(['Started a new job in design today'])
  })
})

describe('the hard refusal for an external provider', () => {
  const ready = { ...settings, provider: 'anthropic', real_provider_switch: true, shadow_mode: true, caps_set: true }
  const fakeAnthropic = (calls: string[]) => anthropicProvider({ enabled: true, apiKey: 'test-key-not-real-000000', client: async () => ({ messages: { create: async (b) => {
    calls.push(String(b.model))
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }], usage: { input_tokens: 10, output_tokens: 5 } }
  } } }) })
  for (const [what, s, code] of [
    ['the switch is off', { ...ready, real_provider_switch: false }, 'real_provider_switch_off'],
    ['the switch is unknown (before the migration)', { ...ready, real_provider_switch: undefined }, 'real_provider_switch_off'],
    ['shadow mode is off', { ...ready, shadow_mode: false }, 'shadow_mode_required'],
    ['the caps are not set', { ...ready, caps_set: false }, 'caps_not_set'],
  ] as const) {
    it(`refuses before any claim when ${what}`, async () => {
      const calls: string[] = []
      const f = fake({ gate: () => ({ go: true, state: 'ok', settings: s }), jobs: [job(1, 'Budget tips for families')] })
      f.deps.providers.anthropic = fakeAnthropic(calls)
      const sum = await runWorker(f.deps)
      expect(sum.state).toBe('provider_refused')
      expect(f.of('svc_classify_run_done')[0].body.p_error).toBe(code)
      expect(f.of('svc_classify_claim')).toHaveLength(0)
      expect(calls).toHaveLength(0)
    })
  }
  it('refuses without the flag or the key even when every database condition holds', async () => {
    const f = fake({ gate: () => ({ go: true, state: 'ok', settings: ready }), jobs: [job(1, 'Budget tips for families')] })
    f.deps.providers.anthropic = anthropicProvider({ enabled: true, apiKey: 'short' })
    expect((await runWorker(f.deps)).state).toBe('provider_unavailable')
    expect(f.of('svc_classify_claim')).toHaveLength(0)
  })
  it('with every condition met, calls the configured model (default Claude Haiku 5.5) and records it', async () => {
    const calls: string[] = []
    const f = fake({ gate: () => ({ go: true, state: 'ok', settings: ready }), jobs: [job(1, 'Budget tips for families', 1)] })
    f.deps.providers.anthropic = fakeAnthropic(calls)
    await runWorker(f.deps)
    expect(calls).toEqual(['claude-haiku-5-5'])
    expect(f.of('svc_classify_complete')[0].body.p_result).toMatchObject({ provider: 'anthropic', model: 'claude-haiku-5-5', outcome: 'retry', error: 'not_json' })
  })
  it('the stub needs none of these conditions (no network, no cost)', async () => {
    const { p, seen } = recording()
    const f = fake({ gate: () => ({ go: true, state: 'ok', settings: { ...settings, real_provider_switch: false, shadow_mode: false, caps_set: false } }), jobs: [job(1, 'Budget tips for families')], provider: p })
    await runWorker(f.deps)
    expect(seen).toHaveLength(1)
  })
})

describe('the taxonomy', () => {
  it('prefers the database snapshot; with none and no test fallback, classifies nothing', async () => {
    const f = fake({ fallback: null, jobs: [job(1, 'x')] })
    expect((await runWorker(f.deps)).state).toBe('no_taxonomy')
    expect(f.of('svc_classify_claim')).toHaveLength(0)
  })
  it('refuses a snapshot of another version than the database classifies at', async () => {
    const f = fake({ taxonomy: { ...seed, version: 'tx-0.2' }, jobs: [job(1, 'x')] })
    expect((await runWorker(f.deps)).state).toBe('taxonomy_mismatch')
  })
})

describe('results, retries and the dead letter', () => {
  const j = job(7, 'Marriage anniversary', 1)
  const s = settings as Parameters<typeof resultFor>[3]
  it('labels from a valid reply, with usage for the spend ledger', () => {
    const raw = JSON.stringify({ taxonomy_version: tax.version, no_topic_fits: false, topics: [{ id: 'top.marriage', evidence: 'explicit' }], problems: [], outcomes: [], perspectives: [], purpose_primary: 'unclear', purpose_secondary: 'none', advice_area: 'none' })
    const r = resultFor(j, { kind: 'ok', raw, usage: { input_tokens: 10, output_tokens: 5, cost_micro_usd: 4 } }, tax, s)
    expect(r).toMatchObject({ outcome: 'labelled', decision: 'accepted', usage: { cost_micro_usd: 4 }, labels: [{ facet: 'topic', id: 'top.marriage', decision: 'accepted' }] })
  })
  it('invalid output: retried once, then unclassified (not dead)', () => {
    expect(resultFor(job(1, 'x', 1), { kind: 'ok', raw: 'nope', usage: { input_tokens: 1, output_tokens: 1, cost_micro_usd: 1 } }, tax, s)).toMatchObject({ outcome: 'retry', error: 'not_json' })
    expect(resultFor(job(1, 'x', 2), { kind: 'ok', raw: 'nope', usage: { input_tokens: 1, output_tokens: 1, cost_micro_usd: 1 } }, tax, s)).toMatchObject({ outcome: 'unclassified', error: 'not_json' })
  })
  it('rate limits and outages retry with the backoff (the database counts attempts and declares dead)', () => {
    expect(resultFor(j, { kind: 'retryable', code: 'rate_limited' }, tax, s)).toMatchObject({ outcome: 'retry', error: 'rate_limited' })
    expect(resultFor(j, { kind: 'retryable', code: 'Bad Code!' }, tax, s)).toMatchObject({ outcome: 'retry', error: 'provider_error' })
  })
  it('a refusal is unclassified', () => {
    expect(resultFor(j, { kind: 'refusal', usage: { input_tokens: 1, output_tokens: 0, cost_micro_usd: 1 } }, tax, s)).toMatchObject({ outcome: 'unclassified', error: 'refusal' })
  })
  it('a provider that throws is retried, and the pass counts what the database said', async () => {
    const thrower: ClassifierProvider = { name: 'stub', available: true, estimateMicroUsd: () => 0, classify: async () => { throw new Error('boom') } }
    const f = fake({ jobs: [job(1, 'Budget tips for families')], provider: thrower, complete: 'dead' })
    const sum = await runWorker(f.deps)
    expect((f.of('svc_classify_complete')[0].body.p_result as Record<string, unknown>).outcome).toBe('retry')
    expect(sum.dead).toBe(1)
  })
})

describe('the route', () => {
  it('needs the worker key, and serves only POST /run', async () => {
    const f = fake()
    expect((await handle(new Request('http://x/classify-posts/run', { method: 'POST' }), 'run', f.deps)).status).toBe(401)
    expect((await handle(new Request('http://x/classify-posts/run', { method: 'POST', headers: { 'x-classify-worker-key': 'k'.repeat(31) } }), 'run', f.deps)).status).toBe(401)
    expect((await handle(new Request('http://x/classify-posts/other', { method: 'POST' }), 'other', f.deps)).status).toBe(404)
    expect((await handle(new Request('http://x/classify-posts/run'), 'run', f.deps)).status).toBe(404)
    const ok = await handle(new Request('http://x/classify-posts/run', { method: 'POST', headers: { 'x-classify-worker-key': 'k'.repeat(32) } }), 'run', f.deps)
    expect(ok.status).toBe(200)
    expect(f.of('svc_classify_run_done')).toHaveLength(1)
  })
})
