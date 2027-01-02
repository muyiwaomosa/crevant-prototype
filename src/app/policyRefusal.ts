/**
 * The server refused a call because a required member document isn't accepted yet (policies_not_accepted). A document
 * can become required while the app is already open, long after PolicyGate asked what was outstanding (an app on the
 * home screen can stay open for days). Every refusal the data layer reads is told here, so the gate asks again.
 */
const listeners = new Set<() => void>()

export function notePolicyRefusal(): void {
  for (const l of Array.from(listeners)) l()
}

export function onPolicyRefusal(l: () => void): () => void {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
