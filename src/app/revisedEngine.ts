import { useEffect, useState } from 'react'
import type { AppApi, MyConnections } from './api'
import { useAppApi } from './AppApiContext'
import { useFeaturesState } from './onboarding'
import { registerSessionCache } from './sessionCaches'

/**
 * SP-PRODUCT-005I revised (20270130000000): whether the revised Connection Points engine is in force for the member
 * (live_points on with the revised engine: one CP per qualified engagement for each participant, multiplied by the
 * relationship's active months, no weekly Boost). The server says so in app_my_connections.in_force, which answers only
 * while split_journey is on; anywhere it does not answer (member Production, split_journey off, an older server) the
 * revised engine is treated as NOT in force and every screen keeps the wording it has today.
 *
 * One read is shared by My Split, the guide and the tour (deduplicated while in flight, the last answer kept for the
 * session and cleared on sign-out). Never money: the answer carries points and multipliers only.
 */

type Entry = { value: MyConnections | null | undefined; pending: Promise<MyConnections | null> | null }
const cache = new WeakMap<AppApi, Entry>()
let generation = 0
registerSessionCache(() => {
  generation++
})
const gens = new WeakMap<AppApi, number>()

function entry(api: AppApi): Entry {
  if (gens.get(api) !== generation) {
    cache.delete(api)
    gens.set(api, generation)
  }
  let e = cache.get(api)
  if (!e) {
    e = { value: undefined, pending: null }
    cache.set(api, e)
  }
  return e
}

/** Reads app_my_connections once (shared while in flight). Null where the function is missing, off or fails. */
export function readMyConnections(api: AppApi): Promise<MyConnections | null> {
  const e = entry(api)
  if (e.pending) return e.pending
  if (typeof api.myConnections !== 'function') {
    e.value = null
    return Promise.resolve(null)
  }
  const p = Promise.resolve()
    .then(() => api.myConnections!())
    .then(
      (v) => v ?? null,
      () => null,
    )
    .then((v) => {
      e.value = v
      e.pending = null
      return v
    })
  e.pending = p
  return p
}

/** Test hook. */
export function resetRevisedEngineForTests() {
  generation++
}

export type RevisedEngineState = {
  /** live_points on and the server says the revised engine is in force. */
  inForce: boolean
  /** The member's relationships (app_my_connections), null where they are not available. */
  connections: MyConnections | null
}

/**
 * The revised engine's state for the signed-in member. undefined while the switches or the read are still loading;
 * { inForce: false, connections: null } where split_journey is off or app_my_connections is missing. The read is made
 * only while split_journey is on (the function answers not_available otherwise). Each mount asks again (a newer
 * answer replaces the kept one); the kept answer shows meanwhile.
 */
export function useRevisedEngine(enabled = true): RevisedEngineState | undefined {
  const api = useAppApi()
  const f = useFeaturesState()
  const want = enabled && f?.splitJourney === true
  // The answer read while `want` held; undefined until that read answers (never an answer from before the switch loaded).
  const [state, setState] = useState<{ value: MyConnections | null } | undefined>(() => {
    const kept = want ? entry(api).value : undefined
    return kept === undefined ? undefined : { value: kept }
  })
  useEffect(() => {
    if (!want) {
      setState(undefined)
      return
    }
    let live = true
    const kept = entry(api).value
    setState(kept === undefined ? undefined : { value: kept })
    readMyConnections(api).then((v) => live && setState({ value: v }))
    return () => {
      live = false
    }
  }, [api, want])
  if (!enabled) return { inForce: false, connections: null }
  if (f === undefined) return undefined
  if (!want) return { inForce: false, connections: null }
  if (state === undefined) return undefined
  return { inForce: f?.livePoints === true && state.value?.inForce === true, connections: state.value }
}

/** Points as the member sees them: exact to the thousandth, whole numbers without decimals. */
export const fmtPoints = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 })

/** A multiplier as members read it: 1x, 1.5x, 3.75x. */
export const fmtMultiplier = (m: number) => `${m.toLocaleString('en-US', { maximumFractionDigits: 3 })}x`
