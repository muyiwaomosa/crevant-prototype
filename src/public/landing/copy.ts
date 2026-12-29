// The Splitpost homepage copy, in one place. Section components and tests
// both read from here, so the words on the page are exactly these.
//
// Rebuild of Dec 29 (founder-approved draft, "Ready to build"), following
// the framework Hook, Why, Who, Where, How, with soft bridge lines between
// the sections:
//   HOOK    Content creation feels like a job. It's time it paid like one.
//   WHY     You work like a professional. You're paid like it's a hobby.
//           Three beats: the algorithm, the pyramid, reactions.
//   WHO     For people with something worth sharing.
//   WHERE   Create with a plan, not a guess. (the 50:50 vision)
//   HOW     Simple, fair, predictable.
//   JOIN    the invitation and the pilot disclosures
// Creators only: the site no longer describes supporters or fans sharing in
// revenue (founder direction, Dec 29). The words are the founder's, with
// straight apostrophes ('). Do not rewrite them without the founder's
// approval: where a sentence meets a legal safeguard, it is listed in
// FOUNDER_LOCKED_EXCEPTIONS below and flagged, never silently reworded.
//
// Founder decisions recorded with this copy (Dec 29, docs/design/website/DECISIONS.md):
//  * 50:50 between creators and Splitpost replaces the provisional
//    allocation as the public long-term vision. It is always described as
//    a plan, never as something paid today;
//  * the pyramid line reads "it works like a pyramid scheme";
//  * section 3 shows illustrative view counts, and coins instead of amounts.

import { DISCLOSURES } from './claims'

export type CopyStatus = 'final' | 'approved-in-principle' | 'proposed'

