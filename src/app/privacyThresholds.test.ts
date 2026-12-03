import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi, type Audience } from './api'
import { AUDIENCE_PRIVACY_CONFIG, suppressFollowSources } from './privacyThresholds'
import { audienceStory } from './relationships'

const audience = (followSources: Record<string, number>): Audience => ({
  followerCount: 40, cliqueCount: 3, activeSupporterCount: 2, newFollowers7d: 1, newFollowersPrev7d: 0,
  followSources, supportIntentCount: 0, supportByChoice: {}, posts28d: 2,
})

describe('follow source suppression (provisional minimum)', () => {
  it('the minimum is configuration, provisional, and 5', () => {
    expect(AUDIENCE_PRIVACY_CONFIG).toEqual({ version: 'aud-priv-0.1', status: 'provisional', followSourceMinimum: 5 })
    expect(Object.isFrozen(AUDIENCE_PRIVACY_CONFIG)).toBe(true)
  })

  it('one new follower never reveals the channel', () => {
    expect(suppressFollowSources({ discover: 1 })).toEqual({})
    for (let n = 1; n < 5; n++) expect(suppressFollowSources({ discover: n })).toEqual({})
    expect(suppressFollowSources({ discover: 5 })).toEqual({ discover: 5 })
  })

  it('small sources fold into "other", shown only once it reaches the minimum', () => {
    expect(suppressFollowSources({ discover: 2, profile: 2 })).toEqual({})
    expect(suppressFollowSources({ discover: 3, profile: 2, post: 9 })).toEqual({ post: 9, other: 5 })
    expect(suppressFollowSources({ discover: 1, other: 4, post: 7 })).toEqual({ post: 7, other: 5 })
    expect(suppressFollowSources({ other: 3, unknown: 1, comment: 6 })).toEqual({ comment: 6 })
  })

  it('never returns a count below the minimum, whatever the input', () => {
    const inputs: Array<Record<string, number>> = [{ a: 4, b: 4, c: 4 }, { a: 0, b: -2, c: Number.NaN }, { a: 1 }, { a: 12, b: 1, c: 3, other: 0 }, {}]
    for (const i of inputs) for (const n of Object.values(suppressFollowSources(i))) expect(n).toBeGreaterThanOrEqual(5)
    // A broken minimum falls back to the configured one, never to no minimum.
    expect(suppressFollowSources({ discover: 1 }, 0)).toEqual({})
    expect(suppressFollowSources({ discover: 1 }, Number.NaN)).toEqual({})
    expect(suppressFollowSources({ discover: 6 }, 10)).toEqual({})
  })

  it('the audience read suppresses before anything reaches the screen', async () => {
    const client = {
      async rpc(fn: string) {
        expect(fn).toBe('app_my_audience')
        return { data: [{ follower_count: 1, new_followers_7d: 1, follow_sources_28d: { discover: 1, profile: 7 } }], error: null }
      },
    }
    const api = createSupabaseApi(client as unknown as SupabaseClient, 'me')
    expect((await api.audience())?.followSources).toEqual({ profile: 7 })
  })

  it('the creator story names no channel for fewer than 5 new followers', () => {
    expect(audienceStory(audience({ discover: 1 })).means).not.toMatch(/found you through/)
    expect(audienceStory(audience({ discover: 4 })).means).not.toMatch(/Discover|found you through/)
    // Two small sources together reach the minimum only as "elsewhere", never as either channel.
    expect(audienceStory(audience({ discover: 4, profile: 3 })).means).not.toMatch(/Discover|your profile/)
    expect(audienceStory(audience({ discover: 4, profile: 3 })).means).toMatch(/found you through elsewhere\./)
    expect(audienceStory(audience({ discover: 6, profile: 3 })).means).toMatch(/Most new followers found you through Discover\./)
    expect(audienceStory(audience({ discover: 3, profile: 3 })).means).toMatch(/found you through elsewhere\./)
  })
})
