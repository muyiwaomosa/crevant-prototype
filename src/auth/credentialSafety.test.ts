import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { looksLikePassword, nameAndPasswordProblem, nameContainsPassword, passwordContainsName } from './credentialSafety'
import { PENDING_SIGNUP_KEY, scrubStoredSignUpName } from './storedSignUp'

// The cases the server rule must also pass (supabase/tests/101_ir1_registration_name_guard.sql): read from that file,
// so the client and server rules can't drift apart unnoticed.
const sql = readFileSync(new URL('../../supabase/tests/101_ir1_registration_name_guard.sql', import.meta.url), 'utf8')
const block = sql.slice(sql.indexOf('for c in select * from (values'), sql.indexOf(') v(name, password_like)'))
const shared = [...block.matchAll(/\((?:\$n\$(.*?)\$n\$|'')\s*,\s*(true|false)\)/g)].map((m) => [m[1] ?? '', m[2] === 'true'] as const)

describe('IR-1 credential safety', () => {
  it('reads the shared cases', () => {
    expect(shared.length).toBeGreaterThanOrEqual(30)
    expect(shared.some(([, v]) => v) && shared.some(([, v]) => !v)).toBe(true)
  })

  it.each(shared)('looksLikePassword(%j) is %s, as on the server', (name, want) => {
    expect(looksLikePassword(name)).toBe(want)
  })

  it('reads NFKC forms; symbols alone are not a password signal', () => {
    expect(looksLikePassword('a\\b\\c\\d\\e')).toBe(false)
    expect(looksLikePassword('ｐａｓｓｗｏｒｄ１')).toBe(true)
    expect(looksLikePassword('Ada Lovelace')).toBe(false)
    expect(looksLikePassword(null)).toBe(false)
  })

  it('a name holding the password, in any case, spacing, symbols or accents, is caught', () => {
    const pw = 'Synth3tic!Pass-IR1'
    for (const n of [pw, pw.toLowerCase(), ` ${pw} `, 'synth3tic pass ir1', 'Sÿnth3tic Pass IR1', `My name ${pw}`]) expect(nameContainsPassword(n, pw)).toBe(true)
    for (const n of ['Ada Lovelace', 'Synth', '']) expect(nameContainsPassword(n, pw)).toBe(false)
    expect(nameContainsPassword('Ada', '')).toBe(false)
  })

  it('a password holding the name is never refused for that alone; only a long name cut from the password is', () => {
    expect(passwordContainsName('Jonathan Okafor', 'xx-jonathanokafor-2026')).toBe(true)
    expect(passwordContainsName('Ada', 'ada-long-password-1')).toBe(false)
    expect(nameAndPasswordProblem('Jonathan Okafor', 'jonathanokafor-2026')).toBeNull()
  })

  it('names the field to fix, name first', () => {
    expect(nameAndPasswordProblem('Synth3tic!Pass-IR1', 'Synth3tic!Pass-IR1')?.field).toBe('name')
    expect(nameAndPasswordProblem('aB3dE5fG7hJ9kL', 'another-password-1')?.field).toBe('name')
    expect(nameAndPasswordProblem('Ada Lovelace', 'Synth3tic!Pass-IR1')).toBeNull()
  })
})

describe('IR-1 stored sign-up scrub', () => {
  function store(value: string | null) {
    const m = new Map<string, string>()
    if (value !== null) m.set(PENDING_SIGNUP_KEY, value)
    return {
      map: m,
      storage: {
        getItem: (k: string) => m.get(k) ?? null,
        setItem: (k: string, v: string) => void m.set(k, v),
        removeItem: (k: string) => void m.delete(k),
      } as unknown as Storage,
    }
  }

  it('removes a name kept by an earlier version and keeps the email and its time', () => {
    const s = store(JSON.stringify({ email: 'a@example.test', displayName: 'Synth3tic!Pass-IR1', at: 5 }))
    scrubStoredSignUpName(s.storage)
    expect(JSON.parse(s.map.get(PENDING_SIGNUP_KEY)!)).toEqual({ email: 'a@example.test', at: 5 })
    expect(s.map.get(PENDING_SIGNUP_KEY)).not.toContain('Synth3tic')
  })

  it('removes an entry it can not read, or one with a name but no usable email', () => {
    for (const v of ['not json', 'null', '"x"', JSON.stringify({ displayName: 'x', at: 1 })]) {
      const s = store(v)
      scrubStoredSignUpName(s.storage)
      expect(s.map.has(PENDING_SIGNUP_KEY)).toBe(false)
    }
  })

  it('leaves a clean entry, and no entry, as they are', () => {
    const clean = JSON.stringify({ email: 'a@example.test', at: 5 })
    const s = store(clean)
    scrubStoredSignUpName(s.storage)
    expect(s.map.get(PENDING_SIGNUP_KEY)).toBe(clean)
    const none = store(null)
    scrubStoredSignUpName(none.storage)
    expect(none.map.size).toBe(0)
    expect(() => scrubStoredSignUpName(null)).not.toThrow()
  })
})
