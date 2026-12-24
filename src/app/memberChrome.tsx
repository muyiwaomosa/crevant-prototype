import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type React from 'react'

/**
 * SP-PRODUCT-007F (Porcelain Create): while a full-screen layer is up (the camera, or the review of a photo or video
 * before it is published), the members area's own header and navigation are hidden, so the layer has the whole screen
 * and nothing behind it can be reached by Tab or a screen reader. Any number of layers may ask at once; the header and
 * navigation come back when the last one goes (or its page is left).
 *
 * This only says whether they are hidden: how the header and navigation look stays with the shell.
 */
type Chrome = { hidden: boolean; hold: () => () => void }

const ChromeContext = createContext<Chrome | null>(null)

export function MemberChromeProvider({ children }: { children: (hidden: boolean) => ReactNode }) {
  const [holds, setHolds] = useState(0)
  const [value] = useState<Omit<Chrome, 'hidden'>>(() => ({
    hold: () => {
      setHolds((n) => n + 1)
      let released = false
      return () => {
        if (released) return
        released = true
        setHolds((n) => Math.max(0, n - 1))
      }
    },
  }))
  const hidden = holds > 0
  return <ChromeContext.Provider value={{ hidden, hold: value.hold }}>{children(hidden)}</ChromeContext.Provider>
}

/** Hides the members area's header and navigation while `active` (nothing outside the members area). */
export function useHideMemberChrome(active: boolean): void {
  const hold = useContext(ChromeContext)?.hold
  // A layout effect, so the header and navigation hide and come back in the same commit as the layer itself appears
  // and goes. A passive effect left them hidden for a moment after the layer had gone (sp004b step 7: Close after
  // Retake read the header and navigation still hidden), and showed the page's header for a moment under a new layer.
  useLayoutEffect(() => {
    if (!active || !hold) return
    return hold()
  }, [active, hold])
}

/** Whether a full-screen layer has hidden the header and navigation. */
export function useMemberChromeHidden(): boolean {
  return useContext(ChromeContext)?.hidden === true
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), video[controls], [tabindex]:not([tabindex="-1"])'

/**
 * A full-screen layer (SP-PRODUCT-007F): hides the header and navigation while it is up, takes focus as it opens (the
 * element given by `focus`, else the layer itself), keeps Tab and Shift+Tab inside it, closes on Escape (`onEscape`,
 * only for keys pressed inside the layer itself, so a sheet opened over it handles its own), and gives focus back to
 * where it was when it goes. Spread the returned props on the layer's own element.
 */
export function useFullScreenLayer(
  layer: React.RefObject<HTMLElement | null>,
  { onEscape, focus }: { onEscape?: () => void; focus?: React.RefObject<HTMLElement | null> } = {},
): { onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void; tabIndex: -1 } {
  useHideMemberChrome(true)
  // Where focus was as the layer first rendered (kept from the first render, so a remount doesn't lose it).
  const opener = useRef<HTMLElement | null>(typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null)
  useEffect(() => {
    const before = opener.current
    ;(focus?.current ?? layer.current)?.focus({ preventScroll: true })
    return () => {
      // Back where the member was, unless something else has taken focus meanwhile (the next layer, say).
      const now = document.activeElement
      if (before?.isConnected && (!now || now === document.body || !now.isConnected || layer.current?.contains(now))) before.focus({ preventScroll: true })
    }
    // Once, as the layer opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return {
    tabIndex: -1,
    onKeyDown: (e) => {
      const el = layer.current
      if (!el || !(e.target instanceof Node) || !el.contains(e.target)) return
      if (e.key === 'Escape' && onEscape) {
        e.preventDefault()
        e.stopPropagation()
        onEscape()
        return
      }
      if (e.key !== 'Tab') return
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => !n.closest('[hidden],[inert]') && n.getAttribute('aria-hidden') !== 'true')
      if (items.length === 0) {
        e.preventDefault()
        return
      }
      const firstItem = items[0]
      const lastItem = items[items.length - 1]
      const active = document.activeElement
      if (e.shiftKey && (active === firstItem || active === el)) {
        e.preventDefault()
        lastItem.focus()
      } else if (!e.shiftKey && active === lastItem) {
        e.preventDefault()
        firstItem.focus()
      }
    },
  }
}
