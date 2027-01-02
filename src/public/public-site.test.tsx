// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { PublicRoutes } from './PublicApp'
import { SITE_MEDIA_BASE, SITE_PICTURES } from './landing/media'
import { FOUNDER_LOCKED_EXCEPTIONS, HOMEPAGE_COPY, withoutLockedExceptions } from './landing/copy'
import { DISCLOSURES, findMisleadingClaims, mentionsProvisionalAllocation } from './landing/claims'
import { PRODUCT_IMAGES_DISCLOSURE } from './landing/shared'

const PUBLIC_PATHS = ['/', '/join', '/request-invite', '/sign-in', '/forgot-password', '/auth/confirm', '/no-such-page']
// The account screens use the approved Join screen's layout (SP-UX-001 A2): no site header or footer.
const AUTH_PATHS = ['/sign-in', '/forgot-password', '/auth/confirm']
const SITE_PATHS = PUBLIC_PATHS.filter((p) => !AUTH_PATHS.includes(p))
// Pages that must never collect anything until the privacy notice is approved.
// (Sign-in and password reset are for invited members and are tested in src/public/auth.)
const FORM_FREE_PATHS = ['/', '/join', '/join/creator', '/join/supporter', '/request-invite', '/no-such-page']

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <PublicRoutes />
    </MemoryRouter>,
  )
}
const textOf = (path: string) => {
  const { container } = renderAt(path)
  const text = (container.textContent || '').replace(/\s+/g, ' ')
  cleanup()
  return text
}

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const norm = (el: Element | null) => (el?.textContent || '').replace(/\s+/g, ' ')
const landing = () => renderAt('/').container
const section = (id: string) => landing().querySelector(`#${id}`)!
// The founder's copy of Jan 2, 2027: Hook, Why, Who, Where, How, Creator Protection, then the invitation.
const SECTION_ORDER = ['hero', 'why', 'who', 'where', 'how', 'protection', 'invitation']
const HEADINGS = [
  'Tired of posting and hoping?',
  "You show up consistently. The results don't.",
  'We built Splitpost for you.',
  "Imagine knowing when you're ready to go full-time.",
  'Making content creation more predictable.',
  "You've spent years building this. We take that seriously.",
  'What would you create if you could do it full-time?',
]
// The only allowed uses of "guarantee": these exact disclaimers.
const APPROVED_GUARANTEE_SENTENCES = [
  DISCLOSURES.invitationOnly,
  DISCLOSURES.noGuarantee,
  // SP-BRAND-002 disclosures, the founder's wording.
  'Earnings are not guaranteed.',
  'Future earnings are not guaranteed.',
  'No cash is paid during the pilot, and future earnings are not guaranteed.',
  'Participation does not guarantee earnings or rewards.',
  // The hook's line (founder, Jan 2, 2027).
  'No payouts or guaranteed earnings.',
]
// Founder-approved lines that use a phrase the copy rules otherwise ban, exact sentence only.
// HOW's reach line denies the banned promise ("we can't promise every follower sees every post");
// HOW step one says a post doesn't need to go viral to be in the Home feed, a founder-locked exception.
const APPROVED_PROBLEM_SENTENCES: string[] = [
  "Followers still choose when they open the app, so we can't promise every follower sees every post.",
  ...FOUNDER_LOCKED_EXCEPTIONS.filter((e) => e.checks.some((c) => c.startsWith('banned phrase'))).map((e) => e.sentence),
]
/** Every block of visible text in an element, for the claims checker. */
const blocks = (el: Element) => [...el.querySelectorAll('h1, h2, h3, p, li, span, a, figcaption')].map((e) => norm(e).trim()).filter(Boolean)

