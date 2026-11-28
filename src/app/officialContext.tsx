/**
 * The official Splitpost account (20261225000000): who it is, and its
 * "Official" badge. Kept apart from the Home slot and the Control Center
 * panel (official.tsx) so the avatar and post components can use it without
 * importing them.
 *
 * The designation comes only from the server (app_official_account): a
 * member's name or picture can never make them official.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { BadgeCheck } from 'lucide-react'
import type { OfficialAccount } from './api'
import { useAppApi } from './AppApiContext'

/** The official account's profile picture: the Splitpost app icon (public/media/brand). */
export const OFFICIAL_AVATAR = '/media/brand/icon-192.png'

const OfficialCtx = createContext<OfficialAccount | null>(null)

/** Loads the official account once for the members area. Nothing changes before it is set up. */
export function OfficialProvider({ children }: { children: ReactNode }) {
  const api = useAppApi()
  const [official, setOfficial] = useState<OfficialAccount | null>(null)
  useEffect(() => {
    let live = true
    let found = false
    const load = () => {
      if (found) return
      api.officialAccount().then(
        (o) => {
          if (!live) return
          found = o !== null
          setOfficial(o)
        },
        () => undefined,
      )
    }
    load()
    // Until the account exists, look again when the member comes back to the
    // tab, so a page opened before setup picks it up without a reload.
    const onVisible = () => document.visibilityState === 'visible' && load()
    window.addEventListener('focus', load)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      live = false
      window.removeEventListener('focus', load)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [api])
  return <OfficialCtx.Provider value={official}>{children}</OfficialCtx.Provider>
}

/** The official account, or null (not set up, not loaded, or outside the members area). */
export function useOfficialAccount(): OfficialAccount | null {
  return useContext(OfficialCtx)
}

export function useIsOfficial(memberId: string | undefined): boolean {
  const o = useOfficialAccount()
  return !!o && !!memberId && o.id === memberId
}

/** "Official" beside the official account's name; nothing for anyone else. */
export function OfficialBadge({ memberId, size = 'sm', className }: { memberId: string | undefined; size?: 'sm' | 'md'; className?: string }) {
  if (!useIsOfficial(memberId)) return null
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-600 font-semibold text-white align-middle [text-shadow:none]',
        size === 'md' ? 'px-2.5 py-0.5 text-[13px]' : 'px-1.5 py-px text-[11px]',
        className,
      )}
      title="The official Splitpost account"
      data-testid="official-badge"
    >
      <BadgeCheck className={size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5'} aria-hidden="true" />
      Official
    </span>
  )
}
