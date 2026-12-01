import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { ArrowLeft, Rocket } from 'lucide-react'
import { buttonClass } from '../components/ui'
import { WaysToEarnSection } from './connection'

/**
 * Boost your score (SP-UX-001 r2). One address for "what can I do to earn
 * more", reached from My Split and from the Score chip on Home. This is a
 * stub: a later package builds the page itself. Until then it says so, and
 * shows the server's Ways to Earn (the existing points schedule), so the
 * button never leads to an empty page. Nothing here is new economics.
 */
export const BOOST_PATH = '/app/boost'

/** The one "Boost your score" button (My Split, the Score sheet): always the same words and destination. */
export function BoostButton({ className, onClick, tone = 'primary' }: { className?: string; onClick?: () => void; tone?: 'primary' | 'tint' }) {
  return (
    <Link to={BOOST_PATH} onClick={onClick} className={clsx(buttonClass(tone), 'gap-2', className)} data-testid="boost-button">
      <Rocket className="size-4" aria-hidden="true" />
      Boost your score
    </Link>
  )
}

export function BoostPage() {
  return (
    <>
      <Link to="/app/split" className="mb-1 inline-flex min-h-10 items-center gap-1 text-body font-semibold text-brand-700" data-testid="boost-back">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> My Split
      </Link>
      <div className="grid gap-1 pb-3" data-testid="boost-page">
        <h1 className="font-display text-title-lg font-extrabold leading-[1.05] tracking-[-0.01em] text-ink-900">Boost your score</h1>
        <p className="text-sm text-ink-500">Personal suggestions for growing your Connection Score are coming here soon. For now, these are the ways to earn.</p>
      </div>
      <WaysToEarnSection />
      <p className="mt-4 text-meta text-ink-600">Connection Points are not money and have no cash value. Likes and posting earn nothing.</p>
    </>
  )
}