export const HOMEPAGE_COPY = {
  hero: {
    status: 'final' as CopyStatus,
    headline: "Content creation feels like a job. It's time it paid like one.",
    headlineLines: ['Content creation feels like a job.', "It's time it paid like one."],
    body: [
      'You create the photos and videos that keep platforms full. Splitpost is the creator first social network where your followers see your work, the original always gets credit, and you get a split of what you help earn.',
    ],
    primaryCta: 'Join the Waitlist',
    secondaryCta: 'Discover Splitpost',
    smallPrint: 'Invitation-only pilot for adults 18+. All pilot earnings are simulated. Earnings are not guaranteed.',
    /** The two labels beside the hero screen. */
    badges: [
      { id: 'split', title: 'Split 50:50', body: 'Amara and Marcus share what it earns' },
      { id: 'credit', title: "Amara's original, credited", body: 'Every reaction plays with it' },
    ],
    /** The brand line, used in the footer. */
    tagline: 'Every Post. A Better Split.',
  },

  /** The bridge lines that hand one section to the next. */
  bridges: {
    hero: { line: 'You already do the work.', sub: "So why does it still feel like you're doing it for free?" },
    why: { line: 'We built Splitpost for the people who make it all happen.', sub: "Maybe that's you." },
    who: { line: 'Now imagine if it actually worked for you.' },
    where: { line: "Here's how we make it real." },
    how: { line: 'Be one of the first creators to get your split.' },
  },

  why: {
    status: 'final' as CopyStatus,
    eyebrow: 'The problem',
    headline: "You work like a professional. You're paid like it's a hobby.",
    headlineLines: ['You work like a professional.', "You're paid like it's a hobby."],
    intro:
      "Hours of filming, editing and posting. Replying to every comment. Building an audience from nothing and showing up for them every single week. That's a job. But on today's platforms it pays like a hobby, if it pays at all.",
    notYourFault: "It isn't your fault. The system was built this way.",
    beats: [
      {
        id: 'algorithm',
        number: 'ONE',
        title: 'You earned your followers. An algorithm decides if they see you.',
        body: [
          "Every follower took work. Then an algorithm you can't see decides how many of them get your next post: thousands one week, a handful the next.",
          "Your reach swings, so your income swings. You can't plan on it, you can't quit for it, you can't build a business on it.",
        ],
        punch: "That's why it stays a side hustle. Not because you aren't good enough, but because it isn't predictable.",
      },
      {
        id: 'pyramid',
        number: 'TWO',
        title: 'The platform gets rich. A few creators get paid. Everyone else works for free.',
        body: [
          'Every platform is built on creators. Your videos keep people scrolling. Your audience keeps advertisers paying.',
          'The platform keeps the money. A handful of creators at the very top get a cut. Millions more give their work away, told that if they just keep posting, they could be next.',
        ],
        punch: "That isn't a creator economy. It works like a pyramid scheme, and the creators at the bottom are holding the whole thing up.",
      },
      {
        id: 'reactions',
        number: 'THREE',
        title: 'And now someone else can take your spotlight.',
        body: ['Someone reacts to your video, and their reaction is the one that takes off. Your idea, your effort, your moment. Their views.'],
        punch: "The person who made it gets nothing. That isn't fair, and it's happening more every day.",
      },
    ],
    /** The illustrations' only words. */
    chart: { followers: 'Followers', followersValue: 'Always growing', seen: 'Who saw it', seenValue: "Anyone's guess", note: 'An illustration, not measured data.' },
    pyramid: { top: 'The platform', middle: 'A few creators', bottom: 'Everyone else: doing the work for free' },
    reactions: {
      original: { label: 'The original', views: '2.1K views', earned: 'Earns nothing' },
      reaction: { label: 'The reaction', views: '1.4M views', earned: 'Takes the earnings' },
      arrow: 'Reacted to',
      note: "How it plays out on today's platforms. Illustrative figures, not real data.",
    },
    verdict: { headline: 'Creators make platforms successful.', body: "It's time platforms shared that success with them." },
  },

  who: {
    status: 'final' as CopyStatus,
    eyebrow: "Who it's for",
    headline: 'For people with something worth sharing.',
    intro: 'Whether you lead, teach, perform, cook or build, you deserve to know your work will be seen, credited and paid.',
    cards: [
      {
        id: 'leaders',
        tag: 'Teachers and leaders',
        body: 'You show up for your people every week. They asked for it, and the algorithm still decides if they see it.',
      },
      { id: 'full-time', tag: 'Creators going full time', body: "You've built an audience that trusts you, but not an income you can plan on. Yet." },
      { id: 'originals', tag: 'Original creators', body: 'Your work gets reacted to and reshared. You should get credit, and a split, every time.' },
    ],
  },

  where: {
    status: 'final' as CopyStatus,
    eyebrow: "Where we're going",
    headline: 'Create with a plan, not a guess.',
    intro: 'A place where growth means something, credit goes to the creator, and creators share in what their work earns.',
    promises: [
      { id: 'seen', title: 'Your followers see you', body: 'More followers means more people who get your next post. Growth you can count on.' },
      { id: 'credit', title: 'Originals get credit', body: 'Every reaction keeps your post attached, and what it earns is split 50:50 with you.' },
      { id: 'share', title: 'You share the success', body: 'The platform grows because you bring the audience. So you get a split.' },
    ],
    belief: 'We believe creators deserve a split from the platform they help make successful.',
    ratio: '50:50',
    vision: "Our long-term plan: when Splitpost earns from your content, we'll split it 50:50 with you.",
    disclosure: 'This is our long-term vision. During the pilot, all earnings are simulated. Connection Points are not money and have no cash value. No payouts take place during the pilot.',
    coin: { left: 'Creators', right: 'Splitpost' },
  },

  how: {
    status: 'final' as CopyStatus,
    eyebrow: 'How it works',
    headline: 'Simple, fair, predictable.',
    steps: [
      {
        id: 'seen',
        number: '1',
        title: 'Your followers see you',
        body: 'Home shows the people you follow, newest first, with no engagement ranking. Your Clique sees your new posts at the top.',
        picture: 'screenHome',
      },
      {
        id: 'credit',
        number: '2',
        title: 'Reactions credit you',
        body: 'Every reaction plays beside the original, and what it earns splits 50:50 between the reactor and the creator.',
        picture: 'screenReaction',
      },
      {
        id: 'insights',
        number: '3',
        title: 'You know what works',
        body: 'Insights show what each post does against the weeks before, so your numbers turn into a plan.',
        picture: 'screenInsights',
      },
      {
        id: 'split',
        number: '4',
        title: 'You get your split',
        body: "My Split shows what your work has earned. In the pilot it's tracked in Connection Points, which are simulated and have no cash value.",
        picture: 'screenSplit',
      },
    ],
    reach: "Followers still choose when they open the app, so we can't promise every follower sees every post. We do promise no algorithm hides you from them.",
    /** Under the product screens. */
    screenLabel: 'The Splitpost app, with illustrative sample people and data. Amounts are simulated.',
  },

  /** The invitation and the primary call to action, with the pilot disclosures right under it. */
  invitation: {
    status: 'final' as CopyStatus,
    headline: "Content creation feels like a job. It's time it paid like one.",
    body: ['Join the waitlist for the invitation-only pilot.'],
    cta: 'Join the Waitlist',
    disclosure: 'Invitation-only pilot for adults 18+. All earnings are simulated. No cash is paid during the pilot, and future earnings are not guaranteed.',
    signOff: 'Muyiwa Omosa, Founder of Splitpost',
  },

  /**
   * The pilot disclosures (BRD-10): the founder's list, then the earlier
   * approved disclosures that still apply. Shown inside the invitation, just
   * under the call to action, and on /join, word for word.
   */
  pilot: {
    status: 'final' as CopyStatus,
    listTitle: 'What you should know',
    details: [
      'The initial pilot is invitation-only and available to adults aged 18 and over.',
      'All pilot earnings and financial rewards are simulated.',
      'Connection Points recognize your contributions. They are not money and have no cash value.',
      'No cash payments or payouts will take place during the pilot.',
      'Future financial rewards are subject to eligibility, verification and applicable legal and financial requirements.',
      'Features and experiences are being tested and may evolve.',
      'Earnings are not guaranteed.',
      // Earlier approved disclosures that still apply (retained, SP-BRAND-002 section 7).
      DISCLOSURES.invitationOnly,
      DISCLOSURES.cpNotMoney,
      DISCLOSURES.noGuarantee,
      DISCLOSURES.creatorSupportTest,
      DISCLOSURES.adsAndRevenueTested,
      DISCLOSURES.pilotStart,
    ],
  },

  /** The /join page (final website brief, Nov 29). Founder-approved wording, verbatim. */
  join: {
    status: 'final' as CopyStatus,
    headline: 'Be part of the beginning.',
    body: [
      'Splitpost is bringing together people who believe social media can be more than a place to post, scroll and chase views.',
      'A place to discover what matters, build meaningful connections, share what you love and contribute to the success of others.',
      'Join our waitlist for an opportunity to experience Splitpost early and help shape what it becomes.',
    ],
    cta: 'Join the Waitlist',
    nextTitle: 'What happens next?',
    next: "Verify your email address. We'll contact you if you're selected to participate in the pilot as we gradually welcome members into the Splitpost community.",
    disclosure: 'Participation in the pilot is invitation-only. All pilot earnings are simulated, and Connection Points have no cash value.',
  },

  /** The waitlist confirmation states (final website brief, Nov 29). Founder-approved wording, verbatim. */
  confirmation: {
    status: 'final' as CopyStatus,
    /** After submitting the form (the server accepted the sign up; the email is not verified yet). */
    submitted: {
      title: 'One more step.',
      body: [
        'Thank you for taking the first step towards a different kind of social media experience.',
        'Check your inbox and verify your email address to complete your waitlist registration.',
        'We look forward to building something meaningful together.',
      ],
    },
    /** Only after the server has confirmed the verification. */
    verified: {
      title: "You're on the list!",
      body: [
        "You're now part of the growing community of people who believe social media can work differently.",
        "We'll be in touch if you're selected for early access.",
      ],
      signature: "Don't just post. Get your split.",
    },
  },

  peopleNote:
    'Photos of people on this page are AI-generated images of fictional people, not Splitpost members. App screens use illustrative sample people and data.',
} as const

