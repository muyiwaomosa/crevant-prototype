import { describe, expect, it } from 'vitest'
import type { CreatorProfile } from './api/creatorProfile'
import { publicCreatorInfo } from './profileIdentity'

const label = (slug: string) => ({ fitness: 'Fitness', cooking: 'Cooking', music: 'Music' })[slug]

const profile = (over: Partial<CreatorProfile> = {}): CreatorProfile =>
  ({
    available: true,
    purposes: [],
    subjects: [],
    outcomes: [],
    background: [],
    description: null,
    visibility: { purposes: true, subjects: true, outcomes: false, description: false },
    ...over,
  }) as CreatorProfile

describe('publicCreatorInfo (the public creator information on a profile)', () => {
  it('shows nothing when nothing is public', () => {
    expect(publicCreatorInfo(null, [], label)).toEqual({ topics: [], creates: [], perspective: [], description: null, outcomes: [] })
    expect(publicCreatorInfo(profile({ available: false, purposes: [{ id: 'pur.inspire', label: 'Inspire' }] }), [], label).creates).toEqual([])
  })

  it('orders public subjects before posting topics, drops duplicates and unknown slugs', () => {
    const info = publicCreatorInfo(
      profile({ subjects: [{ id: 's1', kind: 'interest', label: 'Fitness' }, { id: 's2', kind: 'topic', label: 'Hidden kind' }, { id: 's3', kind: 'interest', label: 'Running' }] }),
      ['fitness', 'cooking', 'nope', 'music'],
      label,
    )
    expect(info.topics).toEqual(['Fitness', 'Running', 'Cooking', 'Music'])
  })

  it('maps public purposes to the kinds of posts, in the product order', () => {
    const info = publicCreatorInfo(profile({ purposes: [{ id: 'pur.connect', label: null }, { id: 'pur.educate', label: null }, { id: 'pur.equip', label: null }] }), [], label)
    expect(info.creates).toEqual(['Teach and educate', 'Start conversations'])
  })

  it('only uses background, description and outcomes if the public read ever returns them', () => {
    const info = publicCreatorInfo(
      profile({
        background: [{ type: 'b.coach', typeLabel: 'Coach', subject: null, subjectLabel: 'Fitness', selfDeclared: true } as never],
        description: '  Ten years coaching.  ',
        outcomes: [{ id: 'o1', label: 'Feel stronger' }, { id: 'o2', label: ' ' }],
      }),
      [],
      label,
    )
    expect(info.perspective).toEqual(['Coach: Fitness'])
    expect(info.description).toBe('Ten years coaching.')
    expect(info.outcomes).toEqual(['Feel stronger'])
  })
})
