// Photographs on the homepage: licensed stock photos from Pexels and
// Unsplash, chosen as a set so that, together, they show different kinds of
// creative work, settings, visible ages and genders. They show models, never
// Splitpost members, and are never presented as users, testimonials or
// endorsements: the page says so (HOMEPAGE_COPY.peopleNote and the footer).
// Alt text describes what the person is doing, not who they are.
//
// Each file is cropped for its slot from the original, resized, converted to
// WebP and stripped of metadata. Both licences allow free commercial use
// without attribution; we keep the source and credit anyway. This file is the
// asset register (SP-BRAND-002, decision 6): nothing unverified is published.

export type PhotoSource = 'Pexels' | 'Unsplash'

const LICENCES = {
  Pexels: { licence: 'Pexels License', licenceUrl: 'https://www.pexels.com/license/' },
  Unsplash: { licence: 'Unsplash License', licenceUrl: 'https://unsplash.com/license' },
} as const

export interface StockPhoto {
  id: string
  /** Base path; files are `${base}-${width}.webp` for each width in `widths`. */
  base: string
  widths: readonly number[]
  /** Aspect ratio of every size, width / height. */
  ratio: '4/3' | '4/5'
  alt: string
  source: PhotoSource
  sourceUrl: string
  /** The photographer as credited on the listing. */
  photographer: string
  /** The photographer's profile on the source site, where the listing links one. */
  photographerUrl?: string
  /**
   * Whether the listing, credit and licence have been confirmed on the source
   * page. An unverified photo is never published (SP-BRAND-002, decision 6).
   */
  verified: boolean
  /** How and when it was verified. */
  verification: string
  licence: (typeof LICENCES)[PhotoSource]['licence']
  licenceUrl: (typeof LICENCES)[PhotoSource]['licenceUrl']
}

const stock = (source: PhotoSource, p: Omit<StockPhoto, 'source' | 'licence' | 'licenceUrl'>): StockPhoto => ({
  ...p,
  source,
  ...LICENCES[source],
})

const FOUNDER_CHECK = 'Confirmed by the founder on the Pexels listing (Nov 24).'
const UNSPLASH_CHECK_WEBSITE =
  'Listing read Nov 29 (final website brief, use cases): photographer as credited, licence as shown on the listing (not Unsplash+), no "Sponsored" line, not marked AI-generated. Downloaded from the listing\'s images.unsplash.com file; cropped to 4:5, resized, converted to WebP and stripped of metadata; checked for logos and legible text at the size shown (the workshop photo is cropped to leave out the logo on the flip chart).'

const UNSPLASH_CHECK =
  'Listing read Nov 27: photographer as credited, "Free to use under the Unsplash License" (not Unsplash+), no sponsor or brand. Downloaded from the listing\'s images.unsplash.com file.'

