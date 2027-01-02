// The Splitpost homepage copy, in one place. Section components and tests
// both read from here, so the words on the page are exactly these.
//
// Rebuild of Jan 2, 2027 (founder's copy, supplied for this page), on the
// same framework: Hook, Why, Who, Where, How, then Creator Protection and
// the invitation. The message: content creation can be a career people can
// plan for; what Splitpost stands against is unpredictability.
//
// The words are the founder's, with straight apostrophes ('). Do not rewrite
// them without the founder's approval: where a sentence meets a safeguard, it
// is listed in FOUNDER_LOCKED_EXCEPTIONS below and flagged, never silently
// reworded. Kept from before, because they still apply: the followers' choice
// line under How, the app screen label, the pilot disclosures and the sign-off.
//
// Standing decisions (docs/design/website/DECISIONS.md):
//  * 50:50 between creators and Splitpost is always the long-term vision,
//    never something paid today;
//  * members and supporters are the foundation of a creator's income, and the
//    ad split is the supplement: never lead with the split;
//  * memberships are always marked Planned;
//  * illustrations show no amounts, and view counts are labelled illustrative.

import { DISCLOSURES } from './claims'

export type CopyStatus = 'final' | 'approved-in-principle' | 'proposed'

export const HOMEPAGE_COPY = {
  hero: {
    status: 'final' as CopyStatus,
    headline: 'Tired of posting and hoping?',
    headlineLines: ['Tired of posting', 'and hoping?'],
    /** The founder's words (Jan 2, 2027). */
    lead: "You shouldn't have to go viral to make a living.",
    promise: 'Splitpost is building a more predictable way to reach your followers, earn from your content and go full-time.',
    primaryCta: 'Join the Waitlist',
    secondaryCta: 'Discover Splitpost',
    smallPrint: 'Invitation-only pilot for adults 18+. Pilot earnings are simulated. No payouts or guaranteed earnings.',
    /** The label beside the hero screen. */
    badge: { title: "Amara's original, credited", body: 'Every reaction plays with it' },
    /** The brand line, used in the footer. */
    tagline: 'Every Post. A Better Split.',
  },

  why: {
    status: 'final' as CopyStatus,
    eyebrow: 'Why Splitpost',
    headline: "You show up consistently. The results don't.",
    headlineLines: ['You show up consistently.', "The results don't."],
    intro: [
      'You spend hours researching, filming, editing, publishing and engaging with your audience.',
      "You do everything you're told to do.",
    ],
    guessing: "And somehow, you're still left guessing.",
    beats: [
      {
        id: 'reach',
        number: '01',
        title: "You built an audience you can't consistently reach.",
        body: [
          'Thousands of people chose to follow you because they wanted to see more of your work.',
          "Yet every time you publish, you're hoping an algorithm decides to show it to them.",
        ],
        punch: 'Why should you have to win back your audience every time you post?',
      },
      {
        id: 'income',
        number: '02',
        title: "You earn an income you can't plan around.",
        body: ["One month, your content takes off. The next month, you're wondering what went wrong.", "Your bills are predictable. Your earnings aren't."],
        punch: 'How do you leave a steady job for an unsteady income?',
      },
      {
        id: 'protection',
        number: '03',
        title: "You could lose what you've spent years building.",
        body: [
          "A post gets taken down. Your account gets restricted. You're told you've violated a guideline, but you're struggling to understand what you did wrong.",
          "Suddenly, the business you've spent years building feels incredibly fragile.",
        ],
        punch: "How do you build a career when you're unsure what could put it at risk?",
      },
      {
        id: 'originality',
        number: '04',
        title: "Your original work can become someone else's opportunity.",
        body: [
          'You spend days creating something meaningful.',
          'Someone reacts to it in minutes, reaches a larger audience and gets the attention you hoped your work would receive.',
        ],
        punch: "Shouldn't the value of your creativity follow you?",
      },
    ],
    /** The illustrations' only words. */
    chart: { followers: 'Followers', followersValue: 'Always growing', seen: 'Who saw it', seenValue: "Anyone's guess", note: 'An illustration, not measured data.' },
    income: { bills: 'Your bills', billsValue: 'Same every month', earnings: 'Your earnings', earningsValue: "Anyone's guess" },
    takedown: { title: 'Your post was removed', reason: 'It went against our guidelines.', question: 'But which one?' },
    reactions: {
      original: { label: 'The original', views: '2.1K views', earned: 'Days of work' },
      reaction: { label: 'The reaction', views: '1.4M views', earned: 'All the attention' },
      arrow: 'Reacted to',
      note: "How it plays out on today's platforms. Illustrative figures, not real data.",
    },
    verdict: { body: "You've been told that consistency is the key to success.", headline: 'We believe the platform should be consistent too.' },
  },

  who: {
    status: 'final' as CopyStatus,
    eyebrow: "Who it's for",
    headline: 'We built Splitpost for you.',
    cards: [
      { id: 'quit', title: 'For the creator who wants to quit their job.', body: "You know what you'd love to do with your life. You just need to know you can make a living doing it." },
      {
        id: 'algorithms',
        title: "For the creator who's tired of chasing algorithms.",
        body: 'You want to spend more time creating meaningful content and less time trying to figure out what the platform wants today.',
      },
      {
        id: 'audience',
        title: "For the creator who's built an audience but struggles to reach it.",
        body: 'People have already chosen to follow you. You want the opportunity to consistently show up for them.',
      },
      {
        id: 'losing',
        title: "For the creator who's afraid of losing everything.",
        body: "You've invested too much time, energy and creativity to be left in the dark when something goes wrong.",
      },
      {
        id: 'inspires',
        title: 'For the creator whose work inspires everyone else.',
        body: 'Your ideas start conversations, inspire reactions and create value. You deserve recognition for the part you play.',
      },
      {
        id: 'stuck',
        title: "For the creator who's doing everything right but still feels stuck.",
        body: "You're willing to put in the work. You just want to know that what you're building today can contribute to a better tomorrow.",
      },
    ],
  },

  where: {
    status: 'final' as CopyStatus,
    eyebrow: "Where we're going",
    headline: "Imagine knowing when you're ready to go full-time.",
    intro:
      "Imagine waking up on the first day of the month with a clearer understanding of what you've built, what you could earn and what it will take to reach your next goal.",
    lead: 'Imagine a platform where...',
    promises: [
      { id: 'reach', title: 'Your audience is within reach.', body: 'The people who choose to follow you can find your latest work in their feed, in the order you publish it.' },
      { id: 'credit', title: 'Your creativity keeps its credit.', body: 'When your ideas inspire reactions, your original work stays connected to the conversation.' },
      { id: 'fair', title: 'Your work is treated fairly.', body: 'You know the rules. You understand moderation decisions. And when something goes wrong, you have a way to challenge it.' },
      { id: 'growth', title: 'Your growth makes sense.', body: "You understand what's working, who's coming back and what you need to do next." },
    ],
    /** Members and supporters first, the ad split on top (founder direction, Jan 2, 2027). */
    income: {
      headline: 'Built on your members. Topped up by ads.',
      foundation: {
        label: 'The foundation',
        title: 'Your income has a foundation.',
        body: 'People who value your work can support you through recurring memberships, giving you a clearer picture of your potential monthly income.',
        punch: "That's the part you can plan around.",
      },
      extra: {
        label: 'On top',
        title: 'Your success is shared.',
        vision: 'Our long-term vision is to share eligible advertising revenue generated by your content equally with you.',
        ratioLines: ['50% for creators.', '50% for Splitpost.'],
        punch: 'It adds to what your members and supporters give. It never has to carry you.',
      },
      /** The founder's words (Jan 2, 2027). PAY and SAY stay in capitals. */
      goal: 'Our goal is to help generate sustainable PAY for content creators who have something valuable to SAY.',
      belief: 'Because the people who help build a successful platform deserve to share in its success.',
      chart: { members: 'Members and supporters', membersValue: 'The foundation', ads: 'Ad split', adsValue: 'On top', note: 'An illustration of the idea, not a forecast.' },
    },
    disclosure: 'Memberships and revenue sharing describe our long-term vision. During the pilot, earnings are simulated. Connection Points have no cash value.',
  },

  how: {
    status: 'final' as CopyStatus,
    eyebrow: 'How it works',
    headline: 'Making content creation more predictable.',
    intro: "Here's how we're building an experience you can plan around.",
    planned: 'Planned',
    steps: [
      {
        id: 'reach',
        number: '01',
        title: 'Reach the people who follow you.',
        feature: 'A chronological Home feed.',
        body: ["When you publish, your eligible posts appear in your followers' Home feeds, newest first.", "Your post doesn't need to go viral to earn its place there."],
      },
      {
        id: 'discover',
        number: '02',
        title: 'Get discovered by the right people.',
        feature: 'Interest-based discovery.',
        body: ['Splitpost helps introduce your content to people interested in what you create, giving you opportunities to build meaningful connections.'],
      },
      {
        id: 'memberships',
        number: '03',
        title: 'Build recurring income.',
        feature: 'Creator memberships.',
        planned: true,
        body: ['Give your audience the opportunity to support your work every month.', 'Build towards an income goal you can measure, one member at a time.'],
      },
      {
        id: 'credit',
        number: '04',
        title: 'Get credit when your work travels.',
        feature: 'Connected reactions.',
        body: ['When someone reacts to your content, your original post remains attached, helping people discover the creator behind the idea.'],
      },
      {
        id: 'insights',
        number: '05',
        title: "Understand what's working.",
        feature: 'Creator Insights.',
        body: ['See how your content performs over time and use what you learn to make better decisions about what to create next.'],
      },
      {
        id: 'moderation',
        number: '06',
        title: 'Know where you stand.',
        feature: 'Transparent moderation.',
        body: [
          'If your content is removed for a community guideline violation, you receive an explanation and can appeal eligible decisions.',
          'You deserve to understand decisions that affect your work.',
        ],
      },
      {
        id: 'split',
        number: '07',
        title: 'Share in the value you create.',
        feature: 'My Split.',
        body: ['Track your contributions and simulated rewards during the pilot as we build towards our long-term revenue-sharing model.', "It's designed to add to what your members give, not replace it."],
      },
    ],
    /** The drawn examples' only words (steps with no app screen). */
    art: {
      discover: { title: 'Picked for your interests', topics: ['Cooking', 'Music', 'Comedy', 'Fitness', 'Travel', 'Crafts'] },
      memberships: { title: 'Your goal', line: 'One member at a time' },
      moderation: { title: 'Your post was removed', reason: 'Reason: spam or scam', action: 'Appeal this decision' },
    },
    reach: "Followers still choose when they open the app, so we can't promise every follower sees every post. We do promise no algorithm hides you from them.",
    /** Under the product screens. */
    screenLabel: 'The Splitpost app, with illustrative sample people and data. Amounts are simulated.',
  },

  /** Creator protection (Jan 2, 2027): what Community Standards and the app's notices and appeals already do. */
  protection: {
    status: 'final' as CopyStatus,
    eyebrow: 'Creator protection',
    headline: "You've spent years building this. We take that seriously.",
    headlineLines: ["You've spent years building this.", 'We take that seriously.'],
    body: [
      'Your account represents more than a collection of posts.',
      "It represents hours of work, relationships you've built, people you've helped and a future you're working towards.",
      'We believe protecting our community and treating creators fairly go hand in hand.',
    ],
    commitments: [
      { id: 'rules', title: 'Clear rules.', body: "Know what's expected of you." },
      { id: 'reasons', title: 'Clear reasons.', body: 'Understand why action was taken against your content.' },
      { id: 'appeal', title: 'A right to appeal.', body: 'Ask us to review a decision you believe we got wrong.' },
      { id: 'accountability', title: 'Accountability.', body: 'When a decision is overturned, we put things right.' },
    ],
    closing: 'Because a platform that expects creators to be accountable should be accountable too.',
    cta: 'Read Our Community Standards',
  },

  /** The invitation and the primary call to action, with the pilot disclosures right under it. */
  invitation: {
    status: 'final' as CopyStatus,
    headline: 'What would you create if you could do it full-time?',
    ideas: ['More videos?', 'A new show?', 'A community?', "The content you've been putting off because your day job takes everything out of you?"],
    body: ["We're building Splitpost for the people who have an answer to that question.", 'Join us and help shape a more predictable future for creators.'],
    cta: 'Join the Waitlist',
    first: 'Be among the first creators to experience Splitpost.',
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
 * match; every other sentence still goes through every check.
 */
export const FOUNDER_LOCKED_EXCEPTIONS: ReadonlyArray<{ sentence: string; checks: readonly string[]; approved: string }> = [
  {
    sentence: "You shouldn't have to go viral to make a living.",
    checks: ['banned phrase: go viral'],
    approved: 'Founder, Jan 2, 2027 (website copy, HOOK, verbatim); says the opposite of the banned promise',
  },
  {
    sentence: "You earn an income you can't plan around.",
    checks: ['a promise of money, pay or income'],
    approved: "Founder, Jan 2, 2027 (website copy, WHY beat two, verbatim); describes a creator's income on other platforms today",
  },
  {
    sentence: '50% for creators.',
    checks: ['no statistics'],
    approved: 'Founder, Jan 2, 2027 (website copy, WHERE, verbatim); the long-term 50:50 vision of Dec 29, with its disclosure under it',
  },
  {
    sentence: '50% for Splitpost.',
    checks: ['no statistics'],
    approved: 'Founder, Jan 2, 2027 (website copy, WHERE, verbatim); the long-term 50:50 vision of Dec 29, with its disclosure under it',
  },
  {
    sentence: "Your post doesn't need to go viral to earn its place there.",
    checks: ['banned phrase: go viral'],
    approved: 'Founder, Jan 2, 2027 (website copy, HOW step one, verbatim); says the opposite of the banned promise, about a place in the Home feed',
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
