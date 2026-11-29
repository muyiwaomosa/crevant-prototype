import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import type { ApprovedPolicy } from './approved'
import { PolicyText } from './PolicyText'

/**
 * One approved member document at its own address (/terms, /member-privacy,
 * /community-standards, /rewards-rules), with its version and effective date.
 * Only approved documents get a page (src/public/PublicApp.tsx); a draft never
 * does. Never indexed (src/public/robots.ts).
 */
export function PolicyPage({ policy, backTo = '/' }: { policy: ApprovedPolicy; backTo?: string }) {
  return (
    <section aria-labelledby="policy-title" className="px-4 py-12 sm:px-6 sm:py-20">
      <div className="mx-auto max-w-2xl" data-testid={`policy-${policy.key}`}>
        <Link to={backTo} className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-ink-900">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to Splitpost
        </Link>
        <h1 id="policy-title" className="mt-6 font-display text-[2rem] font-extrabold leading-tight tracking-[-0.02em] text-ink-900 sm:text-[2.5rem]">
          {policy.title}
        </h1>
        <p className="mt-2 text-sm text-ink-500">
          Version {policy.version}, effective {policy.effectiveDate}
        </p>
        <div className="mt-6">
          <PolicyText markdown={policy.text} />
        </div>
      </div>
    </section>
  )
}
