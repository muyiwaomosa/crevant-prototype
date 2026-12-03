// classify-posts: the worker (SP-MVP-EXT-001 WP3, foundations, switched off).
// Every outside call is injected (Deps), so handler.test.ts runs it with fakes.
//
// One pass (started by the schedule with the worker key, see
// scripts/db/schedule-classification.sql):
//   1. svc_classify_gate: the content_classification switch, the daily and
//      monthly caps and a taxonomy version. Closed: record the pass, stop.
//   2. The provider the founder chose must be available (the stub always is;
//      the Anthropic skeleton only with its secret and enabling flag).
//   3. The taxonomy: svc_classify_taxonomy (stream A's snapshot), else the
//      snapshot injected for local tests. None, or another version than the
//      database's: classify nothing.
//   4. svc_classify_claim: up to a batch, leased, skip locked.
//   5. Per job, before each provider call: the gate again with the call's
//      estimated cost (switch and caps). Closed: give the jobs back, stop.
//      Then one call with the post's words only, the reply validated against
//      the allowed ids and thresholds, and svc_classify_complete.
//   6. svc_classify_run_done records the pass.
//
// B2 (20270109000000): an external provider (Anthropic) is refused before any
// claim unless its switch, the caps, shadow mode, its flag and its key are all
// in place (realProviderRefusal); each job's typed input bundle is built
// (input.ts); posts whose words are not meaningful (eligibility.ts: empty,
// bare links, emoji, hashtags or mentions only, too short) are stored as
// unclassified with their reason and never sent to any provider.
import { parseSnapshot, validateClassification, CONTENT_TYPES, type Calibration, type ContentType, type TaxonomySnapshot } from './validator.ts'
import { realProviderRefusal, type ClassifierProvider, type ClassifyRequest, type Prices, type ProviderResult, type Usage } from './providers.ts'
import { assessEligibility, eligibilityConfig } from './eligibility.ts'
import { buildInput, inputText } from './input.ts'

export type RpcResult = { ok: true; data: unknown } | { ok: false; status: number; code: string }

export interface Deps {
  serviceRpc(fn: string, body: Record<string, unknown>): Promise<RpcResult>
  providers: Partial<Record<'stub' | 'anthropic', ClassifierProvider>>
  /** Unit tests only (the deployed entry point passes null): a snapshot used when the database has no taxonomy function. */
  fallbackTaxonomy: TaxonomySnapshot | null
  /** True only for the exact worker key (constant time); false if none is configured. */
  workerKeyMatches(presented: string): boolean
  now(): number
  log(event: string, detail?: Record<string, string | number | boolean>): void
}

interface Settings {
  provider: string
  model: string
  prompt_version: string
  taxonomy_version: string | null
  accept_threshold: number
  review_threshold: number
  calibration: Calibration
  price_input_per_mtok_usd: number
  price_output_per_mtok_usd: number
  /** B2 (absent before 20270109000000: read as off or not set). */
  shadow_mode?: unknown
  real_provider_switch?: unknown
  caps_set?: unknown
  eligibility?: unknown
}
interface Gate { go: boolean; state: string; settings: Settings }
interface Job { id: number; lease: string; attempts: number; taxonomy_version: string; content_type: ContentType; input: string; content_hash: string; segments?: unknown }

export interface RunSummary { state: string; claimed: number; labelled: number; unclassified: number; retried: number; dead: number }

/** Stop starting provider calls after this long, so the schedule's 20 second call returns in time. */
export const RUN_BUDGET_MS = 12_000

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function readGate(r: RpcResult): Gate | null {
  if (!r.ok || !isObj(r.data) || typeof r.data.state !== 'string' || !isObj(r.data.settings)) return null
  const s = r.data.settings as Record<string, unknown>
  return {
    go: r.data.go === true,
    state: r.data.state,
    settings: {
      provider: String(s.provider ?? ''),
      model: String(s.model ?? ''),
      prompt_version: String(s.prompt_version ?? ''),
      taxonomy_version: typeof s.taxonomy_version === 'string' ? s.taxonomy_version : null,
      accept_threshold: Number(s.accept_threshold),
      review_threshold: Number(s.review_threshold),
      calibration: (isObj(s.calibration) ? s.calibration : {}) as Calibration,
      price_input_per_mtok_usd: Number(s.price_input_per_mtok_usd) || 0,
      price_output_per_mtok_usd: Number(s.price_output_per_mtok_usd) || 0,
      shadow_mode: s.shadow_mode,
      real_provider_switch: s.real_provider_switch,
      caps_set: s.caps_set,
      eligibility: s.eligibility,
    },
  }
}

