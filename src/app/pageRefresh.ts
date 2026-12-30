import { useSyncExternalStore } from 'react'

/**
 * Refreshing the page the member is on, in place: the open page starts over and asks for its data again (MemberLayout
 * gives the page a new key), while the shell, the session and everything above it stay as they are.
 */
let count = 0
const listeners = new Set<() => void>()

/** Changes each time the open page is refreshed. */
export function usePageRefreshKey(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    () => count,
    () => count,
  )
}

const TEXT_FIELD = 'textarea, input:not([type]), input[type="text"], input[type="url"], input[type="email"], input[type="password"], input[type="number"]'

/** Whether starting the page over could lose something: Create, an open sheet, or anything typed and not yet sent. */
export function workInProgress(doc: Document = document): boolean {
  if (/^\/app\/new\/?$/.test(doc.defaultView?.location.pathname ?? '')) return true
  if (doc.querySelector('[data-sheet-layer]:not([data-policy-layer])')) return true
  for (const f of doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(TEXT_FIELD)) if (!f.readOnly && f.value.trim() !== '') return true
  for (const f of doc.querySelectorAll('[contenteditable="true"]')) if (f.textContent?.trim()) return true
  return false
}

/** Refreshes the open page, unless that could lose something the member is in the middle of. */
export function refreshPage(): boolean {
  if (workInProgress()) return false
  count += 1
  for (const l of Array.from(listeners)) l()
  return true
}

// Loads still waiting for an answer (useLoad), so the pull to refresh spinner stays until the page has its data.
let waiting = 0
export function loadStarted(): () => void {
  waiting += 1
  let ended = false
  return () => {
    if (ended) return
    ended = true
    waiting -= 1
  }
}
export const loadsWaiting = () => waiting
