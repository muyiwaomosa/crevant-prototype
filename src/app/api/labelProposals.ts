// SP-MVP-EXT-001 B2: creator correction proposals (migration 20270109000000,
// switches content_classification and label_proposals, both created off). The
// author proposes a label from the active controlled taxonomy for their own
// post, as a statement about the content; nothing changes until the founder
// accepts it, and a proposal never affects Discover, points, rewards or
// advertising. Ahead of member Production: every call answers null when the
// function is missing (PGRST202) or the server says it is unavailable (a
// switch is off), so a screen built on it stays hidden. No screen uses it yet.
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, isMissingFunction, toAppError } from '../api'

export type ProposalFacet = 'topic' | 'purpose' | 'problem' | 'outcome' | 'capability'
export type ProposalStatus = 'pending' | 'accepted' | 'rejected' | 'withdrawn'

export type LabelProposal = {
  id: number
  postId: string
  facet: ProposalFacet
  nodeId: string
  replacesNode: string | null
  /** Always 'content': a proposal describes the post, never a person. */
  about: 'content'
  sensitivity: 'standard' | 'elevated' | 'high'
  note: string | null
  status: ProposalStatus
  taxonomyVersion: string
  createdAt: string
  decidedAt: string | null
  history: Array<{ event: 'proposed' | 'withdrawn' | 'accepted' | 'rejected'; at: string }>
}

/** The codes app_propose_post_label raises as its whole message, kept so a screen can explain them. */
export const PROPOSAL_CODES = [
  'not_found', 'not_proposable', 'invalid_label', 'invalid_replacement', 'note_invalid', 'already_labelled',
  'proposal_pending', 'recently_rejected', 'rate_limited',
] as const

export interface LabelProposalsApi {
  /** null: the function is missing or a switch is off. Throws AppApiError(code) for the codes above. */
  propose(postId: string, facet: ProposalFacet, nodeId: string, options?: { replacesLabel?: number; note?: string }): Promise<LabelProposal | null>
  /** Withdrawing works whatever the switches say; null only when the function is missing. */
  withdraw(proposalId: number): Promise<LabelProposal | null>
  /** The member's own proposals (all, or one post's); null when missing, [] while a switch is off. */
  mine(postId?: string): Promise<LabelProposal[] | null>
}

export const LABEL_PROPOSAL_RPCS = ['app_propose_post_label', 'app_withdraw_label_proposal', 'app_my_label_proposals'] as const

type Rpc = Pick<SupabaseClient, 'rpc'>
type PgError = { code?: string; message?: string; details?: string } | null

const FACETS: ReadonlySet<string> = new Set(['topic', 'purpose', 'problem', 'outcome', 'capability'])
const STATUSES: ReadonlySet<string> = new Set(['pending', 'accepted', 'rejected', 'withdrawn'])
const EVENTS: ReadonlySet<string> = new Set(['proposed', 'withdrawn', 'accepted', 'rejected'])
const TIERS: ReadonlySet<string> = new Set(['standard', 'elevated', 'high'])
const CODES: ReadonlySet<string> = new Set(PROPOSAL_CODES)

const s = (v: unknown): string | null => (typeof v === 'string' ? v : null)

export function toLabelProposal(raw: unknown): LabelProposal | null {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null) as Record<string, unknown> | null
  if (!r || typeof r.id !== 'number' || !s(r.post_id) || !FACETS.has(String(r.facet)) || !s(r.node_id)) return null
  return {
    id: r.id,
    postId: r.post_id as string,
    facet: r.facet as ProposalFacet,
    nodeId: r.node_id as string,
    replacesNode: s(r.replaces_node),
    about: 'content',
    // Unknown tiers read as the most protective one.
    sensitivity: (TIERS.has(String(r.sensitivity)) ? r.sensitivity : 'high') as LabelProposal['sensitivity'],
    note: s(r.note),
    status: (STATUSES.has(String(r.status)) ? r.status : 'pending') as ProposalStatus,
    taxonomyVersion: s(r.taxonomy_version) ?? '',
    createdAt: s(r.created_at) ?? '',
    decidedAt: s(r.decided_at),
    history: (Array.isArray(r.history) ? r.history : [])
      .map((h) => h as Record<string, unknown>)
      .filter((h) => h && EVENTS.has(String(h.event)) && typeof h.at === 'string')
      .map((h) => ({ event: h.event as LabelProposal['history'][number]['event'], at: h.at as string })),
  }
}

export function createLabelProposalsApi(client: Rpc): LabelProposalsApi {
  // Each call names its function literally (scripts/check-rpc-compat.mjs checks them against member Production).
  function fail(fn: (typeof LABEL_PROPOSAL_RPCS)[number], error: PgError): null {
    if (isMissingFunction(error, fn) || error?.message === 'unavailable') return null
    if (CODES.has(error?.message ?? '')) throw new AppApiError(error!.message!)
    throw toAppError(error)
  }
  return {
    async propose(postId, facet, nodeId, options = {}) {
      const { data, error } = await client.rpc('app_propose_post_label', {
        p_post: postId, p_facet: facet, p_node: nodeId, p_replaces: options.replacesLabel ?? null, p_note: options.note?.trim() || null,
      })
      if (error) return fail('app_propose_post_label', error)
      return toLabelProposal(data)
    },
    async withdraw(proposalId) {
      const { data, error } = await client.rpc('app_withdraw_label_proposal', { p_id: proposalId })
      if (error) return fail('app_withdraw_label_proposal', error)
      return toLabelProposal(data)
    },
    async mine(postId) {
      const { data, error } = await client.rpc('app_my_label_proposals', { p_post: postId ?? null })
      if (error) return fail('app_my_label_proposals', error)
      return (Array.isArray(data) ? data : []).map(toLabelProposal).filter((p): p is LabelProposal => p !== null)
    },
  }
}