function readJobs(data: unknown): Job[] {
  if (!isObj(data) || !Array.isArray(data.jobs)) return []
  return data.jobs.filter((j): j is Job => isObj(j) && typeof j.id === 'number' && typeof j.lease === 'string'
    && typeof j.input === 'string' && typeof j.content_hash === 'string' && typeof j.taxonomy_version === 'string'
    && typeof j.attempts === 'number' && CONTENT_TYPES.includes(j.content_type as ContentType))
}

/** What a job's result becomes, before the database checks it again. Pure, exported for tests. */
export function resultFor(job: Job, res: ProviderResult, tax: TaxonomySnapshot, settings: Settings): Record<string, unknown> {
  const base = { content_hash: job.content_hash, taxonomy_version: job.taxonomy_version, provider: settings.provider, model: settings.model }
  const usage: Usage | undefined = 'usage' in res ? res.usage : undefined
  const withUsage = (o: Record<string, unknown>) => (usage ? { ...o, usage } : o)
  // A failed reply is retried once, then the post is simply unclassified (it is fine; the model could not label it).
  const onceThenUnclassified = (error: string) =>
    withUsage(job.attempts < 2 ? { ...base, outcome: 'retry', error } : { ...base, outcome: 'unclassified', error, reasons: [error] })
  switch (res.kind) {
    case 'retryable':
      return withUsage({ ...base, outcome: 'retry', error: /^[a-z0-9_]{1,40}$/.test(res.code) ? res.code : 'provider_error' })
    case 'refusal':
      return withUsage({ ...base, outcome: 'unclassified', error: 'refusal', reasons: ['refusal'] })
    case 'cut_off':
      return onceThenUnclassified('cut_off')
    case 'ok': {
      const v = validateClassification(res.raw, tax, job.content_type, settings.calibration,
        { accept: settings.accept_threshold, review: settings.review_threshold })
      if (!v.ok) return onceThenUnclassified(v.error)
      if (v.value.decision === 'unclassified') return withUsage({ ...base, outcome: 'unclassified', reasons: v.value.reasons })
      return withUsage({
        ...base,
        outcome: 'labelled',
        decision: v.value.decision,
        reasons: v.value.reasons,
        labels: v.value.labels.map((l) => ({ facet: l.facet, id: l.id, evidence: l.evidence, confidence: l.confidence, decision: l.decision, role: l.role })),
      })
    }
  }
}

