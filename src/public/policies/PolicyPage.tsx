import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Spinner } from '../auth/AuthUi'
import { completePolicySet, type ApprovedPolicy } from './approved'
import { isReviewVersion, type PolicyDocument } from './registry'
import { ARCHIVED_POLICY_TEXTS, REVIEW_POLICY_TEXTS, servedPolicy } from './served'
import { PolicyText, inline, policyTitle } from './PolicyText'

/**
 * One published member document at its own address (/terms, /member-privacy,
 * /community-standards, /rewards-rules), with its version and effective date,
 * and its text exactly as written in docs/policies. Pages exist only once the
 * documents are published (src/public/PublicApp.tsx). Never indexed
 * (src/public/robots.ts).
 */
export function PolicyPage({ policy, backTo = '/' }: { policy: ApprovedPolicy; backTo?: string }) {
  const title = policyTitle(policy.text)
  return (
    <section aria-labelledby="policy-title" className="px-4 py-12 sm:px-6 sm:py-20">
      <div className="mx-auto max-w-2xl" data-testid={`policy-${policy.key}`}>
        <Link to={backTo} className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-ink-900">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to Splitpost
        </Link>
        <h1 id="policy-title" className="mt-6 font-display text-[2rem] font-extrabold leading-tight tracking-[-0.02em] text-ink-900 sm:text-[2.5rem]">
          {title ? inline(title) : policy.title}
        </h1>
        <p className="mt-2 text-sm text-ink-500">
          Version {policy.version}, effective {policy.effectiveDate}
        </p>
        {isReviewVersion(policy.version) && (
          // Only a Staging build carries review texts (served.ts); this says so on the page itself.
          <p data-testid="policy-review-label" className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
            Staging review text. Not published.
          </p>
        )}
        <div className="mt-6">
          <PolicyText markdown={policy.text} />
        </div>
      </div>
    </section>
  )
}

/**
 * One version of a member document at its own address (/terms/1.0-interim):
 * the current text, or an earlier published one kept in the app
 * (docs/policies/interim-1.0/archive), which is what registration and the
 * update step link to while the database still requires it (SP-ACT-001 R1.9,
 * src/public/policies/served.ts). A version this build doesn't carry says so
 * and links the document's own address.
 */
export function PolicyVersionPage({
  doc,
  backTo = '/',
  current = completePolicySet(),
  archived = ARCHIVED_POLICY_TEXTS,
  review = REVIEW_POLICY_TEXTS,
}: {
  doc: PolicyDocument
  backTo?: string
  current?: ApprovedPolicy[] | null
  archived?: Record<string, () => Promise<string>>
  review?: Record<string, () => Promise<string>>
}) {
  const { version = '' } = useParams()
  const [found, setFound] = useState<{ version: string; policy: ApprovedPolicy | null } | null>(null)
  useEffect(() => {
    let live = true
    void servedPolicy(doc, version, current, archived, review).then((policy) => live && setFound({ version, policy }))
    return () => {
      live = false
    }
    // `current`, `archived` and `review` are fixed for the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version])
  if (!found || found.version !== version)
    return (
      <section className="px-4 py-12 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-2xl">
          <Spinner label="Loading…" />
        </div>
      </section>
    )
  if (found.policy) return <PolicyPage policy={found.policy} backTo={backTo} />
  return (
    <section aria-labelledby="policy-title" className="px-4 py-12 sm:px-6 sm:py-20">
      <div className="mx-auto max-w-2xl" data-testid={`policy-${doc.key}-version-missing`}>
        <h1 id="policy-title" className="font-display text-[2rem] font-extrabold leading-tight tracking-[-0.02em] text-ink-900">
          {doc.title}
        </h1>
        <p className="mt-4 text-[15px] text-ink-800">
          This version isn't available here.{' '}
          <Link to={doc.path} className="font-semibold text-brand-700 underline underline-offset-2">
            Read the {doc.title}
          </Link>
          .
        </p>
      </div>
    </section>
  )
}