describe('one Splitpost story, top to bottom (Jan 2, 2027 copy)', () => {
  it('has the seven sections, in order (Hook, Why, Who, Where, How, Creator Protection, the invitation)', () => {
    expect([...landing().querySelectorAll('main section[id]')].map((s) => s.id)).toEqual(SECTION_ORDER)
  })
  it('uses the approved headlines, with exactly one main heading', () => {
    const c = landing()
    expect(c.querySelectorAll('h1')).toHaveLength(1)
    SECTION_ORDER.forEach((id, i) => expect(norm(c.querySelector(`#${id} ${i === 0 ? 'h1' : 'h2'}`)).trim()).toBe(HEADINGS[i]))
  })
  it('leaves nothing of Crevant or the retired sections on the page', () => {
    const c = landing()
    expect(norm(c)).not.toMatch(/Crevant|Don't just post|You do the work\. Who gets the reward|You don't have to choose a side|Whatever your passion/i)
    expect(c.querySelectorAll('#use-cases, #account, #problem, #building, #paths, #creators, #split, #vision, [data-status], [data-testid="seam"]')).toHaveLength(0)
  })
  it('shows no external research, percentages or statistics (outside the founder-locked sentences)', () => {
    const t = withoutLockedExceptions(norm(landing()))
    expect(t).not.toMatch(/Goldman|Nielsen|Linktree|\bstudy\b|survey|respondents|\d+(\.\d+)?\s?%|billion|million/i)
  })
  it('joins every section to the next with a soft wave, never a hard cut', () => {
    const c = landing()
    expect(c.querySelectorAll('[data-testid="wave"]')).toHaveLength(SECTION_ORDER.length - 1)
    for (const w of c.querySelectorAll('[data-testid="wave"]')) expect(w.getAttribute('aria-hidden')).toBe('true')
  })
  it('speaks to creators only: no supporter revenue and no advertiser proposition', () => {
    const t = norm(landing())
    expect(t).not.toMatch(/for advertisers|for businesses|advertise with|advertise on|reach the right people|run (an? )?ads?/i)
    expect(t).not.toMatch(/fan pool|supporters? (share|earn)|fans (share|earn)/i)
  })
})

describe('HOOK', () => {
  const hero = () => section('hero')
  it('shows the approved headline in two lines, the second in cobalt', () => {
    const h1 = hero().querySelector('h1')!
    expect([...h1.querySelectorAll('[data-testid="headline-line"], [data-testid="headline-emphasis"]')].map((e) => norm(e))).toEqual([...HOMEPAGE_COPY.hero.headlineLines])
    expect(h1.querySelector('[data-testid="headline-emphasis"]')!.className).toContain('text-sp-primary')
  })
  it('uses the approved body and disclosure, and offers Join the Waitlist first, then Discover Splitpost', () => {
    expect(norm(hero().querySelector('[data-testid="hero-value"]'))).toBe(`${HOMEPAGE_COPY.hero.lead} ${HOMEPAGE_COPY.hero.promise}`)
    expect(norm(hero().querySelector('[data-testid="hero-small-print"]'))).toBe(HOMEPAGE_COPY.hero.smallPrint)
    const links = [...hero().querySelectorAll('[data-testid="hero-actions"] a')].map((a) => [norm(a).trim(), a.getAttribute('href')])
    expect(links).toEqual([
      ['Waitlist Opens Soon', '/join'],
      ['Discover Splitpost', '/#why'],
    ])
  })
  it('puts the split screen right under the headline, before the words and buttons (phones see it first)', () => {
    const order = [...hero().querySelectorAll('h1, [data-testid="hero-scene"], [data-testid="hero-value"], [data-testid="hero-actions"]')].map(
      (e) => e.getAttribute('data-testid') ?? e.tagName.toLowerCase(),
    )
    expect(order).toEqual(['h1', 'hero-scene', 'hero-value', 'hero-actions'])
  })
  it("pictures the split: the app's reaction screen with the credited original labelled, marked as sample data", () => {
    const scene = hero().querySelector('[data-testid="hero-scene"]')!
    const img = scene.querySelector('img')!
    expect(img.getAttribute('data-picture')).toBe('screen-reaction')
    expect(img.getAttribute('loading')).toBe('eager')
    expect(scene.querySelectorAll('[data-testid^="hero-badge-"]')).toHaveLength(1)
    expect(norm(scene.querySelector('[data-testid="hero-badge-credit"]'))).toBe(`${HOMEPAGE_COPY.hero.badge.title}${HOMEPAGE_COPY.hero.badge.body}`)
    expect(norm(scene)).toContain(HOMEPAGE_COPY.how.screenLabel)
  })
})

