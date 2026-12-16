import { useEffect, useState } from 'react'
import { useAppApi } from './AppApiContext'

const DAY = 24 * 60 * 60 * 1000

/**
 * SP-PRODUCT-004 (My Clique and other creators' profiles, concepts approved Dec 15): how long someone has been in
 * the member's Clique, as the concepts word it. Within the last 7 days: "Added this week"; otherwise the month they
 * joined it ("In your Clique since March"), with the year when it was not this year. Shown only to the member.
 */
export function cliqueSinceLabel(iso: string, now: Date = new Date()): string | null {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return null
  if (now.getTime() - at.getTime() < 7 * DAY) return 'Added this week'
  const sameYear = at.getFullYear() === now.getFullYear()
  const month = at.toLocaleDateString('en-CA', sameYear ? { month: 'long' } : { month: 'long', year: 'numeric' })
  return `In your Clique since ${month}`
}

/**
 * When a creator joined the member's Clique, from the member's own relationships (app_my_relationships, or
 * app_following before it). Undefined while loading or when not in the Clique; nothing is fetched unless inClique.
 */
export function useCliqueAddedAt(memberId: string, inClique: boolean): string | undefined {
  const api = useAppApi()
  const [at, setAt] = useState<string | undefined>(undefined)
  useEffect(() => {
    setAt(undefined)
    if (!inClique) return
    let live = true
    void (async () => {
      try {
        const rows = (await api.relationships()) ?? (await api.following())
        const row = rows.find((r) => r.id === memberId)
        if (live && row?.inMyClique && row.cliqueAddedAt) setAt(row.cliqueAddedAt)
      } catch {
        // Only a detail: without it the profile shows as before.
      }
    })()
    return () => {
      live = false
    }
  }, [api, memberId, inClique])
  return at
}
