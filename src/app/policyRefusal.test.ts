import { describe, expect, it } from 'vitest'
import { toAppError } from './api'
import { onPolicyRefusal } from './policyRefusal'

describe('a refusal for a document not yet accepted is told to the policy step (policyRefusal.ts)', () => {
  it('only policies_not_accepted, and only while something listens', () => {
    let told = 0
    const off = onPolicyRefusal(() => (told += 1))
    expect(toAppError({ code: 'P0001', message: 'profile_incomplete' }).code).toBe('profile_incomplete')
    expect(toAppError({ code: 'XX000', message: 'boom' }).code).toBe('unknown')
    expect(told).toBe(0)
    expect(toAppError({ code: 'P0001', message: 'policies_not_accepted' }).code).toBe('policies_not_accepted')
    expect(told).toBe(1)
    off()
    toAppError({ code: 'P0001', message: 'policies_not_accepted' })
    expect(told).toBe(1)
  })
})