describe('WHY', () => {
  const why = () => section('why')
  it('shows the approved intro and the four beats in order, each with its words and its question', () => {
    expect([...why().querySelectorAll('[data-testid="why-intro"] p')].map((p) => norm(p))).toEqual([...HOMEPAGE_COPY.why.intro])
    expect(norm(why().querySelector('[data-testid="why-guessing"]'))).toBe(HOMEPAGE_COPY.why.guessing)
    const beats = [...why().querySelectorAll('article')]
    expect(beats.map((b) => b.getAttribute('data-testid'))).toEqual(['why-reach', 'why-income', 'why-protection', 'why-originality'])
    beats.forEach((b, i) => {
      const beat = HOMEPAGE_COPY.why.beats[i]
      expect(norm(b.querySelector('h3'))).toBe(beat.title)
      for (const line of beat.body) expect(norm(b)).toContain(line)
      expect(norm(b.querySelector('[data-testid="why-punch"]'))).toBe(beat.punch)
    })
  })
  it('draws reach, income and the unexplained removal with described illustrations, and labels both charts as not measured data', () => {
    const art = [...why().querySelectorAll('[role="img"]')]
    expect(art).toHaveLength(3)
    for (const s of art) expect(s.getAttribute('aria-label')!.length).toBeGreaterThan(40)
    expect(norm(why()).split(HOMEPAGE_COPY.why.chart.note).length - 1).toBe(2)
  })
  it('compares the original and the reaction with photos and illustrative views, never an amount', () => {
    const r = HOMEPAGE_COPY.why.reactions
    const original = why().querySelector('[data-testid="why-original"]')!
    const reaction = why().querySelector('[data-testid="why-reaction"]')!
    expect(original.querySelector('img')!.getAttribute('data-picture')).toBe('original')
    expect(reaction.querySelector('img')!.getAttribute('data-picture')).toBe('reaction')
    expect(norm(original)).toContain(r.original.views)
    expect(norm(reaction)).toContain(r.reaction.views)
    expect(norm(why())).toContain(r.note)
    expect(norm(why())).not.toMatch(/[$€£¥]\s?\d/)
  })
  it('closes with the closing statement', () => {
    const v = why().querySelector('[data-testid="why-verdict"]')!
    expect(norm(v)).toBe(`${HOMEPAGE_COPY.why.verdict.body}${HOMEPAGE_COPY.why.verdict.headline}`)
  })
})

describe('WHO', () => {
  it('names six creators by what they are struggling with, in the approved words', () => {
    const cards = [...section('who').querySelectorAll('li')]
    expect(cards.map((c) => c.getAttribute('data-testid'))).toEqual(['who-quit', 'who-algorithms', 'who-audience', 'who-losing', 'who-inspires', 'who-stuck'])
    cards.forEach((c, i) => expect(norm(c)).toBe(`${HOMEPAGE_COPY.who.cards[i].title}${HOMEPAGE_COPY.who.cards[i].body}`))
    expect(cards.map((c) => c.querySelector('img')?.getAttribute('data-kind') ?? null)).toEqual(['ai-generated', null, 'ai-generated', null, 'ai-generated', null])
  })
})

