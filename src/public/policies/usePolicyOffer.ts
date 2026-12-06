import { useEffect, useRef, useState } from 'react'
import type { ApprovedPolicy } from './approved'
import { offerPolicies, type PolicyOffer, type RequiredVersions } from './served'

/** A stable key for a set of required versions (null: none required). */
export function requiredKey(required: RequiredVersions | null): string {
  return required ? JSON.stringify(Object.keys(required).sort().map((k) => [k, required[k]])) : 'none'
}

const currentKey = (current: ApprovedPolicy[] | null) => (current ? current.map((p) => `${p.key}:${p.version}`).join(',') : 'unpublished')

/**
 * The documents to offer for the versions the database requires (served.ts),
 * or undefined while they are being worked out (an archived text loading) or
 * while the required versions aren't known yet (required undefined).
 */
export function usePolicyOffer(
  required: RequiredVersions | null | undefined,
  current: ApprovedPolicy[] | null,
  archived: Record<string, () => Promise<string>>,
): PolicyOffer | undefined {
  const key = required === undefined ? undefined : `${requiredKey(required)}|${currentKey(current)}`
  const latest = useRef({ required, current, archived })
  latest.current = { required, current, archived }
  const [done, setDone] = useState<{ key: string; offer: PolicyOffer } | null>(null)
  useEffect(() => {
    const { required: r, current: c, archived: a } = latest.current
    if (r === undefined || key === undefined) return
    let live = true
    void offerPolicies(r, c, a).then((offer) => live && setDone({ key, offer }))
    return () => {
      live = false
    }
  }, [key])
  return done && done.key === key ? done.offer : undefined
}