export const PHOTOS = {
  creatorEditing: stock('Pexels', {
    id: 'creator-editing',
    base: '/media/landing/photos/creator-editing',
    widths: [640, 1200],
    ratio: '4/3',
    alt: 'A creator editing photos on a laptop at a bright desk at home, a camera on the table beside it.',
    sourceUrl: 'https://www.pexels.com/photo/focused-female-freelancer-editing-photos-on-laptop-7014401/',
    photographer: 'George Milton',
    verified: true,
    verification: FOUNDER_CHECK,
  }),
  /** Replaced Nov 27: the earlier Pexels photo could not be verified. Files: supporter-phone-600.webp, supporter-phone-960.webp. */
  supporterPhone: stock('Unsplash', {
    id: 'supporter-phone',
    base: '/media/landing/photos/supporter-phone',
    widths: [600, 960],
    ratio: '4/5',
    alt: 'A person smiling at their phone, relaxing on a sofa at home.',
    sourceUrl: 'https://unsplash.com/photos/a-woman-sitting-on-a-couch-looking-at-her-cell-phone-TRkyQgyb4c0',
    photographer: 'Ninthgrid',
    photographerUrl: 'https://unsplash.com/@ninthgrid_',
    verified: true,
    verification: UNSPLASH_CHECK,
  }),
  /** Replaced Nov 27: the earlier Pexels photo could not be verified. Files: community-table-640.webp, community-table-1200.webp. */
  communityTable: stock('Unsplash', {
    id: 'community-table',
    base: '/media/landing/photos/community-table',
    widths: [640, 1200],
    ratio: '4/3',
    alt: 'Friends gathered around a long table outdoors in the evening under string lights, talking and laughing, an oud resting on the blankets.',
    sourceUrl: 'https://unsplash.com/photos/outdoor-dinner-party-with-oud-UrzN-8K1PCE',
    photographer: 'Considerate Agency',
    photographerUrl: 'https://unsplash.com/@considerateagency',
    verified: true,
    verification: UNSPLASH_CHECK,
  }),
  /**
   * Practical use cases (BR-004, final website brief Nov 29), one per launch
   * category. Illustrative only: models from stock photos, never members,
   * testimonials or member outcomes.
   */
  useCaseFaith: stock('Unsplash', {
    id: 'usecase-faith',
    base: '/media/landing/photos/usecase-faith',
    widths: [480, 800],
    ratio: '4/5',
    alt: 'Two friends sitting on the grass with open books, reading and talking together in a small group.',
    sourceUrl: 'https://unsplash.com/photos/a-group-of-people-sitting-on-the-ground-looking-at-a-book-KXtTWJZgw8g',
    photographer: 'Meredith Spencer',
    photographerUrl: 'https://unsplash.com/@meredithspencer22',
    verified: true,
    verification: `${UNSPLASH_CHECK_WEBSITE} Listing: "Free to use under the Unsplash License"; tagged bible study and small group.`,
  }),
  useCaseGrowth: stock('Unsplash', {
    id: 'usecase-growth',
    base: '/media/landing/photos/usecase-growth',
    widths: [480, 800],
    ratio: '4/5',
    alt: 'A woman leading a small workshop, explaining an idea to the people gathered around her.',
    sourceUrl: 'https://unsplash.com/photos/a-woman-explaining-something-to-a-group-of-people-XH8chLuj02g',
    photographer: 'Centre for Ageing Better',
    photographerUrl: 'https://unsplash.com/@ageing_better',
    verified: true,
    verification: `${UNSPLASH_CHECK_WEBSITE} Listing: "Dual License: Public Domain & Unsplash License".`,
  }),
  useCaseBusiness: stock('Unsplash', {
    id: 'usecase-business',
    base: '/media/landing/photos/usecase-business',
    widths: [480, 800],
    ratio: '4/5',
    alt: 'A phone on a tripod recording a woman as she films a short talk to camera in a bright office.',
    sourceUrl: 'https://unsplash.com/photos/woman-recording-herself-on-smartphone-in-office-MyQuDbteFsg',
    photographer: 'Afffect',
    photographerUrl: 'https://unsplash.com/@afffect',
    verified: true,
    verification: `${UNSPLASH_CHECK_WEBSITE} Listing: "Free to use under the Unsplash License".`,
  }),
} as const

const UNSPLASH_CHECK_INTERESTS =
  'Listing read Dec 31: photographer as credited, "Free to use under the Unsplash License" (not Unsplash+), no "Sponsored by" line, not marked AI-generated. Downloaded from the listing\'s images.unsplash.com file; cropped to 4:3, resized, converted to WebP and stripped of metadata; checked by eye for faces, logos and legible text at the size shown.'