describe('WHERE', () => {
  it('shows the four promises, then members as the foundation before the ad split on top, with the disclosure right under them', () => {
    const where = section('where')
    const W = HOMEPAGE_COPY.where
    expect([...where.querySelectorAll('li h3')].map((h) => norm(h))).toEqual(W.promises.map((p) => p.title))
    expect(norm(where.querySelector('[data-testid="where-ratio"]'))).toBe(W.income.extra.ratioLines.join(' '))
    expect(W.income.extra.vision).toMatch(/^Our long-term vision/)
    const order = [...where.querySelectorAll('[data-testid="where-foundation"], [data-testid="where-vision"], [data-testid="where-ratio"], [data-testid="where-belief"], [data-testid="where-disclosure"]')]
    expect(order.map((e) => e.getAttribute('data-testid'))).toEqual(['where-foundation', 'where-vision', 'where-ratio', 'where-belief', 'where-disclosure'])
    expect(norm(order[0])).toBe(Object.values(W.income.foundation).join(''))
    expect(norm(where.querySelector('[data-testid="where-goal"]'))).toBe(W.income.goal)
    expect([norm(order[1]), norm(order[3]), norm(order[4])]).toEqual([W.income.extra.vision, W.income.belief, W.disclosure])
  })
})

describe('HOW', () => {
  it('walks through seven steps in the approved words; the app screens are all different and labelled as sample data', () => {
    const how = section('how')
    const steps = [...how.querySelectorAll('ol > li')]
    steps.forEach((s, i) => {
      const step = HOMEPAGE_COPY.how.steps[i]
      expect(norm(s.querySelector('h3'))).toBe(step.title)
      for (const line of [step.feature, ...step.body]) expect(norm(s)).toContain(line)
    })
    expect(steps).toHaveLength(7)
    const pics = steps.map((s) => s.querySelector('img')).filter((i) => i !== null)
    expect(pics.map((i) => i.getAttribute('data-picture'))).toEqual(['screen-home', 'screen-reaction', 'screen-insights', 'screen-split'])
    for (const i of pics) expect(i.getAttribute('data-kind')).toBe('app-screen')
    expect(norm(how.querySelector('[data-testid="how-screen-label"]'))).toBe(HOMEPAGE_COPY.how.screenLabel)
  })
  it('marks memberships, and only memberships, as Planned', () => {
    const planned = [...section('how').querySelectorAll('ol > li')].filter((s) => norm(s).includes('Planned'))
    expect(planned.map((s) => s.getAttribute('data-testid'))).toEqual(['how-step-memberships'])
  })
  it('says Home is newest first, and promises no reach', () => {
    const how = section('how')
    expect(norm(how)).toContain("your eligible posts appear in your followers' Home feeds, newest first")
    expect(norm(how.querySelector('[data-testid="how-reach"]'))).toBe(HOMEPAGE_COPY.how.reach)
  })
})

describe('CREATOR PROTECTION', () => {
  it('shows the four commitments and links to the Community Standards in the app', () => {
    const p = section('protection')
    const P = HOMEPAGE_COPY.protection
    expect([...p.querySelectorAll('[data-testid="protection-body"] p')].map((e) => norm(e))).toEqual([...P.body])
    expect([...p.querySelectorAll('li')].map((e) => norm(e))).toEqual(P.commitments.map((c) => `${c.title}${c.body}`))
    expect(norm(p.querySelector('[data-testid="protection-closing"]'))).toBe(P.closing)
    expect([...p.querySelectorAll('a')].map((a) => [norm(a).trim(), a.getAttribute('href')])).toEqual([[P.cta, 'https://app.splitpost.ca/community-standards']])
  })
})

