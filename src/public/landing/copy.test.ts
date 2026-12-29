import { describe, expect, it } from 'vitest'
import { DISCLOSURES, findMisleadingClaims, mentionsProvisionalAllocation } from './claims'
import { allHomepageText, FOUNDER_LOCKED_EXCEPTIONS, HOMEPAGE_COPY, withoutLockedExceptions } from './copy'

// The homepage rebuild of Dec 29 (founder-approved draft, "Ready to build"):
// the founder's words, verbatim. These tests confirm they are preserved, and
// that every safeguard still holds over them.
describe('Splitpost homepage copy (Dec 29 rebuild)', () => {
  const c = HOMEPAGE_COPY

  it('HOOK: the approved headline, body, calls to action and disclosure', () => {
    expect(c.hero.headline).toBe("Content creation feels like a job. It's time it paid like one.")
    expect(c.hero.headlineLines.join(' ')).toBe(c.hero.headline)
    expect(c.hero.body).toEqual([
      'You create the photos and videos that keep platforms full. Splitpost is the creator first social network where your followers see your work, the original always gets credit, and you get a split of what you help earn.',
    ])
    expect([c.hero.primaryCta, c.hero.secondaryCta]).toEqual(['Join the Waitlist', 'Discover Splitpost'])
    expect(c.hero.smallPrint).toBe('Invitation-only pilot for adults 18+. All pilot earnings are simulated. Earnings are not guaranteed.')
    expect(c.hero.badges.map((b) => [b.title, b.body])).toEqual([
      ['Split 50:50', 'Amara and Marcus share what it earns'],
      ["Amara's original, credited", 'Every reaction plays with it'],
    ])
  })

  it('WHY: the approved headline, intro and three beats in order (algorithm, pyramid, reactions)', () => {
    expect(c.why.headline).toBe("You work like a professional. You're paid like it's a hobby.")
    expect(c.why.intro).toBe(
      "Hours of filming, editing and posting. Replying to every comment. Building an audience from nothing and showing up for them every single week. That's a job. But on today's platforms it pays like a hobby, if it pays at all.",
    )
    expect(c.why.beats.map((b) => b.id)).toEqual(['algorithm', 'pyramid', 'reactions'])
    expect(c.why.beats.map((b) => b.title)).toEqual([
      'You earned your followers. An algorithm decides if they see you.',
      'The platform gets rich. A few creators get paid. Everyone else works for free.',
      'And now someone else can take your spotlight.',
    ])
    expect(c.why.verdict).toEqual({ headline: 'Creators make platforms successful.', body: "It's time platforms shared that success with them." })
  })

  it('WHY: the pyramid line uses the approved fallback, never "It\'s a pyramid scheme" (founder decision, Dec 29)', () => {
    const pyramid = c.why.beats[1]
    expect(pyramid.punch).toBe("That isn't a creator economy. It works like a pyramid scheme, and the creators at the bottom are holding the whole thing up.")
    expect(allHomepageText().join(' ')).not.toMatch(/it'?s a pyramid scheme/i)
  })

  it('WHY: the reaction comparison shows illustrative views and words, never an amount, and says so', () => {
    const r = c.why.reactions
    expect([r.original.views, r.reaction.views]).toEqual(['2.1K views', '1.4M views'])
    expect(allHomepageText(r).join(' ')).not.toMatch(/[$€£¥₦]|\d\s?(usd|cad|dollars?)/i)
    expect(r.note).toMatch(/Illustrative figures, not real data/)
    expect(c.why.chart.note).toBe('An illustration, not measured data.')
  })

  it('WHY is introduced as Why Splitpost, never as "the problem" (founder request, Dec 29)', () => {
    expect(c.why.eyebrow).toBe('Why Splitpost')
    expect(JSON.stringify(c)).not.toMatch(/the problem/i)
  })
  it('WHO: creators only, three cards, no supporters or fans sharing in revenue (founder direction, Dec 29)', () => {
    expect(c.who.headline).toBe('For people with something worth sharing.')
    expect(c.who.cards.map((x) => x.tag)).toEqual(['Community builders', 'Creators going full time', 'Original creators'])
    expect(allHomepageText().join(' ')).not.toMatch(/fan pool|supporters? (share|earn)|fans (share|earn)/i)
  })

  it('WHERE: the 50:50 vision is always a plan, with the pilot disclosure beside it (founder decision, Dec 29)', () => {
    expect(c.where.headline).toBe('Create with a plan, not a guess.')
    expect(c.where.ratio).toBe('50:50')
    expect(c.where.vision).toBe("Our long-term plan: when Splitpost earns from your content, we'll split it 50:50 with you.")
    expect(c.where.vision).toMatch(/long-term plan/)
    expect(c.where.disclosure).toMatch(/long-term vision/)
    expect(c.where.disclosure).toMatch(/Connection Points are not money and have no cash value/)
  })

  it('HOW: four steps, each with a different app screen, describing Home as built and promising no reach', () => {
    expect(c.how.steps.map((s) => s.title)).toEqual(['Your followers see you', 'Reactions credit you', 'You know what works', 'You get your split'])
    expect(new Set(c.how.steps.map((s) => s.picture)).size).toBe(4)
    expect(c.how.steps[0].body).toMatch(/newest first, with no engagement ranking/)
    expect(c.how.reach).toBe("Followers still choose when they open the app, so we can't promise every follower sees every post. We do promise no algorithm hides you from them.")
    expect(c.how.steps[3].body).toMatch(/simulated and have no cash value/)
  })

  it('INVITATION: the hook once more, one call to action and the approved disclosure', () => {
    expect(c.invitation.headline).toBe(c.hero.headline)
    expect(c.invitation.disclosure).toBe('Invitation-only pilot for adults 18+. All earnings are simulated. No cash is paid during the pilot, and future earnings are not guaranteed.')
    expect(c.invitation.signOff).toBe('Muyiwa Omosa, Founder of Splitpost')
  })

  it('/join and the confirmation states: the approved copy (sections 10 and 11)', () => {
    expect([c.join.headline, ...c.join.body, c.join.cta, c.join.nextTitle, c.join.next, c.join.disclosure]).toEqual([
      'Be part of the beginning.',
      'Splitpost is bringing together people who believe social media can be more than a place to post, scroll and chase views.',
      'A place to discover what matters, build meaningful connections, share what you love and contribute to the success of others.',
      'Join our waitlist for an opportunity to experience Splitpost early and help shape what it becomes.',
      'Join the Waitlist',
      'What happens next?',
      "Verify your email address. We'll contact you if you're selected to participate in the pilot as we gradually welcome members into the Splitpost community.",
      'Participation in the pilot is invitation-only. All pilot earnings are simulated, and Connection Points have no cash value.',
    ])
    expect([c.confirmation.submitted.title, ...c.confirmation.submitted.body]).toEqual([
      'One more step.',
      'Thank you for taking the first step towards a different kind of social media experience.',
      'Check your inbox and verify your email address to complete your waitlist registration.',
      'We look forward to building something meaningful together.',
    ])
    expect([c.confirmation.verified.title, ...c.confirmation.verified.body, c.confirmation.verified.signature]).toEqual([
      "You're on the list!",
      "You're now part of the growing community of people who believe social media can work differently.",
      "We'll be in touch if you're selected for early access.",
      "Don't just post. Get your split.",
    ])
    const all = [...allHomepageText(c.join), ...allHomepageText(c.confirmation)]
    expect(all.flatMap((t) => findMisleadingClaims(t))).toEqual([])
  })

  it('PILOT: the founder’s list, then every earlier approved disclosure still in force', () => {
    expect(c.pilot.details.slice(0, 7)).toEqual([
      'The initial pilot is invitation-only and available to adults aged 18 and over.',
      'All pilot earnings and financial rewards are simulated.',
      'Connection Points recognize your contributions. They are not money and have no cash value.',
      'No cash payments or payouts will take place during the pilot.',
      'Future financial rewards are subject to eligibility, verification and applicable legal and financial requirements.',
      'Features and experiences are being tested and may evolve.',
      'Earnings are not guaranteed.',
    ])
    for (const k of ['invitationOnly', 'cpNotMoney', 'noGuarantee', 'creatorSupportTest', 'adsAndRevenueTested', 'pilotStart'] as const) expect(c.pilot.details, k).toContain(DISCLOSURES[k])
    expect(new Set(c.pilot.details).size).toBe(c.pilot.details.length)
  })

  it('no sentence anywhere makes a misleading claim (the checker unchanged; only the listed founder-locked sentences are excepted)', () => {
    const findings = allHomepageText().flatMap((t) => findMisleadingClaims(t))
    // The checker still flags the locked sentence: the exception is recorded, never hidden by loosening a rule.
    for (const f of findings) expect(FOUNDER_LOCKED_EXCEPTIONS.map((e) => e.sentence), f.sentence).toContain(f.sentence)
    for (const e of FOUNDER_LOCKED_EXCEPTIONS.filter((x) => x.checks.includes('a promise of money, pay or income')))
      expect(findings.map((f) => f.sentence)).toContain(e.sentence)
    expect(allHomepageText().flatMap((t) => findMisleadingClaims(withoutLockedExceptions(t)))).toEqual([])
  })

  it('lists exactly the founder-locked exceptions, each word for word in the copy, pending counsel review', () => {
    const pyramid = c.why.beats[1]
    expect(FOUNDER_LOCKED_EXCEPTIONS.map((e) => e.sentence)).toEqual(['A few creators get paid.', pyramid.body[1].split('a cut. ')[1]])
    expect(pyramid.title).toContain(FOUNDER_LOCKED_EXCEPTIONS[0].sentence)
    for (const e of FOUNDER_LOCKED_EXCEPTIONS) expect(e.approved).toMatch(/counsel review pending/)
  })

  it('never publishes the provisional allocation, a currency amount or a statistic (outside the founder-locked sentences)', () => {
    const all = allHomepageText()
    expect(all.some((t) => mentionsProvisionalAllocation(t))).toBe(false)
    const text = withoutLockedExceptions(all.join(' '))
    expect(text).not.toMatch(/[$€£¥]|\d+(\.\d+)?\s?%|per ?cent|million|billion/i)
  })

  it('names no advertiser proposition anywhere on the page', () => {
    expect(allHomepageText().join(' ')).not.toMatch(/for advertisers|for businesses|advertise with|reach the right people|customers, not just clicks/i)
  })

  it('uses the new brand only', () => {
    const text = allHomepageText().join(' ')
    expect(text).not.toMatch(/crevant/i)
    expect(text).toMatch(/Splitpost/)
  })
})