export async function runWorker(deps: Deps, limit?: number): Promise<RunSummary> {
  const start = deps.now()
  const sum: RunSummary = { state: 'ok', claimed: 0, labelled: 0, unclassified: 0, retried: 0, dead: 0 }
  const finish = async (state: string, error?: string) => {
    sum.state = state
    const r = await deps.serviceRpc('svc_classify_run_done', {
      p_state: state, p_claimed: sum.claimed, p_labelled: sum.labelled, p_unclassified: sum.unclassified,
      p_retried: sum.retried, p_dead: sum.dead, p_error: error ?? null,
    })
    if (!r.ok) deps.log('run_record_failed', { state })
    return sum
  }

  const gate = readGate(await deps.serviceRpc('svc_classify_gate', { p_estimate_micro_usd: 0 }))
  if (!gate) {
    deps.log('gate_failed')
    return finish('gate_failed', 'gate_failed')
  }
  if (!gate.go) return finish(gate.state)
  const provider = deps.providers[gate.settings.provider as 'stub' | 'anthropic']
  if (!provider || !provider.available) return finish('provider_unavailable', 'provider_unavailable')
  // The hard refusal for any external (paid) provider: switch, shadow mode, caps, flag and key.
  const refused = realProviderRefusal(provider, gate.settings)
  if (refused) return finish('provider_refused', refused)
  const settings: Settings = { ...gate.settings, model: provider.modelFor ? provider.modelFor(gate.settings.model) : gate.settings.model }
  const eligibility = eligibilityConfig(gate.settings.eligibility)

  const t = await deps.serviceRpc('svc_classify_taxonomy', {})
  const tax = (t.ok ? parseSnapshot(t.data) : null) ?? deps.fallbackTaxonomy
  if (!tax) return finish('no_taxonomy', 'no_taxonomy')
  if (tax.version !== gate.settings.taxonomy_version) return finish('taxonomy_mismatch', 'taxonomy_mismatch')

  const claim = await deps.serviceRpc('svc_classify_claim', { p_limit: limit ?? null })
  if (!claim.ok) {
    deps.log('claim_failed')
    return finish('claim_failed', 'claim_failed')
  }
  const claimState = isObj(claim.data) && typeof claim.data.state === 'string' ? claim.data.state : 'claim_failed'
  if (claimState !== 'ok') return finish(claimState)
  const jobs = readJobs(claim.data)
  sum.claimed = jobs.length
  const prices: Prices = { inputPerMTokUsd: gate.settings.price_input_per_mtok_usd, outputPerMTokUsd: gate.settings.price_output_per_mtok_usd }

  let stopped: string | null = null
  for (const job of jobs) {
    if (stopped === null && deps.now() - start > RUN_BUDGET_MS) stopped = 'time_budget'
    if (stopped !== null) {
      await deps.serviceRpc('svc_classify_release', { p_job: job.id, p_lease: job.lease })
      continue
    }
    // Only the post's words and its content type: nothing else exists on the request.
    const input = buildInput(job)
    const req: ClassifyRequest = { contentType: job.content_type, text: inputText(input), taxonomyVersion: job.taxonomy_version, input }
    let result: Record<string, unknown>
    const elig = assessEligibility(input.segments.map((s) => s.text), eligibility)
    if (!elig.eligible) {
      // Nothing meaningful to classify (no words, a bare link, emoji, hashtags or mentions only,
      // too short): unclassified with the reason, no call, no cost.
      result = { content_hash: job.content_hash, taxonomy_version: job.taxonomy_version, provider: settings.provider, model: settings.model,
                 outcome: 'unclassified', reasons: [elig.reason] }
    } else {
      // The kill switch and the caps, checked again before every call.
      const estimate = provider.estimateMicroUsd(req, prices)
      const g = readGate(await deps.serviceRpc('svc_classify_gate', { p_estimate_micro_usd: estimate }))
      if (!g || !g.go) {
        stopped = g ? g.state : 'gate_failed'
        await deps.serviceRpc('svc_classify_release', { p_job: job.id, p_lease: job.lease })
        continue
      }
      let res: ProviderResult
      try {
        res = await provider.classify(req, tax, settings.model, prices)
      } catch {
        // An adapter that threw cannot say whether the provider billed the call: an external
        // provider is charged the estimate, so the caps never miss it (A, fail closed).
        res = (provider.external ?? provider.name !== 'stub')
          ? { kind: 'retryable', code: 'provider_error', usage: { input_tokens: 0, output_tokens: 0, cost_micro_usd: Math.max(estimate, 0) } }
          : { kind: 'retryable', code: 'provider_error' }
      }
      result = resultFor(job, res, tax, settings)
    }
    const done = await deps.serviceRpc('svc_classify_complete', { p_job: job.id, p_lease: job.lease, p_result: result })
    const outcome = done.ok ? String(done.data) : 'complete_failed'
    if (outcome === 'stored') {
      if (result.outcome === 'labelled') sum.labelled++
      else sum.unclassified++
    } else if (outcome === 'retry') sum.retried++
    else if (outcome === 'dead') sum.dead++
    else deps.log('complete_not_stored', { job: job.id, outcome })
  }
  return finish(stopped ?? 'ok')
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** POST /classify-posts/run with the worker key. Nothing else is served. */
export async function handle(req: Request, action: string, deps: Deps): Promise<Response> {
  if (req.method !== 'POST' || action !== 'run') return json(404, { error: 'not_found' })
  if (!deps.workerKeyMatches(req.headers.get('x-classify-worker-key') ?? '')) return json(401, { error: 'not_signed_in' })
  const s = await runWorker(deps)
  // 200 for any orderly pass (including "switched off"); the schedule records it.
  return json(s.state === 'gate_failed' || s.state === 'claim_failed' ? 503 : 200, s)
}
