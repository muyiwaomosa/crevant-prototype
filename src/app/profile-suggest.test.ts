import { describe, expect, it } from 'vitest'
import { suggestedProfile, suggestUsername } from './MemberArea'

// SP-ACT-001 R1.6: the name from registration prefills the first profile step.
describe('profile suggestion from the registration name', () => {
  it.each([
    ['Ada Nwosu', 'ada_nwosu'],
    ['  Zoë  Ébène ', 'zoe_ebene'],
    ['Jo', ''],
    ['李雷', ''],
    ['A very long display name that goes past thirty', 'a_very_long_display_name_that'],
    ['splitpost', ''],
  ])('%s suggests "%s"', (name, username) => {
    expect(suggestUsername(name)).toBe(username)
  })

  it('uses display_name from the sign-up metadata and ignores anything unusable', () => {
    expect(suggestedProfile({ display_name: 'Ada Nwosu' })).toEqual({ displayName: 'Ada Nwosu', username: 'ada_nwosu' })
    expect(suggestedProfile({ display_name: '   ' })).toBeUndefined()
    expect(suggestedProfile({ display_name: 42 })).toBeUndefined()
    expect(suggestedProfile({})).toBeUndefined()
    expect(suggestedProfile(undefined)).toBeUndefined()
  })

  it('IR-1: a registration name that looks like a password fills nothing and suggests no username', () => {
    for (const name of ['Synth3tic!Pass-IR1', 'aB3dE5fG7hJ9kL', 'abcdef-ghijk1-lmnopq', 'Summer2024!']) expect(suggestedProfile({ display_name: name })).toBeUndefined()
    for (const name of ['Ada Nwosu', "Siobhán O'Connor", 'Kate88']) expect(suggestedProfile({ display_name: name })?.displayName).toBe(name)
  })
})
