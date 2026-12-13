// One source for the referral value members see: once rewards are consolidated the app shows CONSOLIDATED_REFERRAL_POINTS
// (connection.tsx) in place of the legacy schedule, so it must equal what the server's award actually writes
// (sim.referral_award) and what How to Earn's rules read (sim.referral_points). Changing one without the others fails here.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONSOLIDATED_REFERRAL_POINTS, OWN_AUDIENCE_POINTS, REFERRAL_POINTS } from './connection'

const dir = join(__dirname, '../../supabase/migrations')
const migrations = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
/** The body of the newest migration's definition of a function. */
function latest(fn: string): string {
  for (const f of [...migrations].reverse()) {
    const sql = readFileSync(join(dir, f), 'utf8')
    const at = sql.search(new RegExp(`create (or replace )?function ${fn.replace('.', '\\.')}\\(`, 'i'))
    if (at >= 0) return sql.slice(at, sql.indexOf('$$;', at))
  }
  throw new Error(`${fn} is not defined by any migration`)
}

describe('referral points: one value on screen and in the award', () => {
  it('the award writes the same points for both referral kinds, and the app shows exactly that once consolidated', () => {
    const award = latest('sim.referral_award')
    const m = /values \(p_member, p_action, (\d+),/.exec(award)
    expect(m, 'sim.referral_award no longer writes a literal value: update this guard to read it').not.toBeNull()
    const awarded = Number(m![1])
    expect(REFERRAL_POINTS).toBe(awarded)
    expect(OWN_AUDIENCE_POINTS).toBe(awarded)
    expect(new Set(Object.values(CONSOLIDATED_REFERRAL_POINTS))).toEqual(new Set([awarded]))
  })

  it('How to Earn reads the same value (sim.referral_points)', () => {
    const m = /select (\d+)/.exec(latest('sim.referral_points'))
    expect(Number(m?.[1])).toBe(REFERRAL_POINTS)
  })
})
