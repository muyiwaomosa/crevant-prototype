import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { ChevronDown, Lock, X } from 'lucide-react'
import clsx from 'clsx'
import { Sheet, useToast } from '../components/ui'
import { useAppApi } from './AppApiContext'
import { ErrorNote, useLoad } from './components'
import { BackButton, useBack } from './navigation'
import { useFeaturesState } from './onboarding'
import type { CatalogInterest, CatalogTopic, MyInterests, RetiredPick, TopicCatalog } from './api/ux13Topics'

/**
 * My Interests (SP-UX-002 v1.3 S4, baseline m03/m04, /app/interests): the one screen where a member chooses what
 * they love to see more of. Interests ("All of" a category) and their topics, found by search or in the category
 * list; a sensitive (high) area is used only after its own "yes"; "Suggested posts on Home" is the member's own
 * switch. Every change is saved (app_set_my_interests), a moment after the last tap. Only while ux13_my_interests is
 * on; otherwise this address goes to Settings as before. A pick that is no longer offered (a retired topic the member
 * still holds) stays selected, marked "No longer offered" with its replacement, until the member removes or replaces it.
 */
export function MyInterestsRoute() {
  const features = useFeaturesState()
  if (features === undefined) return null
  if (features?.ux13MyInterests !== true) return <Navigate to="/app/settings" replace />
  return <MyInterestsPage />
}

type Node = { id: string; label: string; interest: CatalogInterest; topic: CatalogTopic | null }

function nodesOf(catalog: TopicCatalog): Map<string, Node> {
  const out = new Map<string, Node>()
  for (const i of catalog.interests) {
    out.set(i.id, { id: i.id, label: i.label, interest: i, topic: null })
    for (const t of i.topics) out.set(t.id, { id: t.id, label: t.label, interest: i, topic: t })
  }
  return out
}
/** The member's retired picks (no longer offered, not in the catalog), by id. */
function retiredOf(mine: MyInterests, all: Map<string, Node>): Map<string, RetiredPick> {
  return new Map(mine.nodes.filter((n) => n.retired && !all.has(n.id)).map((n) => [n.id, n.retired!]))
}
const isHigh = (n: Node) => n.interest.sensitivity === 'high' || n.topic?.sensitivity === 'high'
const searchable = (s: string) => s.toLocaleLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

const CHIP_ON = 'border-brand-600 bg-brand-600 text-paper'
const CHIP_OFF = 'border-field-edge bg-white text-ink-700'

