import type { ReactNode } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useRobotsMeta } from '../robots'
import { authV8On } from './authV8'
import { AuthV8Frame } from './AuthV8Frame'

/**
 * The layout of the account screens (sign in, register, set and reset a
 * password, the confirmation link), as the approved preview's Join screen
 * (SP-UX-001 A2): ivory, no site header or footer and no card; each page is
 * an AuthCard. A skip link and one main landmark; noindex, as the public
 * site's layout sets it. `links` are the quiet links under the page (the
 * privacy notice and, on the member app address, the public website): the
 * preview has none, but they were reachable here before, so they stay, in
 * the screen's own muted 13px.
 */
export function AuthLayout({ links }: { links?: ReactNode }) {
  useRobotsMeta()
  const onSignIn = useLocation().pathname.replace(/\/+$/, '') === '/sign-in'
  // v8.3: the v8 look (authV8.ts says when): the brand panel beside the page from 1024px, stacked above it on phones.
  if (authV8On())
    return (
      <div data-testid="auth-layout" className="pt-[env(safe-area-inset-top)]">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow">
          Skip to content
        </a>
        <AuthV8Frame links={links} promise={onSignIn} asMain>
          <Outlet />
        </AuthV8Frame>
      </div>
    )
  return (
    <div className="flex min-h-dvh flex-col bg-paper pt-[env(safe-area-inset-top)] text-body leading-[1.5] text-ink-900" data-testid="auth-layout">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow"
      >
        Skip to content
      </a>
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      {links && (
        <nav
          aria-label="More"
          data-testid="auth-links"
          className="mx-auto flex w-full max-w-[440px] flex-wrap gap-x-4 px-[22px] pb-[max(16px,env(safe-area-inset-bottom))] text-meta text-muted [&_a]:inline-flex [&_a]:min-h-10 [&_a]:items-center [&_a]:gap-1 [&_a]:font-semibold [&_a:hover]:text-ink-900"
        >
          {links}
        </nav>
      )}
    </div>
  )
}
