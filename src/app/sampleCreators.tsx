/**
 * Splitpost-managed sample creators (SP-ACT-001 R2.5, decision D12): their
 * badge wherever an author appears, the short disclosure on their profile and
 * the "About sample creators" page.
 *
 * Who is a sample creator comes only from the server (app_sample_creators,
 * 20270121000000), read once per signed-in session. On a database without
 * the function (member Production before the migration) nothing is badged,
 * nothing errors and the Help entry is hidden; the About page itself is
 * static, so its address always works (docs/RELEASE-GOVERNANCE.md, rules 1
 * and 4).
 *
 * Colours (WCAG 2.2 AA, 1.4.3 and 1.4.11): the badge carries its own fill, so
 * its text contrast is the same on every surface it sits on: spark-700
 * #7a3a12 on spark-50 #fef4ec is 7.93:1. Its outline, spark-500 #b35a22, is
 * 4.77:1 on a white card and 4.46:1 on the paper background; on the cobalt
 * hero card (brand-600 #2447a6) the fill itself stands out at 7.66:1. The
 * profile disclosure is ink-900 #1b2430 on spark-50 (14.43:1) with its link
 * in brand-700 #1d3a8a (9.57:1).
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import clsx from 'clsx'
import { ChevronRight, Sparkles } from 'lucide-react'
import { Card, PageHeader } from '../components/ui'
import type { AppApi } from './api'
import { useAppApi } from './AppApiContext'
import { registerSessionCache } from './sessionCaches'

/** The About page's address. */
export const ABOUT_SAMPLE_CREATORS_PATH = '/app/about/sample-creators'

/** The visible badge (PERSONAS.md: every post and card carries it). */
export const SAMPLE_BADGE_TEXT = 'Sample creator, run by Splitpost'
/** The badge's short form, where a card has little room; its accessible name stays the full wording. */
export const SAMPLE_BADGE_SHORT = 'Sample creator'
/** What a screen reader hears after the visible words. */
export const SAMPLE_BADGE_SR = 'a Splitpost-managed fictional account'
/** For names inside labels (a post tile's link, an avatar row). */
export const SAMPLE_LABEL_SUFFIX = ' (sample creator, a Splitpost-managed fictional account)'

export type SampleCreatorsState = {
  /** Whether this database can say who the sample creators are (false before the migration). */
  available: boolean
  ids: ReadonlySet<string>
}

const NONE: SampleCreatorsState = { available: false, ids: new Set() }

// One read per data layer (that is, per signed-in account), kept across pages; dropped on sign-out (UX-39).
let cache = new WeakMap<AppApi, Promise<SampleCreatorsState>>()
registerSessionCache(() => {
  cache = new WeakMap()
})

function load(api: AppApi): Promise<SampleCreatorsState> {
  const hit = cache.get(api)
  if (hit) return hit
  const store = cache
  const p = api.sampleCreators().then(
    (rows): SampleCreatorsState => (rows === null ? NONE : { available: true, ids: new Set(rows.map((r) => r.id)) }),
    (): SampleCreatorsState => {
      // Any other failure: no badge for now, and a fresh try the next time the members area mounts.
      store.delete(api)
      return NONE
    },
  )
  store.set(api, p)
  return p
}

const Ctx = createContext<SampleCreatorsState>(NONE)

/** Loads the sample creators once for the members area. Nothing is badged until the answer arrives. */
export function SampleCreatorsProvider({ children }: { children: ReactNode }) {
  const api = useAppApi()
  const [state, setState] = useState<SampleCreatorsState>(NONE)
  useEffect(() => {
    let live = true
    load(api).then((s) => live && setState(s))
    return () => {
      live = false
    }
  }, [api])
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>
}

export function useSampleCreators(): SampleCreatorsState {
  return useContext(Ctx)
}

export function useIsSampleCreator(memberId: string | undefined): boolean {
  const { ids } = useSampleCreators()
  return !!memberId && ids.has(memberId)
}

/** The words to add after a sample creator's name inside a label; '' for anyone else. */
export function useSampleLabelSuffix(memberId: string | undefined): string {
  return useIsSampleCreator(memberId) ? SAMPLE_LABEL_SUFFIX : ''
}

/**
 * "Sample creator, run by Splitpost" beside a sample creator's name; nothing
 * for anyone else. `short` shows "Sample creator" where a card is narrow; the
 * accessible name and the tooltip keep the full wording either way.
 */