export function MyInterestsPage() {
  const api = useAppApi()
  const toast = useToast()
  const back = useBack('/app/discover')
  const searchId = useId()
  const suggestId = useId()
  const loaded = useLoad(async () => {
    const t = api.ux13Topics
    if (!t) return null
    const [catalog, mine] = await Promise.all([t.topicCatalog(), t.myInterests()])
    if (!catalog?.available || !mine?.available) return null
    return { catalog, mine }
  }, [api])
  const [sel, setSel] = useState<string[] | null>(null)
  const [areas, setAreas] = useState<string[]>([])
  const [suggestOn, setSuggestOn] = useState(true)
  const [query, setQuery] = useState('')
  const [openCat, setOpenCat] = useState<string | null>(null)
  const [asking, setAsking] = useState<{ node: Node; replaces?: string } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const nodes = loaded.data ? nodesOf(loaded.data.catalog) : null
  const retired = loaded.data && nodes ? retiredOf(loaded.data.mine, nodes) : new Map<string, RetiredPick>()

  useEffect(() => {
    if (!loaded.data || sel !== null) return
    const all = nodesOf(loaded.data.catalog)
    const old = retiredOf(loaded.data.mine, all)
    const ids = loaded.data.mine.nodes.map((n) => n.id).filter((id) => all.has(id) || old.has(id))
    setSel(ids)
    setAreas([...new Set(loaded.data.mine.nodes.filter((n) => n.consented && all.has(n.id)).map((n) => all.get(n.id)!.interest.id))])
    setSuggestOn(loaded.data.mine.suggestionsOn)
  }, [loaded.data, sel])

  // Saving: the latest choices, a moment after the last change, and when the screen closes.
  const pending = useRef<{ nodes: string[]; consent: boolean; suggestionsOn: boolean } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const p = pending.current
    pending.current = null
    if (!p || !api.ux13Topics) return
    api.ux13Topics.setMyInterests(p.nodes, p.consent, p.suggestionsOn).then(
      () => setError(null),
      (e) => setError(e),
    )
  }, [api])
  useEffect(() => flush, [flush])
  const save = (nodes: string[], suggestionsOn: boolean, consent = false) => {
    pending.current = { nodes, suggestionsOn, consent: consent || (pending.current?.consent ?? false) }
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, 700)
  }

  if (loaded.loading || (loaded.data && sel === null)) return <p className="p-4 text-body text-ink-600">Loading…</p>
  if (!nodes || !sel) {
    return (
      <div className="space-y-3">
        <BackButton parent="/app/discover" className="-ml-2.5" />
        <h1 className="font-display text-title-lg font-extrabold text-brand-900">My Interests</h1>
        {loaded.error ? <ErrorNote error={loaded.error} /> : <p className="text-body text-ink-600">My Interests isn’t available yet.</p>}
      </div>
    )
  }

  const choose = (next: string[], consent = false) => {
    setSel(next)
    save(next, suggestOn, consent)
  }
  const interestOf = (id: string) => nodes.get(id)?.interest.id ?? retired.get(id)?.interest ?? null
  const add = (n: Node, consent = false, replaces?: string) => {
    // "All of" a category replaces its own topics (a retired one included); a replacement replaces its retired pick.
    const rest = (n.topic ? sel : sel.filter((id) => interestOf(id) !== n.interest.id)).filter((id) => id !== replaces)
    choose([...rest.filter((id) => id !== n.id), n.id], consent)
  }
  const replaceWith = (old: string, n: Node) => {
    if (sel.includes(n.id) || (n.topic && sel.includes(n.interest.id))) return choose(sel.filter((id) => id !== old))
    if (isHigh(n) && !areas.includes(n.interest.id)) return setAsking({ node: n, replaces: old })
    add(n, false, old)
  }
  const toggle = (n: Node) => {
    if (sel.includes(n.id)) return choose(sel.filter((id) => id !== n.id))
    if (n.topic && sel.includes(n.interest.id)) return toast({ tone: 'info', title: `Already included with All of ${n.interest.label}` })
    if (isHigh(n) && !areas.includes(n.interest.id)) return setAsking({ node: n })
    add(n)
  }
  const labelOf = (n: Node) => (n.topic ? n.label : `All of ${n.label}`)
  const q = searchable(query.trim())
  const matches = (label: string, synonyms: string[]) => [label, ...synonyms].some((s) => searchable(s).includes(q))
  const results: Array<{ node: Node; parent: string }> = []
  if (q) {
    for (const i of loaded.data!.catalog.interests) {
      if (matches(i.label, i.synonyms)) results.push({ node: nodes.get(i.id)!, parent: 'Category' })
      for (const t of i.topics) if (matches(t.label, t.synonyms)) results.push({ node: nodes.get(t.id)!, parent: i.label })
    }
  }
  const chip = (n: Node, on: boolean, label: string, parent?: string) => (
    <button
      key={n.id}
      type="button"
      aria-pressed={on}
      onClick={() => toggle(n)}
      className={clsx('min-h-9 rounded-full border px-3 text-meta font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300', on ? CHIP_ON : CHIP_OFF)}
    >
      {label}
      {parent && <span className="font-normal"> · {parent}</span>}
    </button>
  )

  return (
    <section aria-label="My Interests" className="flex flex-col gap-3.5" data-testid="my-interests">
      <div className="-mx-2 flex h-14 items-center gap-1 border-b border-hairline px-2">
        <BackButton parent="/app/discover" />
        <span className="text-body font-semibold text-ink-600">Personalize your feed</span>
      </div>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-title-lg font-extrabold text-brand-900">My Interests</h1>
        <span className="text-body text-ink-600">Choose the things you love to see more of.</span>
      </div>
      <div>
        <label htmlFor={searchId} className="sr-only">
          Search interests
        </label>
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search interests"
          className="h-11 w-full rounded-full border border-field-edge bg-white px-4 text-body text-ink-900"
        />
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-meta font-semibold text-ink-600">Selected · {sel.length}</span>
        {sel.length === 0 && <span className="text-sm text-muted">Nothing selected yet. Pick a few below and your feed will follow.</span>}
        <div className="flex flex-wrap gap-1.5" data-testid="interests-selected">
          {sel.map((id) => {
            const old = retired.get(id)
            const label = old ? old.label : labelOf(nodes.get(id)!)
            return (
              <button
                key={id}
                type="button"
                aria-label={`Remove ${label}`}
                onClick={() => choose(sel.filter((x) => x !== id))}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-brand-600 pl-3 pr-2 text-meta font-semibold text-paper"
              >
                {label}
                {old && <span className="font-normal"> · No longer offered</span>}
                <X className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
              </button>
            )
          })}
        </div>
        {sel
          .filter((id) => retired.has(id))
          .map((id) => {
            const old = retired.get(id)!
            const next = old.replacedBy.map((r) => nodes.get(r)).filter((n): n is Node => !!n)
            return (
              <div key={id} className="flex flex-col gap-1.5" data-testid="interest-retired">
                <span className="text-sm leading-normal text-muted">
                  {old.label} is no longer offered. It stays in your interests until you remove it
                  {next.length > 0 ? `, or choose ${next.length > 1 ? 'one of its replacements' : 'its replacement'}:` : '.'}
                </span>
                {next.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {next.map((n) => {
                      const on = sel.includes(n.id) || (!!n.topic && sel.includes(n.interest.id))
                      return (
                        <button
                          key={n.id}
                          type="button"
                          aria-pressed={on}
                          aria-label={`Replace ${old.label} with ${labelOf(n)}`}
                          onClick={() => replaceWith(id, n)}
                          className={clsx('min-h-9 rounded-full border px-3 text-meta font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300', on ? CHIP_ON : CHIP_OFF)}
                        >
                          {labelOf(n)}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
      </div>
      {q ? (
        <div className="flex flex-col gap-2" data-testid="interests-results">
          <span className="text-meta font-semibold text-ink-600">Results</span>
          {results.length === 0 && <span className="text-sm text-muted">Nothing matches "{query.trim()}". Try a broader word, like Music.</span>}
          <div className="flex flex-wrap gap-1.5">
            {results.map(({ node, parent }) => {
              const on = sel.includes(node.id)
              return chip(node, on, labelOf(node), parent)
            })}
          </div>
        </div>
      ) : (
        <div className="flex flex-col overflow-hidden rounded-[18px] border border-card-edge bg-white" data-testid="interests-categories">
          {loaded.data!.catalog.interests.map((i) => {
            const all = sel.includes(i.id)
            const n = sel.filter((id) => interestOf(id) === i.id).length
            const open = openCat === i.id
            return (
              <div key={i.id} className="border-t border-card-edge first:border-t-0">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpenCat(open ? null : i.id)}
                  className="flex min-h-[50px] w-full items-center gap-2.5 px-3.5 text-left"
                >
                  <span className="flex-1 text-body font-semibold text-ink-900">{i.label}</span>
                  {i.sensitivity !== 'standard' && <span className="rounded-full bg-ink-50 px-2 py-0.5 text-micro font-semibold text-ink-600">Sensitive</span>}
                  <span className="text-xs font-semibold text-brand-600">{all ? 'All' : n ? `${n} selected` : ''}</span>
                  <ChevronDown className={clsx('size-[18px] text-ink-400', open && 'rotate-180')} aria-hidden="true" />
                </button>
                {open && (
                  <div className="flex flex-wrap gap-1.5 px-3.5 pb-3.5 pt-0.5">
                    {chip(nodes.get(i.id)!, all, `All of ${i.label}`)}
                    {i.topics.map((t) => chip(nodes.get(t.id)!, all || sel.includes(t.id), t.label))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
      <div className="flex items-center gap-3 rounded-[18px] border border-card-edge bg-white px-3.5 py-3">
        <span className="flex flex-1 flex-col gap-0.5">
          <span id={suggestId} className="text-body font-semibold">
            Suggested posts on Home
          </span>
          <span className="text-meta leading-[1.4] text-muted">A few posts picked from your interests, always labelled. Posts from people you follow come first.</span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={suggestOn}
          aria-labelledby={suggestId}
          onClick={() => {
            setSuggestOn(!suggestOn)
            save(sel, !suggestOn)
          }}
          className={clsx('flex h-[30px] w-[50px] flex-none rounded-full p-[3px]', suggestOn ? 'justify-end bg-brand-600' : 'justify-start bg-ink-300')}
          data-testid="suggestions-switch"
        >
          <span className="size-6 rounded-full bg-white shadow-[0_1px_2px_rgb(23_47_112/.25)]" />
        </button>
      </div>
      <span className="flex items-start gap-1.5 text-xs leading-normal text-muted">
        <Lock className="mt-0.5 size-3.5 flex-none" strokeWidth={2.2} aria-hidden="true" />
        Your interests are private. They shape your feed and are never shown on your profile.
      </span>
      <Link to="/app/settings/discover" className="self-start text-meta font-semibold text-brand-700 underline underline-offset-2" data-testid="discover-choices-link">
        Your Discover choices
      </Link>
      {error !== null && <ErrorNote error={error} />}
      <div className="-mx-4 border-t border-hairline bg-paper px-4 pb-4 pt-2.5">
        <button
          type="button"
          onClick={() => {
            flush()
            back()
          }}
          className="min-h-12 w-full rounded-full bg-brand-600 text-base font-semibold text-paper"
        >
          Done
        </button>
      </div>
      <InterestConsentSheet
        label={asking?.node.interest.label ?? null}
        onClose={() => setAsking(null)}
        onYes={() => {
          if (!asking) return
          setAreas([...areas, asking.node.interest.id])
          add(asking.node, true, asking.replaces)
          setAsking(null)
        }}
      />
    </section>
  )
}

/** "Use X for your feed?" (baseline consent sheet): asked once for a sensitive (high) area before it is used. */
export function InterestConsentSheet({ label, onYes, onClose }: { label: string | null; onYes: () => void; onClose: () => void }) {
  return (
    <Sheet open={label !== null} onClose={onClose} title={label ? `Use ${label} for your feed?` : ''}>
      {label && (
        <div className="flex flex-col gap-2" data-testid="interest-consent">
          <span className="text-sm leading-normal text-ink-700">
            {label} is a sensitive interest. If you say yes, we’ll use it only to pick posts for your feed. It’s never shown on your profile and never used for advertising.
          </span>
          <button type="button" onClick={onYes} className="min-h-[46px] rounded-full bg-brand-600 text-body font-semibold text-paper">
            Yes, use it for my feed
          </button>
          <button type="button" onClick={onClose} className="min-h-11 rounded-full text-sm font-semibold text-ink-700">
            Not now
          </button>
        </div>
      )}
    </Sheet>
  )
}