/** Photos for the interest tiles in first run (src/app/interestPhotos.ts), one per interest slug (founder, Dec 31). */
export const INTEREST_TILE_PHOTOS = {
  music: stock('Unsplash', {
    id: 'interest-music',
    base: '/media/landing/photos/interest-music',
    widths: [640],
    ratio: '4/3',
    alt: 'Close up of a hand playing guitar outdoors, in warm light.',
    sourceUrl: 'https://unsplash.com/photos/close-up-of-a-hand-playing-guitar-outdoors-qjLIGSI2tiI',
    photographer: 'Thomas Marquize',
    photographerUrl: 'https://unsplash.com/@tomarquize',
    verified: true,
    verification: UNSPLASH_CHECK_INTERESTS,
  }),
  sports: stock('Unsplash', {
    id: 'interest-sports',
    base: '/media/landing/photos/interest-sports',
    widths: [640],
    ratio: '4/3',
    alt: 'A basketball dropping through the hoop in an arena.',
    sourceUrl: 'https://unsplash.com/photos/ball-under-basketball-ring-BfphcCvhl6E',
    photographer: 'Markus Spiske',
    photographerUrl: 'https://unsplash.com/@markusspiske',
    verified: true,
    verification: `${UNSPLASH_CHECK_INTERESTS} The maker's mark on the ball is softened.`,
  }),
  fitness: stock('Unsplash', {
    id: 'interest-fitness',
    base: '/media/landing/photos/interest-fitness',
    widths: [640],
    ratio: '4/3',
    alt: 'A long row of dumbbells on a rack in a gym.',
    sourceUrl: 'https://unsplash.com/photos/a-row-of-black-dumbbells-on-a-rack-in-a-gym-VJ2s0c20qCo',
    photographer: 'Samuel Girven',
    photographerUrl: 'https://unsplash.com/@samuelgirven',
    verified: true,
    verification: UNSPLASH_CHECK_INTERESTS,
  }),
  gaming: stock('Unsplash', {
    id: 'interest-gaming',
    base: '/media/landing/photos/interest-gaming',
    widths: [640],
    ratio: '4/3',
    alt: 'A game controller on a wooden table in blue and orange light.',
    sourceUrl: 'https://unsplash.com/photos/a-black-game-controller-on-a-wooden-surface-with-blue-and-orange-lighting-k4Akpt5-Sfk',
    photographer: 'Alexey Savchenko',
    photographerUrl: 'https://unsplash.com/@alexxsvch',
    verified: true,
    verification: UNSPLASH_CHECK_INTERESTS,
  }),
  style: stock('Unsplash', {
    id: 'interest-style',
    base: '/media/landing/photos/interest-style',
    widths: [640],
    ratio: '4/3',
    alt: 'Knitwear and shirts in neutral colours hanging on a clothes rail.',
    sourceUrl: 'https://unsplash.com/photos/hanged-top-on-brown-and-white-clothes-horse-TS--uNw-JqE',
    photographer: 'Alyssa Strohmann',
    photographerUrl: 'https://unsplash.com/@anotherlovely',
    verified: true,
    verification: UNSPLASH_CHECK_INTERESTS,
  }),
  tech: stock('Unsplash', {
    id: 'interest-tech',
    base: '/media/landing/photos/interest-tech',
    widths: [640],
    ratio: '4/3',
    alt: 'A half open laptop lit by the colours of its own screen.',
    sourceUrl: 'https://unsplash.com/photos/macbook-pro-turned-on-Bd7gNnWJBkU',
    photographer: 'Andras Vas',
    photographerUrl: 'https://unsplash.com/@wasdrew',
    verified: true,
    verification: UNSPLASH_CHECK_INTERESTS,
  }),
} as const

/** Photos not yet verified on their listing: must be empty before the public site is published. */
export const PHOTOS_TO_VERIFY = [...Object.values(PHOTOS), ...Object.values(INTEREST_TILE_PHOTOS)].filter((p) => !p.verified)

export type PhotoKey = keyof typeof PHOTOS

/** The photo in WHO WE'RE BUILDING FOR (one unified audience). */
export const WHO_PHOTO: PhotoKey = 'supporterPhone'

/** The photo for each practical use case, in the order of HOMEPAGE_COPY.useCases.cases. */
export const USE_CASE_PHOTOS: Readonly<Record<'faith' | 'growth' | 'business', PhotoKey>> = {
  faith: 'useCaseFaith',
  growth: 'useCaseGrowth',
  business: 'useCaseBusiness',
}

const UNSPLASH_CHECK_BRAND3 =
  'Listing read Nov 27 (SP-BRAND-003): photographer as credited, "Free to use under the Unsplash License" (not Unsplash+), no "Sponsored by" line. Downloaded from the listing\'s images.unsplash.com file; checked for logos and text at the size shown.'

/** A small round portrait in the hero picture: a stock model, decorative, never presented as a member. */
export interface HeroPortrait {
  id: string
  src: string
  size: 160
  source: 'Unsplash'
  sourceUrl: string
  photographer: string
  photographerUrl: string
  verified: boolean
  verification: string
  licence: 'Unsplash License'
  licenceUrl: 'https://unsplash.com/license'
}
const portrait = (id: string, file: string, sourceUrl: string, photographer: string, photographerUrl: string): HeroPortrait => ({
  id,
  src: `/media/landing/photos/${file}-160.webp`,
  size: 160,
  source: 'Unsplash',
  sourceUrl,
  photographer,
  photographerUrl,
  verified: true,
  verification: UNSPLASH_CHECK_BRAND3,
  ...LICENCES.Unsplash,
})