describe('THE INVITATION and the pilot disclosures', () => {
  const inv = () => section('invitation')
  it('uses the approved invitation copy, the one sign up and the approved line under it', () => {
    const c = HOMEPAGE_COPY.invitation
    expect(norm(inv().querySelector('h2'))).toBe(c.headline)
    expect([...inv().querySelectorAll('[data-testid="invitation-ideas"] li')].map((p) => norm(p))).toEqual([...c.ideas])
    expect(norm(inv().querySelector('[data-testid="invitation-first"]'))).toBe(c.first)
    expect([...inv().querySelectorAll('[data-testid="invitation-body"] p')].map((p) => norm(p))).toEqual([...c.body])
    expect(norm(inv().querySelector('[data-testid="invitation-disclosure"]'))).toBe(c.disclosure)
    const links = [...inv().querySelectorAll('a')].map((a) => [norm(a).trim(), a.getAttribute('href')])
    expect(links).toEqual([['Waitlist Opens Soon', '/join']])
  })
  it('lists every pilot limit in one place, always visible, right under the call to action', () => {
    const band = inv().querySelector('#pilot')!
    const d = band.querySelector('[data-testid="pilot-details"]')!
    expect(d.closest('details')).toBeNull()
    expect([...d.querySelectorAll('li')].map((li) => norm(li).trim())).toEqual([...HOMEPAGE_COPY.pilot.details])
    const t = norm(d)
    expect(t).toContain('adults aged 18 and over')
    expect(t).toContain('Connection Points are not money')
    expect(t).toContain('All pilot earnings and financial rewards are simulated.')
    expect(t).toContain(DISCLOSURES.noGuarantee)
    expect(landing().querySelectorAll('[data-testid="pilot-details"]')).toHaveLength(1)
  })
  it('is signed by the founder beneath the invitation, with the founder photo and the approved wording', () => {
    const sign = inv().querySelector('[data-testid="founder-signoff"]')!
    expect(norm(sign).trim()).toBe('Muyiwa Omosa, Founder of Splitpost')
    expect(sign.querySelector('img')!.getAttribute('src')).toBe('/media/landing/founder.jpg')
    const order = [...inv().querySelectorAll('[data-testid="invitation-disclosure"], [data-testid="founder-signoff"], [data-testid="pilot-details"]')].map((e) => e.getAttribute('data-testid'))
    expect(order).toEqual(['invitation-disclosure', 'founder-signoff', 'pilot-details'])
  })
  it('has a phone-only waitlist bar that starts hidden', () => {
    const bar = landing().querySelector('[data-testid="mobile-waitlist-bar"]')!
    expect(bar.getAttribute('aria-hidden')).toBe('true')
    expect(bar.className).toContain('md:hidden')
    expect(bar.querySelector('a')!.getAttribute('href')).toBe('/join')
  })
})

describe('pictures', () => {
  it('serves every homepage picture from the Splitpost Storage bucket, responsive, described and lazy below the hero', () => {
    const imgs = [...landing().querySelectorAll('img[data-picture]')]
    expect(imgs.map((i) => i.getAttribute('data-picture'))).toEqual([
      'screen-reaction',
      'frustrated',
      'hustle',
      'original',
      'reaction',
      'full-time',
      'leader',
      'original-creator',
      'together',
      'screen-home',
      'screen-reaction',
      'screen-insights',
      'screen-split',
    ])
    for (const i of imgs) {
      expect(i.getAttribute('src')!.startsWith(`${SITE_MEDIA_BASE}/`)).toBe(true)
      expect(i.getAttribute('sizes')).toBeTruthy()
      expect(Number(i.getAttribute('width'))).toBeGreaterThan(0)
      expect(Number(i.getAttribute('height'))).toBeGreaterThan(0)
      expect(i.getAttribute('alt')!.length).toBeGreaterThan(30)
      if (i.getAttribute('data-kind') === 'ai-generated') expect(i.getAttribute('srcset')).toMatch(/\.webp \d+w, .+\.webp \d+w/)
    }
    expect(imgs.slice(1).every((i) => i.getAttribute('loading') === 'lazy')).toBe(true)
    // No local photos on the homepage any more, apart from the founder's sign-off.
    expect([...landing().querySelectorAll('main img:not([data-picture])')].map((i) => i.getAttribute('src'))).toEqual(['/media/landing/founder.jpg'])
  })
  it('says the photos are AI-generated fictional people and the screens are sample data', () => {
    expect(norm(landing())).toContain(HOMEPAGE_COPY.peopleNote)
    expect(Object.values(SITE_PICTURES).filter((p) => p.kind === 'ai-generated')).toHaveLength(8)
  })
  it('shows the frustration under the hook, the work under Why Splitpost and the destination under Where (founder request, Dec 29)', () => {
    const at = (id: string) => landing().querySelector(`[data-testid="${id}"] img`)?.getAttribute('data-picture')
    expect([at('hero-frustration'), at('why-picture'), at('where-picture')]).toEqual(['frustrated', 'hustle', 'together'])
    expect(landing().querySelector('#hero [data-testid="hero-frustration"]')).not.toBeNull()
    expect(landing().querySelector('#why [data-testid="why-picture"]')).not.toBeNull()
    expect(landing().querySelector('#where [data-testid="where-picture"]')).not.toBeNull()
  })
  it('never presents a person as a member or a testimonial', () => {
    expect(norm(landing())).not.toMatch(/testimonial|[“”]|\b(said|says):/i)
  })
})

