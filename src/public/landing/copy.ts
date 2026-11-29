// The Splitpost homepage copy, in one place. Section components and tests
// both read from here, so the words on the page are exactly these.
//
// Final website brief (founder-approved Nov 29), following the influence
// framework Hook, Why, Who, Where, How, Invitation:
//   HOOK         Don't just post. Get your split. (SP-BRAND-002, retained)
//   WHY          You do the work. Who gets the reward? (BR-001, locked verbatim Nov 28)
//   WHO          Your value shouldn't be determined by an algorithm.
//   WHERE        Imagine what you could build if social media worked for you.
//   USE CASES    Whatever your passion, there's value in sharing it. (BR-004)
//   HOW          A better experience. By design. (resolves BR-005)
//   ONE ACCOUNT  You don't have to choose a side.
//   INVITATION   The future of social media should benefit all of us. (with the pilot disclosures)
// The words are the founder's, verbatim, with straight apostrophes ('),
// as written in the brief. Do not rewrite them without the founder's
// approval: where a sentence meets a legal safeguard, it is listed in
// FOUNDER_LOCKED_EXCEPTIONS below and flagged, never silently reworded.

import { DISCLOSURES } from './claims'

export type CopyStatus = 'final' | 'approved-in-principle' | 'proposed'

export const HOMEPAGE_COPY = {
  hero: {
    status: 'final' as CopyStatus,
    /** The signature line is the headline: two lines, the second in the apricot accent. */
    headline: "Don't just post. Get your split.",
    headlineLines: ["Don't just post.", 'Get your split.'],
    body: [
      'The social network where everyone who contributes to the success of content has an opportunity to benefit.',
      'Create what you love. Connect with people you value. Get recognized for the difference you make.',
    ],
    primaryCta: 'Join the Waitlist',
    secondaryCta: 'Discover Splitpost',
    smallPrint: 'Invitation-only pilot for adults 18+. All pilot earnings are simulated. Earnings are not guaranteed.',
    /** The brand line, used in the footer. */
    tagline: 'Every Post. A Better Split.',
    /** The core brand belief. */
    belief: 'Everyone deserves a split.',
  },

  /**
   * The hero's sample post (the split-post illustration, simplified for
   * SP-UAT-001): a fictional creator, labelled SAMPLE, shown as a photo post.
   * No sample text, statistics or comments.
   */
  /** The hero picture (SP-BRAND-003): the founder's signature caption, and a note that the people are illustrative. */
  split: {
    caption: 'Created by one. Grown by many.',
    note: 'Illustrative sample: a fictional creator and stock photos of models, not Splitpost members.',
  },

  why: {
    status: 'final' as CopyStatus,
    /**
     * Founder-approved and locked (Nov 28, SP-BRAND-004, BR-001).
     * Verbatim: do not rewrite, paraphrase, shorten or add to it. The
     * paragraph breaks are part of the approval; the emphasis line is shown
     * with greater visual prominence.
     */
    headline: 'You do the work. Who gets the reward?',
    body: [
      'You create the content. Your followers watch, like, comment, save and share it. Together, you generate the attention that platforms turn into billions in advertising revenue.',
      'Yet the platforms decide who sees your content, how much you earn and whether you earn anything at all.',
      'They have built predictable businesses from your creativity, while you are left trying to build a business on unpredictable algorithms.',
      'Your followers help you grow, but rarely share in the financial value they help create.',
    ],
    emphasis: 'Everyone contributes. Not everyone gets a split.',
    closing: "We believe it's time to change that.",
    /** The value-flow illustration's only words (SP-BRAND-004, founder decision Nov 28, round 2), exactly as approved. */
    flow: ['Everyone creates value.', 'Platforms control the split.', 'Not everyone benefits.'],
  },


  /**
   * WHO (final website brief, Nov 29): one unified audience, not separate
   * creator and supporter cards. The six pain points are experiences the
   * same person can relate to at different points in their journey.
   * Founder-approved wording, verbatim.
   */
  who: {
    status: 'final' as CopyStatus,
    eyebrow: "WHO WE'RE BUILDING FOR",
    headline: "Your value shouldn't be determined by an algorithm.",
    intro:
      'You have knowledge to share, people to inspire, a community to build or a message that deserves to be heard. But the platforms you rely on can make it difficult to turn that value into something more.',
    painPoints: [
      {
        id: 'reach',
        title: "You've built a following you struggle to reach.",
        body: 'You worked hard to earn their trust. Yet every time you post, you have to fight for the attention of people who already chose to follow you.',
      },
      {
        id: 'unnoticed',
        title: 'You create valuable content that goes unnoticed.',
        body: 'You know your content can make a difference, but getting it in front of the right people often feels like a game of chance.',
      },
      {
        id: 'business',
        title: "You've grown an audience, but not a business.",
        body: "Your followers are increasing. Your views are growing. But your income doesn't reflect the time, effort and value you put into creating content.",
      },
      {
        id: 'profession',
        title: 'You want to turn your passion into a profession.',
        body: 'You would love to dedicate more time to what you do best, but unpredictable income makes it difficult to plan your future or take that next step.',
      },
      {
        id: 'unrewarded',
        title: 'You help others succeed, but your contributions go unrewarded.',
        body: 'You watch, comment, share and introduce people to creators you believe in. You help build their communities, yet rarely share in the financial value you help create.',
      },
      {
        id: 'scrolling',
        title: 'You want more from social media than endless scrolling.',
        body: 'You want to discover content that enriches your life, connect with people who share your interests and be part of something meaningful.',
      },
    ],
    closing: ['Social media should help you build the life you want, not just keep you on the platform.', "That's why we're building Splitpost."],
  },

  /** WHERE (final website brief, Nov 29): the transformation. Founder-approved wording, verbatim. */
  where: {
    status: 'final' as CopyStatus,
    eyebrow: 'A BETTER FUTURE',
    headline: 'Imagine what you could build if social media worked for you.',
    intro:
      'A world where your creativity opens doors, your connections create opportunities, and the value you bring to others creates value for you too.',
    aspirations: [
      {
        id: 'community',
        title: 'Build a community, not just a following.',
        body: 'Stay connected to the people who believe in you, value what you share and want to see you succeed.',
      },
      {
        id: 'profession',
        title: 'Turn your passion into a profession.',
        body: 'Work towards building a sustainable business around what you love, instead of depending on the hope that your next post goes viral.',
      },
      {
        id: 'meaningful',
        title: 'Make your time online more meaningful.',
        body: 'Discover ideas that inspire you, learn from people you trust and build relationships that enrich your life.',
      },
      {
        id: 'together',
        title: 'Grow together. Benefit together.',
        body: 'Help others succeed and have an opportunity to share in the financial value you help create.',
      },
    ],
    closing: [
      "Your success shouldn't have to come at someone else's expense.",
      'We believe the future of social media is one where the more value we create for one another, the more opportunities we have to grow together.',
      "That's the future we're building with Splitpost.",
    ],
    /** The earlier approved vision disclosure (SP-BRAND-002), retained: these aspirations are not promises. */
    disclosure: 'This is our long-term vision, not a promise of income during the pilot.',
  },

  /** Practical use cases, BR-004 (final website brief, Nov 29). Founder-approved wording, verbatim. Illustrative, never testimonials. */
  useCases: {
    status: 'final' as CopyStatus,
    headline: "Whatever your passion, there's value in sharing it.",
    intro: "Discover what's possible when people connect around the things that matter to them.",
    cases: [
      {
        id: 'faith',
        category: 'Faith & Spirituality',
        body: "Imagine sharing a message that transforms someone's life, building a community around your faith and having the opportunity to dedicate more time to your calling.",
      },
      {
        id: 'growth',
        category: 'Personal Development',
        body: 'Imagine turning your experiences and knowledge into content that helps others grow, while building a community that supports your own growth.',
      },
      {
        id: 'business',
        category: 'Business & Entrepreneurship',
        body: "Imagine sharing what you've learned, helping others achieve their business goals and building new opportunities around your expertise.",
      },
    ],
    closing: ['You can be the person who inspires others, the person being inspired, or both.', 'Every meaningful connection is an opportunity to create value together.'],
  },

  how: {
    status: 'final' as CopyStatus,
    eyebrow: 'HOW SPLITPOST WORKS',
    headline: 'A better experience. By design.',
    intro:
      "We've reimagined the social media experience around five simple principles that help you find your people, build meaningful connections, create value and share in the success you help build.",
    /** The two labels on every step (decision D10, approved Nov 29). */
    problemLabel: 'The problem',
    answerLabel: 'How Splitpost helps',
    /**
     * The five stages at a glance (decision D9, retained where it complements
     * HOW): the label and the founder-approved principle line from the app's
     * welcome post, word for word (the official account's welcome post,
     * supabase/migrations/20261225000000_official_account.sql).
     */
    principlesStatus: 'final' as CopyStatus,
    steps: [
      {
        id: 'discover',
        principle: 'Find valuable content and people who share your interests.',
        number: '01',
        label: 'DISCOVER',
        title: 'Find your people. Be found by yours.',
        problem: 'Valuable content often goes unnoticed, while people struggle to find content that genuinely enriches their lives.',
        body: [
          'Discover content, creators and communities based on what genuinely interests you. Share what you know and become discoverable to people looking for the value you offer.',
        ],
        tagline: 'Less searching. More meaningful discoveries.',
        screen: '/media/landing/screens/how-discover.webp',
        alt: "The Splitpost Discover screen: posts picked from your interests, from people you don't follow yet, each with the reason it was suggested.",
      },
      {
        id: 'connect',
        principle: 'Build meaningful relationships through following and your Clique.',
        number: '02',
        label: 'CONNECT',
        title: "Build connections you don't have to fight to keep.",
        problem: "You've worked hard to build a following, but an algorithm determines whether those people see your content.",
        body: [
          "Following someone should mean something. Splitpost makes eligible posts available in followers' Home feeds and lets you prioritize the people who matter most by adding them to your Clique.",
        ],
        tagline: "Stop fighting to reach the people you've already connected with.",
        screen: '/media/landing/screens/how-connect.webp',
        alt: 'The Splitpost Home feed: your Clique at the top, then new posts from the people you follow, newest first.',
      },
      {
        id: 'create',
        principle: 'Share your knowledge, creativity and experiences.',
        number: '03',
        label: 'CREATE',
        title: 'Build something more than a following.',
        problem: "More followers and more views don't necessarily translate into a sustainable business.",
        body: [
          'Share your knowledge, creativity and experiences through text, photos and videos. Understand how your content performs, how your community grows and how your efforts contribute towards qualifying for a share of eligible revenue.',
        ],
        tagline: 'Create with purpose. Grow with insight.',
        screen: '/media/landing/screens/how-create.webp',
        alt: 'Your Insights on Splitpost: your posts, your followers and how many of them saw a post, kept apart from availability, and what to try next.',
      },
      {
        id: 'contribute',
        principle: 'Help others grow through meaningful engagement, sharing and genuine referrals.',
        number: '04',
        label: 'CONTRIBUTE',
        title: 'Your support is worth more than a like.',
        problem: 'You help creators grow, reach new audiences and build communities, but your contributions often go unrecognized.',
        body: [
          "Meaningful engagement, sharing and genuine referrals help others grow. Splitpost recognizes eligible contributions through Connection Points, helping you see the difference you're making and your progress towards qualification.",
        ],
        tagline: 'Make a difference. See the difference you make.',
        screen: '/media/landing/screens/how-contribute.webp',
        alt: 'Connection Points on My Split: your recognized contributions, marked as having no cash value, then your Splitpost Journey goals.',
      },
      {
        id: 'earn',
        principle: 'Understand how eligible contributions, qualification, review and rewards allocation work together.',
        number: '05',
        label: 'EARN',
        title: 'Get a split of the value you help create.',
        problem: 'Creators and their communities generate financial value together, but not everyone has an opportunity to benefit from it.',
        body: [
          'Splitpost is designed to share eligible content-associated advertising revenue with qualified creators and supporters. Track your progress, understand your qualification goals and see your simulated share through My Split during the pilot.',
        ],
        tagline: 'When we create value together, we should have an opportunity to benefit together.',
        note: 'During the pilot, all earnings are simulated. Connection Points are not money and have no cash value. Future financial rewards are subject to eligibility, qualification and applicable programme rules.',
        screen: '/media/landing/screens/how-earn.webp',
        alt: 'My Split on Splitpost: your split so far, marked Simulated, with supporter and creator earnings shown apart and locked until the goals are met.',
      },
    ],
    /** Under every product screen. */
    screenLabel: 'The Splitpost app, with illustrative sample people and data. Amounts are simulated.',
  },

  /** One account. One journey. (final website brief, Nov 29). Founder-approved wording, verbatim. */
  account: {
    status: 'final' as CopyStatus,
    eyebrow: 'One account. One journey.',
    headline: "You don't have to choose a side.",
    body: [
      "You can create content that inspires others, discover people who inspire you, build your own community and contribute to someone else's.",
      "With Splitpost, you aren't limited to being a creator or a supporter. You have the freedom to be both.",
    ],
    closing: ['One account. One identity. One journey.', 'Multiple ways to create value and earn a split.'],
    /** The visual's five labels: the HOW stages, in order. */
    principles: ['Discover', 'Connect', 'Create', 'Contribute', 'Earn'],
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

  /** The pilot invitation and primary call to action (final website brief, Nov 29). Founder-approved wording, verbatim. */
  invitation: {
    status: 'final' as CopyStatus,
    eyebrow: 'BE PART OF SOMETHING DIFFERENT',
    headline: 'The future of social media should benefit all of us.',
    body: [
      "We're building a world where creativity is valued, connections matter and the people who contribute to the success of content have an opportunity to benefit from it.",
      "But we can't build that future alone.",
      'Join our founding community and help shape a social media experience that works better for all of us.',
    ],
    cta: 'Join the Waitlist',
    tagline: 'Early access. One account. A new way to grow together.',
    /** The earlier approved short disclosure beside the call to action, retained. */
    disclosure: 'Invitation-only pilot for adults 18+. All earnings are simulated. No cash is paid during the pilot, and future earnings are not guaranteed.',
    /** The founder sign-off beneath the invitation, restored with its earlier approved wording (founder decision, Nov 29, release preparation 3). */
    signOff: 'Muyiwa Omosa, Founder of Splitpost',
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

  peopleNote: 'Photos show models from stock images, not Splitpost members. App screens use illustrative sample people and data.',
  /** Shown on a photo placeholder until the founder approves the shortlist. */
  photoPending: 'Photo pending approval',
} as const

/**
 * Founder-locked sentences that a safeguard check flags, kept word for word
 * and listed here instead of being reworded (see the note at the top of this
 * file). Each is excluded from the named checks only, by exact match; every
 * other sentence still goes through every check. Each needs the founder's
 * and counsel's sign-off before publication.
 *
 *   SP-BRAND-004, BR-001 (Nov 28): describes how platforms earn from
 *   attention today, not anything Splitpost offers. It trips three checks:
 *   "revenue sharing described as existing today" (the claims checker),
 *   "no statistics" (the word "billions") and "no mention of advertising in
 *   WHY" (it names advertising revenue, but offers nothing to advertisers).
 *   "Billions" is substantiated by published financial statements (Meta
 *   Platforms FY2024 Form 10-K: advertising $160,633 million; Alphabet FY2024
 *   Form 10-K: YouTube ads $36,147 million). The sources, with links and
 *   access dates, are in docs/design/brand/SP-BRAND-004.md. The exception
 *   covers this exact sentence only; no other safeguard is loosened.
 */
export const FOUNDER_LOCKED_EXCEPTIONS: ReadonlyArray<{ sentence: string; checks: readonly string[]; approved: string }> = [
  {
    sentence: 'Together, you generate the attention that platforms turn into billions in advertising revenue.',
    checks: ['revenue sharing described as existing today', 'no statistics', 'no advertising in WHY'],
    approved: 'Founder, Nov 28 (SP-BRAND-004, BR-001, locked wording); sources in docs/design/brand/SP-BRAND-004.md; counsel review pending',
  },
  /*
   * Final website brief (founder-approved Nov 29), HOW, Create and Earn. Both
   * describe how Splitpost is designed to share eligible revenue in the
   * future, without the checker's vision words ("future", "vision"), so the
   * "revenue sharing described as existing today" check flags them. Kept
   * word for word and flagged for counsel (docs/design/website/DECISIONS.md,
   * legal and claims review). The Earn step's disclosure sits right under them.
   */
  {
    sentence:
      'Understand how your content performs, how your community grows and how your efforts contribute towards qualifying for a share of eligible revenue.',
    checks: ['revenue sharing described as existing today'],
    approved: 'Founder, Nov 29 (final website brief, HOW 03 Create, verbatim); counsel review pending',
  },
  {
    sentence: 'Splitpost is designed to share eligible content-associated advertising revenue with qualified creators and supporters.',
    checks: ['revenue sharing described as existing today'],
    approved: 'Founder, Nov 29 (final website brief, HOW 05 Earn, verbatim); counsel review pending',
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