const UNSPLASH_CHECK_UX004 =
  'Listing read Nov 28 (UX-004-01): photographer as credited, "Free to use under the Unsplash License" (not Unsplash+), no "Sponsored" line, not marked AI-generated. Downloaded from the listing\'s images.unsplash.com file; cropped, resized, converted to WebP and stripped of metadata; checked for logos and text at the size shown.'

const heroPortrait = (id: string, file: string, sourceUrl: string, photographer: string, photographerUrl: string): HeroPortrait => ({
  ...portrait(id, file, sourceUrl, photographer, photographerUrl),
  verification: UNSPLASH_CHECK_UX004,
})

/**
 * The hero picture (UX-004-01, replacing the SP-BRAND-003 podcast post): one
 * sample post by a fictional home baker, Clara Bennett, labelled SAMPLE, and
 * the people engaging with that same post below it. Every picture is a stock
 * photo of a model who is not a Splitpost member and does not endorse
 * Splitpost. The post photo and the profile picture come from two listings
 * (the post photo shows hands and a loaf, not a face). None of these photos is
 * used anywhere else on the page (the WHY section keeps its own).
 *
 * The caption, names, comments and engagement counts are illustrative
 * interface content, not brand messaging: plain, natural and free of money,
 * amounts and promises. Only some interactions carry the "recognized" mark,
 * so the picture never suggests that every interaction counts, or that any
 * of them pays.
 */
export const HERO_POST = {
  creator: {
    name: 'Clara Bennett',
    handle: '@clarabakes',
    time: '2h',
    avatar: heroPortrait('hero-baker', 'hero-baker', 'https://unsplash.com/photos/young-woman-with-long-brown-hair-smiling-4MWikVuXEi0', 'Vitaly Gariev', 'https://unsplash.com/@silverkblack'),
  },
  media: {
    id: 'hero-bread',
    base: '/media/landing/photos/hero-bread',
    widths: [640, 960] as const,
    width: 960,
    height: 600,
    source: 'Unsplash' as const,
    sourceUrl: 'https://unsplash.com/photos/a-woman-preparing-a-loaf-of-bread-on-a-table-AFndE0VVtCM',
    photographer: 'Just living life',
    photographerUrl: 'https://unsplash.com/@agelesspix_',
    verified: true,
    verification: UNSPLASH_CHECK_UX004,
    ...LICENCES.Unsplash,
  },
  /** The post's own words (illustrative UI text): first person, natural, not promotional. */
  caption: "Finally got the rise right, just in time for Saturday's market. Thank you all for the tips on my last post!",
  /**
   * The post's engagement, as any social app shows it (illustrative sample
   * counts of likes, comments, shares and saves: never money, points or
   * earnings).
   */
  counts: { likes: '248', comments: '36', shares: '19', saves: '52' },
  /** The creator's side: a quiet hint at her opportunity, a label with no amount. */
  splitTag: 'Eligible for a split',
  community: [
    portrait('community-1', 'community-1', 'https://unsplash.com/photos/woman-in-white-crew-neck-shirt-smiling-IF9TK5Uy-KI', 'Jake Nackos', 'https://unsplash.com/@jakenackos'),
    portrait('community-2', 'community-2', 'https://unsplash.com/photos/man-in-black-dress-shirt-wearing-black-framed-eyeglasses-_ObjhzjnMmc', 'Olawale Munna', 'https://unsplash.com/@shattathecreator'),
    portrait('community-3', 'community-3', 'https://unsplash.com/photos/smiling-woman-with-long-dark-hair-against-colorful-wall-ZoSb5J3jU28', 'Vitaly Gariev', 'https://unsplash.com/@silverkblack'),
    portrait('community-4', 'community-4', 'https://unsplash.com/photos/elderly-man-with-glasses-smiling-at-the-camera-oZ3zejPLEg8', 'Vitaly Gariev', 'https://unsplash.com/@silverkblack'),
  ],
  /**
   * The supporters' side (illustrative UI text): the comment that gave the
   * tip the caption thanks, then a share and a save by two more followers.
   * The comment and the share carry the recognized state; the save does not,
   * so the picture never suggests that every interaction counts.
   */
  comment: { name: 'Amira', text: 'Told you the overnight proof would do it. That crust looks perfect.' },
  activity: [
    { name: 'Daniel', action: 'shared', kind: 'share', recognized: true },
    { name: 'Leah', action: 'saved', kind: 'save', recognized: false },
  ],
  /** The mark on an eligible contribution (Connection Points, never money). */
  recognizedLabel: 'Recognized contribution',
  /** Where the two pieces meet: one neutral marker of value shared by both sides, with no amount (proposed, see docs/design/website/DECISIONS.md). */
  sharedLabel: 'Shared value',
  /** For screen readers: what the decorative picture shows. */
  description:
    'Illustration: a sample social post by a home baker, Clara, showing her fresh loaf, with its likes, comments, shares and saves. The post is cut on a diagonal like the Splitpost logo. Below the cut, her followers engage with the same post: Amira\'s helpful comment and Daniel\'s share are marked as recognized contributions, and Leah saves it. Where the two halves meet, a marker shows the value as shared between the creator and her supporters.',
} as const

