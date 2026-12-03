import { describe, expect, it } from 'vitest'
import { AppApiError } from '../api'
import { LABEL_PROPOSAL_RPCS, createLabelProposalsApi, toLabelProposal } from './labelProposals'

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

const missing = (fn: string): Answer => ({ error: { code: 'PGRST202', message: `Could not find the function public.${fn}(p_post) in the schema cache` } })

const raw = {
  id: 7, post_id: 'p1', facet: 'topic', node_id: 'top.career_growth', replaces_node: 'top.celebrations', about: 'content',
  sensitivity: 'standard', note: 'About my promotion', status: 'pending', taxonomy_version: 'tx-0.1',
  created_at: '2026-12-03T10:00:00Z', decided_at: null, history: [{ event: 'proposed', at: '2026-12-03T10:00:00Z' }],
}

describe('creator correction proposals (20270109000000, ahead of member Production)', () => {
  it('functions ahead of member Production degrade when missing: every call answers null', async () => {
    const { client } = fakeClient(LABEL_PROPOSAL_RPCS.map((fn) => missing(fn)))
    const api = createLabelProposalsApi(client as never)
    expect(await api.propose('p1', 'topic', 'top.career_growth')).toBeNull()
    expect(await api.withdraw(7)).toBeNull()
    expect(await api.mine()).toBeNull()
  })

  it('answers null while a switch is off (unavailable)', async () => {
    const { client } = fakeClient([{ error: { code: 'P0001', message: 'unavailable' } }])
    expect(await createLabelProposalsApi(client as never).propose('p1', 'topic', 'top.career_growth')).toBeNull()
  })

  it('sends the argument names the migration defines, and maps the answers', async () => {
    const { client, calls } = fakeClient([{ data: raw }, { data: { ...raw, status: 'withdrawn', note: null } }, { data: [raw, { bogus: true }] }])
    const api = createLabelProposalsApi(client as never)
    expect(await api.propose('p1', 'topic', 'top.career_growth', { replacesLabel: 3, note: '  About my promotion ' })).toEqual({
      id: 7, postId: 'p1', facet: 'topic', nodeId: 'top.career_growth', replacesNode: 'top.celebrations', about: 'content',
      sensitivity: 'standard', note: 'About my promotion', status: 'pending', taxonomyVersion: 'tx-0.1',
      createdAt: '2026-12-03T10:00:00Z', decidedAt: null, history: [{ event: 'proposed', at: '2026-12-03T10:00:00Z' }],
    })
    expect(await api.withdraw(7)).toMatchObject({ status: 'withdrawn', note: null })
    expect(await api.mine('p1')).toHaveLength(1)
    expect(calls).toEqual([
      { fn: 'app_propose_post_label', args: { p_post: 'p1', p_facet: 'topic', p_node: 'top.career_growth', p_replaces: 3, p_note: 'About my promotion' } },
      { fn: 'app_withdraw_label_proposal', args: { p_id: 7 } },
      { fn: 'app_my_label_proposals', args: { p_post: 'p1' } },
    ])
  })

  it('keeps the refusal codes so a screen can explain them', async () => {
    for (const code of ['rate_limited', 'recently_rejected', 'not_proposable', 'invalid_label']) {
      const { client } = fakeClient([{ error: { code: 'P0001', message: code } }])
      const e = await createLabelProposalsApi(client as never).propose('p1', 'topic', 'x').catch((x: unknown) => x)
      expect(e).toBeInstanceOf(AppApiError)
      expect((e as AppApiError).code).toBe(code)
    }
  })

  it('never reads a proposal as about a person, and reads an unknown tier as the most protective', () => {
    expect(toLabelProposal({ ...raw, about: 'person', sensitivity: 'unknown' })).toMatchObject({ about: 'content', sensitivity: 'high' })
    expect(toLabelProposal({ ...raw, facet: 'perspective' })).toBeNull()
    expect(toLabelProposal(null)).toBeNull()
  })
})