/**
 * Founder-approved sentences that a safeguard check flags, kept word for
 * word and listed here instead of being reworded (see the note at the top
 * of this file). Each is excluded from the named checks only, by exact
 * match; every other sentence still goes through every check. Each needs
 * counsel's sign-off before publication.
 *
 * Dec 29 rebuild, WHY beat two (the pyramid). Both describe how other
 * platforms pay creators today, and offer nothing to anyone:
 *   "get paid" trips the money-promise check and the banned phrase list;
 *   "millions" trips the no-statistics check. The figure is a description of
 *   the creator market, not a Splitpost number; counsel to confirm.
 */
export const FOUNDER_LOCKED_EXCEPTIONS: ReadonlyArray<{ sentence: string; checks: readonly string[]; approved: string }> = [
  {
    sentence: 'A few creators get paid.',
    checks: ['a promise of money, pay or income', 'banned phrase: get paid'],
    approved: 'Founder, Dec 29 (website rebuild, WHY beat two, verbatim); describes other platforms today; counsel review pending',
  },
  {
    sentence: 'Millions more give their work away, told that if they just keep posting, they could be next.',
    checks: ['no statistics'],
    approved: 'Founder, Dec 29 (website rebuild, WHY beat two, verbatim); describes the creator market, not a Splitpost figure; counsel review pending',
  },
]

/** Text with the founder-locked exception sentences removed, for the checks they are excepted from. */
export function withoutLockedExceptions(text: string): string {
  return FOUNDER_LOCKED_EXCEPTIONS.reduce((t, e) => t.split(e.sentence).join(' '), text)
}

/** Every visitor-facing string in the homepage copy, for the claim checks. */
export function allHomepageText(copy: unknown = HOMEPAGE_COPY): string[] {
  if (typeof copy === 'string') return [copy]
  if (Array.isArray(copy)) return copy.flatMap((c) => allHomepageText(c))
  if (copy && typeof copy === 'object') {
    return Object.entries(copy)
      .filter(([k]) => !['status', 'screen', 'id'].includes(k))
      .flatMap(([, v]) => allHomepageText(v))
  }
  return []
}