/** Every hero picture, for the register checks. */
export const HERO_PICTURES = [HERO_POST.creator.avatar, HERO_POST.media, ...HERO_POST.community] as const

/**
 * Photos that appear inside the HOW screenshots (SP-BRAND-003). The screens
 * were captured through the actual app on a local, isolated test database with
 * a fictional demo community (never pilot data). Every profile picture and post
 * photo in them is one of these verified Unsplash photos, including David
 * Mitchell's post and picture (the SP-BRAND-003 hero photo, which UX-004-01
 * took out of the hero). Names are fictional.
 */
export const DEMO_SCREEN_PHOTOS = [
  ['Grace Adeyemi (profile)', 'https://unsplash.com/photos/a-smiling-woman-poses-in-front-of-a-wall-xSEFkIAopxA', 'Brooke Balentine'],
  ['Samuel Okafor (profile)', 'https://unsplash.com/photos/man-in-maroon-suit-with-black-lapels-smiling-g9Et-rzQBkA', 'Jadon Johnson'],
  ['Helen Brooks (profile)', 'https://unsplash.com/photos/woman-in-white-long-sleeve-shirt-smiling-RBtFAZXlJDA', 'Maria Lupan'],
  ['Marcus Bell (profile)', 'https://unsplash.com/photos/a-man-wearing-a-blue-suit-and-white-shirt-xbB9xhLOc0I', 'Samson Balogun'],
  ['Lena Park (profile)', 'https://unsplash.com/photos/a-woman-with-glasses-smiles-against-a-gray-background-s3aDHKxHZSc', 'Vitaly Gariev'],
  ['Nina Patel (profile)', 'https://unsplash.com/photos/woman-in-gray-and-yellow-pussybow-top-_5_CBVCLBsY', 'Christina @ wocintechchat.com M'],
  ['Jordan Lee (profile)', 'https://unsplash.com/photos/a-smiling-young-man-in-a-dark-blue-sweater-rifCUO-4X8k', 'Josias Garibay'],
  ['Priya Shah (profile)', 'https://unsplash.com/photos/smiling-woman-in-white-and-black-checkered-dress-shirt-MQ2xYBHImKM', 'Compagnons'],
  ['Tom Walker (profile)', 'https://unsplash.com/photos/man-wearing-white-v-neck-shirt-iFgRcqHznqg', 'Joseph Gonzalez'],
  ['Ben Carter (profile)', 'https://unsplash.com/photos/man-wearing-grey-jacket-v7Jja2ChN6s', 'Ryan Hoffman'],
  ['Grace: Bible and mug', 'https://unsplash.com/photos/green-ceramic-mug-beside-book-4eWwSxaDhe4', 'Aaron Burden'],
  ['Samuel: candle and journal', 'https://unsplash.com/photos/white-candle-on-white-ruled-paper-beside-white-ceramic-mug-6Ahp8-YMoww', 'Sixteen Miles Out'],
  ['Helen: open notebook', 'https://unsplash.com/photos/open-notebook-with-pen-and-pencils-on-desk-n9AaeihA9HI', 'Clay Banks'],
  ['Marcus: laptop and notebook', 'https://unsplash.com/photos/laptop-phone-and-notebook-on-a-wooden-desk-Qw_WS6EFY00', 'Jakub Żerdzicki'],
  ['Lena: shop stock check', 'https://unsplash.com/photos/woman-reviews-inventory-in-a-clothing-store-Pvaaeer8kws', 'Vitaly Gariev'],
  ['David Mitchell (profile and post)', 'https://unsplash.com/photos/Yf_kyVn-k8s', 'Cody Board'],
].map(([use, sourceUrl, photographer]) => ({ use, sourceUrl, photographer, verified: true, verification: UNSPLASH_CHECK_BRAND3, ...LICENCES.Unsplash }))
