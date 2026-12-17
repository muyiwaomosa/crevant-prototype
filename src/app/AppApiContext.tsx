import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { createSupabaseApi, type AppApi, type OwnProfile, type AccessState } from './api'
import { claimSessionCaches, clearSessionCaches } from './sessionCaches'

const ApiContext = createContext<AppApi | null>(null)

/**
 * Provides the members area's data layer. Built from the signed-in session;
 * tests pass their own `api`.
 */
export function AppApiProvider({ children, api: given }: { children: ReactNode; api?: AppApi }) {
  const { client, session } = useAuth()
  const userId = session?.user.id
  const api = useMemo(() => given ?? (client && userId ? createSupabaseApi(client, userId) : null), [given, client, userId])
  // UX-39: whatever one account cached in this tab goes when it signs out or another signs in. Not when the
  // account first becomes known on page load: the tab's caches are then kept only if they are that account's.
  useEffect(() => {
    if (!userId) return
    claimSessionCaches(userId)
    return () => clearSessionCaches()
  }, [userId])
  return <ApiContext.Provider value={api}>{children}</ApiContext.Provider>
}

export function useAppApi(): AppApi {
  const api = useContext(ApiContext)
  if (!api) throw new Error('useAppApi must be used inside AppApiProvider with a signed-in member')
  return api
}

/** The data layer, or null outside the members area (useLoad's list cache is kept per account with it). */
export function useMaybeAppApi(): AppApi | null {
  return useContext(ApiContext)
}

/** The signed-in member's own profile, once it is complete. */
type ProfileState = { profile: OwnProfile & { username: string; displayName: string }; refresh: () => Promise<void> }
const ProfileContext = createContext<ProfileState | null>(null)

export function useMyProfile(): ProfileState {
  const p = useContext(ProfileContext)
  if (!p) throw new Error('useMyProfile must be used inside ProfileGate')
  return p
}

/** The same, or null outside the members area (a card shown on its own). */
export function useMaybeMyProfile(): ProfileState | null {
  return useContext(ProfileContext)
}

export type GateStatus =
  | { kind: 'loading' }
  | { kind: 'no_access'; access: AccessState }
  | { kind: 'access_error' }
  | { kind: 'missing' }
  | { kind: 'error' }
  | { kind: 'incomplete'; profile: OwnProfile }
  | { kind: 'ready'; profile: OwnProfile & { username: string; displayName: string } }

/**
 * Decides what a signed-in account sees, in the database's order: pilot
 * membership first (an account without it gets no member data at all), then
 * the profile (setup is needed until it has a username and display name).
 */
export function useProfileGate(): { status: GateStatus; reload: () => Promise<void> } {
  const api = useContext(ApiContext)
  const [status, setStatus] = useState<GateStatus>({ kind: 'loading' })
  const reload = useCallback(async () => {
    if (!api) return
    let access: AccessState
    try {
      access = await api.accessState()
    } catch {
      // Couldn't verify membership: show nothing but the error.
      setStatus({ kind: 'access_error' })
      return
    }
    if (access.status !== 'active') {
      setStatus({ kind: 'no_access', access })
      return
    }
    try {
      const p = await api.ownProfile()
      if (!p) setStatus({ kind: 'missing' })
      else if (p.username && p.displayName) setStatus({ kind: 'ready', profile: { ...p, username: p.username, displayName: p.displayName } })
      else setStatus({ kind: 'incomplete', profile: p })
    } catch {
      setStatus({ kind: 'error' })
    }
  }, [api])
  useEffect(() => {
    void reload()
  }, [reload])
  return { status, reload }
}

export function ProfileProvider({ value, children }: { value: ProfileState; children: ReactNode }) {
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>
}
