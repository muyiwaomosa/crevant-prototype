import { describe, expect, it } from 'vitest'
import { DISCLOSURES, findMisleadingClaims, mentionsProvisionalAllocation } from './claims'
import { allHomepageText, FOUNDER_LOCKED_EXCEPTIONS, HOMEPAGE_COPY, withoutLockedExceptions } from './copy'

// SP-BRAND-002 (Nov 27) for HOOK, SP-BRAND-004 BR-001 for WHY, and the final
// website brief (founder-approved Nov 29) for everything else: the founder's
// words, verbatim. These tests are the confirmation that they are preserved.
describe('Splitpost homepage copy (SP-BRAND-002)', () => {
  const c = HOMEPAGE_COPY

  it('HOOK: the signature line is the headline, with the approved body, calls to action and disclosure', () => {
    expect(c.hero.headline).toBe("Don't just post. Get your split.")
    expect(c.hero.headlineLines.join(' ')).toBe(c.hero.headline)
    expect(c.hero.body).toEqual([
      'The social network where everyone who contributes to the success of content has an opportunity to benefit.',
      'Create what you love. Connect with people you value. Get recognized for the difference you make.',
    ])
    expect([c.hero.primaryCta, c.hero.secondaryCta]).toEqual(['Join the Waitlist', 'Discover Splitpost'])
    expect(c.hero.smallPrint).toBe('Invitation-only pilot for adults 18+. All pilot earnings are simulated. Earnings are not guaranteed.')
    expect(c.hero.belief).toBe('Everyone deserves a split.')
  })

  it('WHY: the founder-approved, locked wording of Nov 28 (BR-001), verbatim, paragraph by paragraph', () => {
    expect(c.why.headline).toBe('You do the work. Who gets the reward?')
    expect([...c.why.body, c.why.emphasis, c.why.closing]).toEqual([
      'You create the content. Your followers watch, like, comment, save and share it. Together, you generate the attention that platforms turn into billions in advertising revenue.',
      'Yet the platforms decide who sees your content, how much you earn and whether you earn anything at all.',
      'They have built predictable businesses from your creativity, while you are left trying to build a business on unpredictable algorithms.',
      'Your followers help you grow, but rarely share in the financial value they help create.',
      'Everyone contributes. Not everyone gets a split.',
      "We believe it's time to change that.",
    ])
    expect('eyebrow' in c.why).toBe(false)
  })

  // Final website brief (founder-approved Nov 29): every line below is pinned verbatim.
  it('WHO: one unified audience, the six approved pain points and the closing statement (final brief section 4)', () => {
    expect([c.who.eyebrow, c.who.headline, c.who.intro]).toEqual([
      "WHO WE'RE BUILDING FOR",
      "Your value shouldn't be determined by an algorithm.",
      'You have knowledge to share, people to inspire, a community to build or a message that deserves to be heard. But the platforms you rely on can make it difficult to turn that value into something more.',
    ])
    expect(c.who.painPoints.map((p) => [p.title, p.body])).toEqual([
      [
        "You've built a following you struggle to reach.",
        'You worked hard to earn their trust. Yet every time you post, you have to fight for the attention of people who already chose to follow you.',
      ],
      [
        'You create valuable content that goes unnoticed.',
        'You know your content can make a difference, but getting it in front of the right people often feels like a game of chance.',
      ],
      [
        "You've grown an audience, but not a business.",
        "Your followers are increasing. Your views are growing. But your income doesn't reflect the time, effort and value you put into creating content.",
      ],
      [
        'You want to turn your passion into a profession.',
        'You would love to dedicate more time to what you do best, but unpredictable income makes it difficult to plan your future or take that next step.',
      ],
      [
        'You help others succeed, but your contributions go unrewarded.',
        'You watch, comment, share and introduce people to creators you believe in. You help build their communities, yet rarely share in the financial value you help create.',
      ],
      [
        'You want more from social media than endless scrolling.',
        'You want to discover content that enriches your life, connect with people who share your interests and be part of something meaningful.',
      ],
    ])
    expect(c.who.closing).toEqual(['Social media should help you build the life you want, not just keep you on the platform.', "That's why we're building Splitpost."])
    // No separate creator and supporter cards any more (G2).
    expect('groups' in c.who).toBe(false)
  })

  it('WHERE: A BETTER FUTURE, the four aspirations, the closing statement and the retained vision disclosure (section 5)', () => {
    expect([c.where.eyebrow, c.where.headline, c.where.intro]).toEqual([
      'A BETTER FUTURE',
      'Imagine what you could build if social media worked for you.',
      'A world where your creativity opens doors, your connections create opportunities, and the value you bring to others creates value for you too.',
    ])
    expect(c.where.aspirations.map((a) => [a.title, a.body])).toEqual([
      ['Build a community, not just a following.', 'Stay connected to the people who believe in you, value what you share and want to see you succeed.'],
      [
        'Turn your passion into a profession.',
        'Work towards building a sustainable business around what you love, instead of depending on the hope that your next post goes viral.',
      ],
      ['Make your time online more meaningful.', 'Discover ideas that inspire you, learn from people you trust and build relationships that enrich your life.'],
      ['Grow together. Benefit together.', 'Help others succeed and have an opportunity to share in the financial value you help create.'],
    ])
    expect(c.where.closing).toEqual([
      "Your success shouldn't have to come at someone else's expense.",
      'We believe the future of social media is one where the more value we create for one another, the more opportunities we have to grow together.',
      "That's the future we're building with Splitpost.",
    ])
    expect(c.where.disclosure).toBe('This is our long-term vision, not a promise of income during the pilot.')
  })

  it('USE CASES (BR-004): the three launch categories in the approved words (section 6)', () => {
    expect([c.useCases.headline, c.useCases.intro]).toEqual([
      "Whatever your passion, there's value in sharing it.",
      "Discover what's possible when people connect around the things that matter to them.",
    ])
    expect(c.useCases.cases.map((u) => [u.category, u.body])).toEqual([
      [
        'Faith & Spirituality',
        "Imagine sharing a message that transforms someone's life, building a community around your faith and having the opportunity to dedicate more time to your calling.",
      ],
      [
        'Personal Development',
        'Imagine turning your experiences and knowledge into content that helps others grow, while building a community that supports your own growth.',
      ],
      [
        'Business & Entrepreneurship',
        "Imagine sharing what you've learned, helping others achieve their business goals and building new opportunities around your expertise.",
      ],
    ])
    expect(c.useCases.closing).toEqual([
      'You can be the person who inspires others, the person being inspired, or both.',
      'Every meaningful connection is an opportunity to create value together.',
    ])
  })

  it('HOW: five principles with the approved problem, help and promise lines, a different screen each, and the Earn disclosure (section 7)', () => {
    expect([c.how.eyebrow, c.how.headline, c.how.intro, c.how.problemLabel, c.how.answerLabel]).toEqual([
      'HOW SPLITPOST WORKS',
      'A better experience. By design.',
      "We've reimagined the social media experience around five simple principles that help you find your people, build meaningful connections, create value and share in the success you help build.",
      'The problem',
      'How Splitpost helps',
    ])
    expect(c.how.steps.map((s) => [`${s.number} — ${s.label}`, s.title, s.problem, ...s.body, s.tagline])).toEqual([
      [
        '01 — DISCOVER',
        'Find your people. Be found by yours.',
        'Valuable content often goes unnoticed, while people struggle to find content that genuinely enriches their lives.',
        'Discover content, creators and communities based on what genuinely interests you. Share what you know and become discoverable to people looking for the value you offer.',
        'Less searching. More meaningful discoveries.',
      ],
      [
        '02 — CONNECT',
        "Build connections you don't have to fight to keep.",
        "You've worked hard to build a following, but an algorithm determines whether those people see your content.",
        "Following someone should mean something. Splitpost makes eligible posts available in followers' Home feeds and lets you prioritize the people who matter most by adding them to your Clique.",
        "Stop fighting to reach the people you've already connected with.",
      ],
      [
        '03 — CREATE',
        'Build something more than a following.',
        "More followers and more views don't necessarily translate into a sustainable business.",
        'Share your knowledge, creativity and experiences through text, photos and videos. Understand how your content performs, how your community grows and how your efforts contribute towards qualifying for a share of eligible revenue.',
        'Create with purpose. Grow with insight.',
      ],
      [
        '04 — CONTRIBUTE',
        'Your support is worth more than a like.',
        'You help creators grow, reach new audiences and build communities, but your contributions often go unrecognized.',
        "Meaningful engagement, sharing and genuine referrals help others grow. Splitpost recognizes eligible contributions through Connection Points, helping you see the difference you're making and your progress towards qualification.",
        'Make a difference. See the difference you make.',
      ],
      [
        '05 — EARN',
        'Get a split of the value you help create.',
        'Creators and their communities generate financial value together, but not everyone has an opportunity to benefit from it.',
        'Splitpost is designed to share eligible content-associated advertising revenue with qualified creators and supporters. Track your progress, understand your qualification goals and see your simulated share through My Split during the pilot.',
        'When we create value together, we should have an opportunity to benefit together.',
      ],
    ])
    expect(new Set(c.how.steps.map((s) => s.screen)).size).toBe(5)
    const earn = c.how.steps.find((s) => s.id === 'earn')!
    expect('note' in earn && earn.note).toBe(
      'During the pilot, all earnings are simulated. Connection Points are not money and have no cash value. Future financial rewards are subject to eligibility, qualification and applicable programme rules.',
    )
    // D9: the at-a-glance lines are the app's welcome-post principles, word for word.
    expect(c.how.steps.map((s) => s.principle)).toEqual([
      'Find valuable content and people who share your interests.',
      'Build meaningful relationships through following and your Clique.',
      'Share your knowledge, creativity and experiences.',
      'Help others grow through meaningful engagement, sharing and genuine referrals.',
      'Understand how eligible contributions, qualification, review and rewards allocation work together.',
    ])
    expect(c.how.screenLabel).toMatch(/illustrative sample people and data\. Amounts are simulated\./)
  })

  it('ONE ACCOUNT and INVITATION: the approved copy, with no business proposition (sections 8 and 9)', () => {
    expect([c.account.eyebrow, c.account.headline, ...c.account.body, ...c.account.closing]).toEqual([
      'One account. One journey.',
      "You don't have to choose a side.",
      "You can create content that inspires others, discover people who inspire you, build your own community and contribute to someone else's.",
      "With Splitpost, you aren't limited to being a creator or a supporter. You have the freedom to be both.",
      'One account. One identity. One journey.',
      'Multiple ways to create value and earn a split.',
    ])
    expect(c.account.principles).toEqual(['Discover', 'Connect', 'Create', 'Contribute', 'Earn'])
    expect([c.invitation.eyebrow, c.invitation.headline, ...c.invitation.body, c.invitation.cta, c.invitation.tagline]).toEqual([
      'BE PART OF SOMETHING DIFFERENT',
      'The future of social media should benefit all of us.',
      "We're building a world where creativity is valued, connections matter and the people who contribute to the success of content have an opportunity to benefit from it.",
      "But we can't build that future alone.",
      'Join our founding community and help shape a social media experience that works better for all of us.',
      'Join the Waitlist',
      'Early access. One account. A new way to grow together.',
    ])
    expect(c.invitation.signOff).toBe('Muyiwa Omosa, Founder of Splitpost')
    expect(c.invitation.disclosure).toBe(
      'Invitation-only pilot for adults 18+. All earnings are simulated. No cash is paid during the pilot, and future earnings are not guaranteed.',
    )
    expect(allHomepageText(c.account).concat(allHomepageText(c.invitation)).join(' ')).not.toMatch(/business|advertis/i)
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
    // The checker still flags each locked sentence: the exception is recorded, never hidden by loosening a rule.
    expect(findings).toEqual(FOUNDER_LOCKED_EXCEPTIONS.map((e) => ({ rule: 'revenue sharing described as existing today', sentence: e.sentence })))
    expect(allHomepageText().flatMap((t) => findMisleadingClaims(withoutLockedExceptions(t)))).toEqual([])
  })

  it('lists exactly the founder-locked exceptions, each word for word on the page, pending counsel review', () => {
    const earn = c.how.steps.find((s) => s.id === 'earn')!
    const create = c.how.steps.find((s) => s.id === 'create')!
    expect(FOUNDER_LOCKED_EXCEPTIONS.map((e) => e.sentence)).toEqual([
      c.why.body[0].split('it. ')[1],
      create.body[0].split('videos. ')[1],
      earn.body[0].split(' Track')[0],
    ])
    for (const e of FOUNDER_LOCKED_EXCEPTIONS) expect(e.approved).toMatch(/counsel review pending/)
  })

  it('never publishes the provisional allocation, a currency amount or a statistic (outside the founder-locked sentence)', () => {
    const all = allHomepageText()
    expect(all.some((t) => mentionsProvisionalAllocation(t))).toBe(false)
    const text = withoutLockedExceptions(all.join(' '))
    expect(text).not.toMatch(/[$€£¥]|\d+(\.\d+)?\s?%|per ?cent|million|billion/i)
  })

  it('names no advertiser proposition anywhere on the page (amendment)', () => {
    expect(allHomepageText().join(' ')).not.toMatch(/for advertisers|for businesses|reach the right people|customers, not just clicks/i)
  })

  it('uses the new brand only', () => {
    const text = allHomepageText().join(' ')
    expect(text).not.toMatch(/crevant/i)
    expect(text).toMatch(/Splitpost/)
  })
})