describe('claims safeguards across the whole page', () => {
  it('makes no misleading financial claim anywhere (an extra safeguard, not a substitute for review)', () => {
    const b = blocks(landing())
    expect(b.length).toBeGreaterThan(80)
    // Only the founder-locked sentences (copy.ts, FOUNDER_LOCKED_EXCEPTIONS) are excepted, by exact match.
    expect(b.flatMap((x) => findMisleadingClaims(withoutLockedExceptions(x)))).toEqual([])
    // Every sentence the checker flags is one of the locked sentences (a block can run it into the next line), and each locked sentence is on the page.
    const flagged = b.flatMap((x) => findMisleadingClaims(x)).map((f) => f.sentence)
    for (const f of flagged) expect(FOUNDER_LOCKED_EXCEPTIONS.some((e) => f.includes(e.sentence)), f).toBe(true)
    // Each locked sentence excepted from a claims rule is still flagged by it (statistics-only exceptions are checked in the statistics test).
    for (const e of FOUNDER_LOCKED_EXCEPTIONS.filter((x) => x.checks.includes('a promise of money, pay or income')))
      expect(flagged.some((f) => f.includes(e.sentence)), e.sentence).toBe(true)
  })
  it('never publishes the provisional allocation', () => {
    expect(mentionsProvisionalAllocation(norm(landing()))).toBe(false)
  })
  it('never describes anything as live or available now', () => {
    for (const path of PUBLIC_PATHS) expect(textOf(path)).not.toMatch(/\b(now live|live now|available now|is live)\b/i)
  })
  it('adds no inline <style> blocks, which the Content Security Policy would block', () => {
    for (const path of PUBLIC_PATHS) {
      const { container } = renderAt(path)
      expect(container.querySelectorAll('style'), path).toHaveLength(0)
      cleanup()
    }
  })
})

