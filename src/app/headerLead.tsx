import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * SP-PRODUCT-006A (design_v2, Signature): one compact header on phones. Below the tablet layout (700px) a page with its
 * own cobalt band (Discover, Activity, Saved, a profile) puts the band's top row (its title, or Back) into the app
 * header's row, at the left beside the Connection Points control and the bell, so the header and the band read as
 * one cobalt block. From 700px (the tablet rail and the desktop layout) the band keeps its row, as before.
 */
export const PHONE_HEADER_QUERY = '(max-width: 699.98px)'

/** The app header's lead slot (MemberArea), or null outside the members area or with design_v2 off. */
export const HeaderLeadContext = createContext<HTMLElement | null>(null)

const subscribe = (change: () => void) => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const m = window.matchMedia(PHONE_HEADER_QUERY)
  m.addEventListener?.('change', change)
  return () => m.removeEventListener?.('change', change)
}
const phoneNow = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE_HEADER_QUERY).matches === true

/** The header's lead slot while the compact header applies (a phone, and the slot is there), else null. */
export function useHeaderLead(): HTMLElement | null {
  const slot = useContext(HeaderLeadContext)
  const phone = useSyncExternalStore(subscribe, phoneNow, () => false)
  return phone ? slot : null
}

/**
 * A band's top row: in the header's lead slot when there is one (see useHeaderLead), else where it stands. With
 * `replacesBrand` the row stands in for the wordmark (the home link stays in the navigation's Home).
 */
export function HeaderLead({ slot, replacesBrand = false, children }: { slot: HTMLElement | null; replacesBrand?: boolean; children: ReactNode }) {
  if (!slot) return <>{children}</>
  return createPortal(
    <div className="flex min-w-0 items-center gap-1" data-testid="header-lead-row" data-replaces-brand={replacesBrand ? 'true' : undefined}>
      {children}
    </div>,
    slot,
  )
}

/** A band page's title in the header's row: bold like the reference, smaller under 360px so the row still fits. */
export const HEADER_TITLE_CLASS = 'm-0 min-w-0 truncate font-display text-title font-extrabold leading-tight tracking-[-0.02em] min-[360px]:text-title-lg'
