// SP-UX-002 v1.3 S4: the client for My Interests, the topic catalog, topic pages, Popular Posts and the one search.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, LEGACY_MAX_POST_TOPICS, MAX_POST_TOPICS, createSupabaseApi, messageFor, postTopicLimit, toPostLabels } from '../api'
import { createUx13TopicsApi, toMyInterests, toSearchAll, toTopicCatalog } from './ux13Topics'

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
  return { api: createUx13TopicsApi(client as unknown as SupabaseClient), calls }
}
const missing = (fn: string) => ({ code: 'PGRST202', message: `Could not find the function public.${fn} without parameters in the schema cache`, details: '', hint: null })
const row = (id: string) => ({
  id,
  author_id: 'a1',
  author_username: 'ada',
  author_display_name: 'Ada',
  body: 'Hello',
  created_at: '2026-12-01T10:00:00Z',
  like_count: '2',
  comment_count: 1,
  liked_by_me: false,
  author_in_my_clique: false,
  is_mine: false,
  media: null,
  topic: 'food',
  topic_label: 'Food',
})

describe('SP-UX-002 v1.3 S4: ux13Topics client', () => {
  it('is wired into the Supabase data layer', () => {
    const api = createSupabaseApi({ rpc: async () => ({ data: null, error: null }) } as unknown as SupabaseClient, 'u1')
    expect(api.ux13Topics).toBeDefined()
  })

  it('every read answers null before the migration; saving says not available', async () => {
    const { api } = fakeClient([
      { error: missing('app_topic_catalog') },
      { error: missing('app_my_interests') },
      { error: missing('app_topic_posts') },
      { error: missing('app_popular_posts') },
      { error: missing('app_search_all') },
      { error: missing('app_set_my_interests') },
    ])
    expect(await api.topicCatalog()).toBeNull()
    expect(await api.myInterests()).toBeNull()
    expect(await api.topicPosts('int.food')).toBeNull()
    expect(await api.popularPosts()).toBeNull()
    expect(await api.searchAll('food')).toBeNull()
    await expect(api.setMyInterests(['int.food'])).rejects.toMatchObject({ code: 'not_available' })
  })

  it('sends the arguments the functions take, with keyset paging from the last post', async () => {
    const { api, calls } = fakeClient([{ data: [row('p1')] }, { data: [] }, { data: [] }, { data: { available: true, nodes: [], suggestions_on: false } }, { data: [] }])
    const posts = await api.topicPosts('top.recipes')
    expect(posts?.[0]).toMatchObject({ id: 'p1', likeCount: 2, author: { username: 'ada' } })
    await api.topicPosts('top.recipes', posts![0])
    // Opened from a post's tag: a tag tap (AC-10-2).
    await api.topicPosts('top.recipes', null, 'tag')
    await api.setMyInterests(['int.faith'], true, false)
    await api.popularPosts('photo', 10)
    expect(calls.map((c) => c.args)).toEqual([
      { p_node: 'top.recipes', p_before_at: null, p_before_id: null, p_limit: 20, p_via: null },
      { p_node: 'top.recipes', p_before_at: '2026-12-01T10:00:00Z', p_before_id: 'p1', p_limit: 20, p_via: null },
      { p_node: 'top.recipes', p_before_at: null, p_before_id: null, p_limit: 20, p_via: 'tag' },
      { p_nodes: ['int.faith'], p_consent: true, p_suggestions_on: false },
      { p_kind: 'photo', p_limit: 10 },
    ])
  })

  it('keeps the areas needing consent from a consent_required refusal', async () => {
    const { api } = fakeClient([{ error: { code: 'P0001', message: 'consent_required', details: 'int.faith', hint: null } }])
    const e = await api.setMyInterests(['top.prayer']).catch((x) => x)
    expect(e).toBeInstanceOf(AppApiError)
    expect(e).toMatchObject({ code: 'consent_required', detail: 'int.faith' })
  })

  it('reads Creators to Discover with the new creator flag, and refuses a 4th topic in the words of AC-4.1-3', async () => {
    const { api, calls } = fakeClient([
      { data: [{ id: 'c1', username: 'ada', display_name: 'Ada', posting_topics: [], reason: 'new_to_explore', followed_by_me: false, in_my_clique: false, is_new_creator: true }] },
      { error: missing('app_discover_creators') },
    ])
    expect(await api.discoverCreators('new')).toMatchObject([{ id: 'c1', username: 'ada', displayName: 'Ada', isNewCreator: true }])
    expect(calls[0].args).toEqual({ p_cohort: 'new', p_limit: 30 })
    expect(await api.discoverCreators()).toBeNull()
    const refusing = createSupabaseApi(
      { rpc: async () => ({ data: null, error: { code: 'P0001', message: 'too_many_post_topics', details: 'Choose up to 3 topics.', hint: null } }) } as unknown as SupabaseClient,
      'u1',
    )
    const labels = { subject: 'int.food', topics: ['a', 'b', 'c'], purpose: null }
    await expect(refusing.setPostLabels('p1', labels, postTopicLimit(true))).rejects.toMatchObject({ code: 'too_many_post_topics_3' })
    expect(messageFor(new AppApiError('too_many_post_topics_3'))).toBe('Choose up to 3 topics.')
    await expect(refusing.setPostLabels('p1', labels)).rejects.toMatchObject({ code: 'too_many_post_topics' })
  })

  it('reads the answers defensively', () => {
    expect(
      toTopicCatalog({
        available: true,
        interests: [
          { id: 'int.food', label: 'Food', sensitivity: 'standard', legacy_slug: 'food', synonyms: ['cooking', 3], topics: [{ id: 'top.recipes', label: 'Recipes', sensitivity: 'weird' }, { id: 7 }] },
          { label: 'no id' },
        ],
      }),
    ).toEqual({
      available: true,
      interests: [
        {
          id: 'int.food',
          label: 'Food',
          sensitivity: 'standard',
          synonyms: ['cooking'],
          description: null,
          legacySlug: 'food',
          topics: [{ id: 'top.recipes', label: 'Recipes', sensitivity: 'standard', synonyms: [] }],
        },
      ],
    })
    expect(toMyInterests(null)).toEqual({ available: false, nodes: [], suggestionsOn: true })
    expect(toMyInterests({ available: true, nodes: [{ id: 'int.faith', consented: true }, { id: 1 }], suggestions_on: false })).toEqual({
      available: true,
      nodes: [{ id: 'int.faith', consented: true }],
      suggestionsOn: false,
    })
    // A retired pick the member still holds (founder decision, 10 December 2026): marked, with its replacements.
    expect(
      toMyInterests({
        available: true,
        nodes: [{ id: 'top.sales_marketing', consented: false, retired: true, label: 'Sales & marketing', interest: 'int.money', replaced_by: ['top.marketing', 'top.sales'] }],
      }).nodes,
    ).toEqual([{ id: 'top.sales_marketing', consented: false, retired: { label: 'Sales & marketing', interest: 'int.money', replacedBy: ['top.marketing', 'top.sales'] } }])
    const s = toSearchAll({
      creators: [{ id: 'c1', username: 'ada', display_name: 'Ada', followed_by_me: true }, { id: 'c2' }],
      topics: [{ id: 'top.football', kind: 'topic', label: 'Football', interest: 'int.sports', interest_label: 'Sports' }],
      posts: [row('p9'), 'junk'],
    })
    expect(s.creators).toEqual([{ id: 'c1', username: 'ada', displayName: 'Ada', followedByMe: true, inMyClique: false }])
    expect(s.topics).toEqual([{ id: 'top.football', kind: 'topic', label: 'Football', interest: 'int.sports', interestLabel: 'Sports' }])
    expect(s.posts.map((p) => p.id)).toEqual(['p9'])
  })

  it('a post carries 3 topics only while ux13_three_topics is on (2 otherwise, as before)', async () => {
    expect(MAX_POST_TOPICS).toBe(3)
    expect(LEGACY_MAX_POST_TOPICS).toBe(2)
    expect(postTopicLimit(true)).toBe(3)
    expect(postTopicLimit(false)).toBe(2)
    expect(postTopicLimit(undefined)).toBe(2)
    const calls: Array<Record<string, unknown> | undefined> = []
    const api = createSupabaseApi(
      { rpc: async (_fn: string, args?: Record<string, unknown>) => (calls.push(args), { data: { subject: 'int.food', topics: args?.p_topics ?? [], purpose: null }, error: null }) } as unknown as SupabaseClient,
      'u1',
    )
    const labels = { subject: 'int.food', topics: ['a', 'b', 'c', 'd'], purpose: null }
    expect((await api.setPostLabels('p1', labels)).topics).toEqual(['a', 'b'])
    expect((await api.setPostLabels('p1', labels, postTopicLimit(true))).topics).toEqual(['a', 'b', 'c'])
    expect(calls.map((a) => a?.p_topics)).toEqual([['a', 'b'], ['a', 'b', 'c']])
    expect(toPostLabels({ subject: 'int.food', topics: ['a', 'b', 'c', 'd'] }).topics).toEqual(['a', 'b'])
    expect(toPostLabels({ subject: 'int.food', topics: ['a', 'b', 'c', 'd'] }, postTopicLimit(true)).topics).toEqual(['a', 'b', 'c'])
  })
})