describe('header and footer', () => {
  it('has the Splitpost header on every page: wordmark, Discover Splitpost and Join the Waitlist', () => {
    for (const path of SITE_PATHS) {
      const { container } = renderAt(path)
      const header = container.querySelector('header')!
      expect(header.querySelector('a[aria-label="Splitpost home"]'), path).toBeTruthy()
      expect(
        [...header.querySelectorAll('a')].some((a) => norm(a).trim() === 'Discover Splitpost' && a.getAttribute('href') === '/#why'),
        path,
      ).toBe(true)
      const join = [...header.querySelectorAll('a')].find((a) => a.getAttribute('aria-label') === 'Waitlist Opens Soon')!
      expect(join.getAttribute('href'), path).toBe('/join')
      expect(join.closest('.hidden'), path).toBeNull()
      // Wide screens also link to the homepage's product walkthrough.
      expect(
        [...header.querySelectorAll('a')].some((a) => norm(a).trim() === 'How it works' && a.getAttribute('href') === '/#how'),
        path,
      ).toBe(true)
      expect(norm(header), path).not.toMatch(/Crevant/)
      cleanup()
    }
  })
  it('shows the account screens without the site header or footer, as the approved Join screen (SP-UX-001 A2)', () => {
    for (const path of AUTH_PATHS) {
      const { container } = renderAt(path)
      expect(container.querySelector('header'), path).toBeNull()
      expect(container.querySelector('footer'), path).toBeNull()
      expect(container.querySelector('[data-testid="auth-layout"]'), path).toBeTruthy()
      cleanup()
    }
  })
  it('has the Splitpost footer on every page, with no Privacy or Terms links', () => {
    for (const path of SITE_PATHS) {
      const { container } = renderAt(path)
      const footer = container.querySelector('footer')!
      expect(norm(footer), path).toContain('Every Post. A Better Split.')
      expect(norm(footer), path).toContain('© 2026 Splitpost. All rights reserved.')
      expect(norm(footer.querySelector('[data-testid="product-images-note"]')), path).toBe(PRODUCT_IMAGES_DISCLOSURE)
      expect(norm(footer), path).not.toMatch(/Crevant|privacy|terms/i)
      cleanup()
    }
    const { container } = renderAt('/')
    const links = [...container.querySelectorAll('footer a')].map((a) => [norm(a).trim(), a.getAttribute('href')])
    expect(links).toEqual([
      ['Why Splitpost', '/#why'],
      ['How It Works', '/#how'],
      ['The Pilot', '/#pilot'],
      ['Waitlist Opens Soon', '/join'],
      ['Sign In', '/sign-in'],
    ])
  })
  it('sends every "Discover Splitpost" link to the homepage introduction, and nothing on a public page to the old sample tour', () => {
    const c = landing()
    const discover = [...c.querySelectorAll('a')].filter((a) => norm(a).trim() === 'Discover Splitpost')
    expect(discover.length).toBeGreaterThanOrEqual(2)
    for (const a of discover) expect(a.getAttribute('href')).toBe('/#why')
    expect(c.querySelector('#why')).toBeTruthy()
    cleanup()
    for (const path of PUBLIC_PATHS) {
      const { container } = renderAt(path)
      const tour = [...container.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '').filter((h) => h === '/tour' || h.startsWith('/tour/'))
      expect(tour, path).toEqual([])
      cleanup()
    }
  })
})

describe('copy rules', () => {
  // Phrases that would imply guaranteed reach, guaranteed earnings, an
  // earnings figure tied to an audience size, or invented traction. Checked
  // case-insensitively on every public page.
  const BANNED = [
    /guarantee/i,
    /earn money now/i,
    /get paid/i,
    /passive income/i,
    /make money/i,
    /start earning/i,
    /make a living (with|from)/i,
    /quit your (day )?job/i,
    /replace your income/i,
    /full-time income/i,
    /reach everyone/i,
    /reach all (of )?your/i,
    /every(one|body) (will )?sees?/i,
    /all your followers (will )?see/i,
    /(every|all) (of your |your )?followers? (will )?(see|sees)/i,
    /organic reach/i,
    /go viral/i,
    /[$£€]\s?\d/,
    /\b\d[\d,.]*\s*(dollars|usd|cad)\b/i,
    /\b\d[\d,.]*\s*(k\+?|\+)?\s*(creators|users|members|fans) (already|have joined|trust)/i,
    /join (thousands|millions)/i,
    /#1|number one|best platform/i,
  ]
  const checkedText = (path: string) => {
    const { container } = renderAt(path)
    let text = norm(container)
    for (const s of [...APPROVED_GUARANTEE_SENTENCES, ...APPROVED_PROBLEM_SENTENCES]) text = text.split(s).join(' ')
    cleanup()
    return text
  }
  it.each(PUBLIC_PATHS)('%s contains no banned phrases (outside the approved disclaimers)', (path) => {
    const t = checkedText(path)
    for (const re of BANNED) expect(t, `matched ${re}`).not.toMatch(re)
  })
  it('"guarantee" appears only in the approved disclaimers', () => {
    const t = norm(landing())
    const count = (t.match(/guarantee/gi) || []).length
    // (The approved problem sentences contain no "guarantee", so only the disclaimers count.)
    const approved = APPROVED_GUARANTEE_SENTENCES.reduce((n, s) => n + t.split(s).length - 1, 0)
    expect(count).toBe(approved)
  })
})