export function SampleCreatorBadge({
  memberId,
  size = 'sm',
  short = false,
  className,
}: {
  memberId: string | undefined
  size?: 'sm' | 'md'
  short?: boolean
  className?: string
}) {
  if (!useIsSampleCreator(memberId)) return null
  return (
    <span
      className={clsx(
        'inline-flex max-w-full shrink-0 items-center gap-1 rounded-full bg-spark-50 font-semibold text-spark-700 ring-1 ring-spark-500 align-middle [text-shadow:none]',
        size === 'md' ? 'px-2.5 py-0.5 text-meta' : 'px-1.5 py-px text-caption',
        className,
      )}
      title={`${SAMPLE_BADGE_TEXT}: ${SAMPLE_BADGE_SR}`}
      data-testid="sample-creator-badge"
    >
      <Sparkles className={clsx('shrink-0', size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5')} aria-hidden="true" />
      <span className="truncate">{short ? SAMPLE_BADGE_SHORT : SAMPLE_BADGE_TEXT}</span>
      <span className="sr-only">{short ? `, run by Splitpost: ${SAMPLE_BADGE_SR}` : `: ${SAMPLE_BADGE_SR}`}</span>
    </span>
  )
}

/** The short disclosure on a sample creator's profile, with the link to the About page. */
export function SampleCreatorDisclosure({ memberId }: { memberId: string }) {
  if (!useIsSampleCreator(memberId)) return null
  return (
    <aside
      aria-label="About this account"
      className="rounded-card bg-spark-50 px-4 py-3 text-body leading-normal text-ink-900 ring-1 ring-spark-500"
      data-testid="sample-creator-disclosure"
    >
      <p>
        This is a fictional sample creator, run by Splitpost so early members have something to read while real creators join. It isn’t a real person, and it
        doesn’t comment or reply. Points you earn here are simulated and have no monetary value.
      </p>
      <Link to={ABOUT_SAMPLE_CREATORS_PATH} className="mt-1 inline-flex items-center gap-1 font-semibold text-brand-700 underline underline-offset-2">
        About sample creators
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </aside>
  )
}

/** Help's entry for the About page: only where the database knows about sample creators. */
export function SampleCreatorsHelpLink() {
  if (!useSampleCreators().available) return null
  return (
    <Link to={ABOUT_SAMPLE_CREATORS_PATH} className="flex min-h-14 items-center gap-3 px-5 py-3 hover:bg-ink-50" data-testid="help-sample-creators">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-spark-50 text-spark-700">
        <Sparkles className="h-[18px] w-[18px]" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body font-semibold text-ink-900">About sample creators</span>
        <span className="block text-meta text-ink-600">The fictional accounts Splitpost runs during early access.</span>
      </span>
      <ChevronRight className="h-4 w-4 text-ink-400" aria-hidden="true" />
    </Link>
  )
}

/**
 * About sample creators (/app/about/sample-creators). Static: it reads
 * nothing, so it renders the same on every database.
 */
export function AboutSampleCreatorsPage() {
  return (
    <>
      <Link to="/app/help" className="mb-3 inline-flex items-center gap-1 text-body font-semibold text-brand-700">
        <ChevronRight className="h-4 w-4 rotate-180" aria-hidden="true" /> Help & getting started
      </Link>
      <PageHeader title="About sample creators" subtitle="The fictional accounts Splitpost runs during early access." />
      <div data-testid="about-sample-creators">
        <Card className="p-5">
          <div className="grid gap-4 text-body leading-relaxed text-ink-800">
            <section aria-labelledby="sample-what">
              <h2 id="sample-what" className="font-display text-lg font-bold text-ink-900">
                What they are
              </h2>
              <p className="mt-1">
                Sample creators are fictional accounts created and run by Splitpost. They are not real people, and their stories did not happen. None of them
                holds a real credential, qualification or job. Each one has the badge{' '}
                <span className="whitespace-nowrap font-semibold text-spark-700">“{SAMPLE_BADGE_TEXT}”</span> beside its name, on its posts, in lists of people
                and on its profile. Any profile picture is an illustration, never a photo of a real person.
              </p>
            </section>
            <section aria-labelledby="sample-why">
              <h2 id="sample-why" className="font-display text-lg font-bold text-ink-900">
                Why they exist
              </h2>
              <p className="mt-1">
                Splitpost is in early access. Sample creators post about the topics members care about, so early members have something to read while genuine
                creators join.
              </p>
            </section>
            <section aria-labelledby="sample-how">
              <h2 id="sample-how" className="font-display text-lg font-bold text-ink-900">
                What you can do
              </h2>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                <li>Read, like, save, share, report and block, as with any account.</li>
                <li>Follow a sample creator and add it to your Clique. These work exactly as they do for anyone else.</li>
                <li>Comment on their posts. Sample creators don’t comment or reply, so you won’t get an answer from them.</li>
              </ul>
            </section>
            <section aria-labelledby="sample-points">
              <h2 id="sample-points" className="font-display text-lg font-bold text-ink-900">
                Points
              </h2>
              <p className="mt-1">
                You earn points from sample creators’ posts the same way as from anyone else’s. During early access, all points and earnings on Splitpost are
                simulated. They have no monetary value and cannot be redeemed.
              </p>
            </section>
            <section aria-labelledby="sample-retire">
              <h2 id="sample-retire" className="font-display text-lg font-bold text-ink-900">
                When they go
              </h2>
              <p className="mt-1">
                Sample creators are retired as genuine creators join and cover their topics. When one retires, its profile and posts are no longer shown. Points
                you have already earned stay.
              </p>
            </section>
          </div>
        </Card>
      </div>
    </>
  )
}