describe('the waitlist page', () => {
  const J = HOMEPAGE_COPY.join
  it.each(['/join', '/join/creator', '/join/supporter'])(
    '%s shows the approved introduction, what happens next and the disclosure, says it is not open, and links back',
    (path) => {
      const { container } = renderAt(path)
      expect(norm(container.querySelector('h1'))).toBe('Be part of the beginning.')
      expect([...container.querySelectorAll('[data-testid="join-intro"] p')].map((p) => norm(p))).toEqual([...J.body])
      expect(norm(container.querySelector('[data-testid="join-next"] h2'))).toBe(J.nextTitle)
      expect(norm(container.querySelector('[data-testid="join-next"] p'))).toBe(J.next)
      expect(norm(container.querySelector('[data-testid="join-disclosure"]'))).toBe(J.disclosure)
      expect(norm(container.querySelector('[data-testid="not-open"]'))).toContain('The Waitlist Opens Soon')
      expect(norm(container.querySelector('[data-testid="not-open"]'))).toContain("You can't sign up just yet.")
      expect(norm(container.querySelector('[data-testid="not-open"]'))).toContain('as soon as our privacy notice is published')
      expect(norm(container)).not.toMatch(/as a creator|as a supporter|creators make the content, fans help it grow/i)
      expect(container.querySelector('form, input, textarea, select')).toBeNull()
      expect(norm(container.querySelector('[data-testid="not-open"]'))).toContain("Until then, this page doesn't collect anything.")
      // Every pilot disclosure, word for word, as on the homepage.
      expect([...container.querySelectorAll('[data-testid="join-pilot-details"] li')].map((li) => norm(li))).toEqual([...HOMEPAGE_COPY.pilot.details])
      const hrefs = [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'))
      expect(hrefs).toContain('/#why')
      expect(hrefs).not.toContain('/tour')
      expect(hrefs).toContain('/#invitation')
    },
  )
})

describe('no personal data collection', () => {
  it.each(FORM_FREE_PATHS)('%s renders no form or input of any kind', (path) => {
    const { container } = renderAt(path)
    expect(container.querySelectorAll('form, input, textarea, select, [contenteditable="true"]')).toHaveLength(0)
  })

  it.each(FORM_FREE_PATHS)('%s makes no network requests and stores nothing', (path) => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const xhrSpy = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const cookie = vi.spyOn(document, 'cookie', 'set')
    renderAt(path)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(xhrSpy).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    expect(cookie).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('the request page says the waitlist opens once the privacy notice is ready', () => {
    const t = textOf('/request-invite')
    expect(t).toContain('The waitlist opens soon.')
    expect(t).toContain('this page collects nothing')
  })

  it('without a connected Supabase project, the sign in page explains it is unavailable and shows no form', () => {
    const { container } = renderAt('/sign-in')
    expect(container.textContent).toContain("Sign-in isn't available here")
    expect(container.querySelectorAll('form, input')).toHaveLength(0)
    cleanup()
  })
})

describe('other pages', () => {
  it('unknown paths show the public not found page', () => {
    expect(textOf('/no-such-page')).toContain('Page not found')
  })
})
