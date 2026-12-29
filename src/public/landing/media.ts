// The homepage's pictures (Dec 29 rebuild): served from a public Supabase
// Storage bucket (SITE_MEDIA_BASE below says how), never committed to
// this public repository (founder rule: no image originals in the repo;
// founder decision Dec 29: host them in Supabase Storage, no new
// infrastructure).
//
// Two kinds, each labelled on the page:
//  * app screens of the Splitpost app with illustrative sample people and
//    data (fictional names, sample photos, simulated amounts);
//  * AI-generated photographs of fictional people (founder-approved Dec 29,
//    to show creators of every gender, age and background). They contain no
//    text, logos or real people, and are never presented as members,
//    testimonials or endorsements.
//
// Every file is listed with its size and SHA-256, so what the bucket serves
// can be checked against what was approved:
//   node scripts/check-site-media.mjs
// The founder uploads the same files to the bucket in the Production and
// Staging projects (docs/design/website/SITE-MEDIA.md); the
// version folder changes whenever a file does, so browsers never keep a
// stale copy.

export const SITE_MEDIA_BUCKET = 'site-media'
export const SITE_MEDIA_VERSION = 'v1'

/**
 * Where the pictures are requested: the site's own address. vercel.json
 * forwards /media/site/<version>/<file>.webp to the public site-media bucket
 * of one Supabase project, chosen by host: www.splitpost.ca to the Production
 * (waitlist) project, Previews to Staging. So the public bundle names no
 * Supabase address (scripts/check-site-bundle.mjs), the security headers are
 * unchanged (img-src 'self'), and nothing new is configured. Locally nothing
 * serves the path: the pictures are then simply missing.
 */
export const SITE_MEDIA_BASE = `/media/site/${SITE_MEDIA_VERSION}`

export interface SiteMediaFile {
  width: number
  height: number
  bytes: number
  sha256: string
}

export const SITE_MEDIA_FILES: Readonly<Record<string, SiteMediaFile>> = {
  'screen-reaction-780.webp': { width: 780, height: 1688, bytes: 114076, sha256: 'fafb9f42289f8db7ad3cdb4f2a4abf01a677847fc727818988e6373ad087858c' },
  'screen-home-780.webp': { width: 780, height: 1688, bytes: 113142, sha256: 'a3114cb9d91958ea2ed00bfd10bb653f95c44697915c310231154da2a420f2a8' },
  'screen-insights-780.webp': { width: 780, height: 1688, bytes: 49412, sha256: 'e79d2375962e07756fa3695c979e5c43bc32b717a648d0f42078c45db46fcff4' },
  'screen-split-780.webp': { width: 780, height: 1688, bytes: 57292, sha256: 'b69a138a4403ffc22cd84f610157519663d4781f1582d1da3731fd3cee6f41b1' },
  'orig-cook-w-480.webp': { width: 480, height: 640, bytes: 46038, sha256: '16fc9344c61b65677fe78f4a94c901bb1ab935d7b3a6711c825f351ef51ae31c' },
  'orig-cook-w-900.webp': { width: 900, height: 1200, bytes: 109962, sha256: '6fa194b9601140b7b87f85877173258ddbd67ecff4d072ec26674d6f8f5c9c9c' },
  'react-couch-480.webp': { width: 480, height: 640, bytes: 28182, sha256: 'e72d9f105bdc93ac7a7162e9f959bd7c05de12a84875526317dca429ad2893ab' },
  'react-couch-900.webp': { width: 900, height: 1200, bytes: 64126, sha256: '80aaa76f55f524cae5703f53cf25e8a550ac314b6e1be2b5d9f8db3b825dbbcd' },
  'who-leader-w-640.webp': { width: 640, height: 480, bytes: 45930, sha256: '52924cc5a46334fb051de2fd27872a5a311cc8969c62b1ff208cdff6598e5799' },
  'who-leader-w-1200.webp': { width: 1200, height: 900, bytes: 109852, sha256: 'ff10226db44e73cf0fa6558e12b0748d93c1a3259391fc6412707c5bcb37fbdc' },
  'who-fulltime-640.webp': { width: 640, height: 480, bytes: 42040, sha256: 'c333a28381514a950fcfdef2a82fbac3e14aec9edc03fb30ef5d2865829b585f' },
  'who-fulltime-1200.webp': { width: 1200, height: 900, bytes: 97198, sha256: '6b0c489203c2655beb540c1b8bbaeb60cfa8c82956c26c90999a26dcd45da009' },
  'who-original-w-640.webp': { width: 640, height: 480, bytes: 35410, sha256: '0727e2e82b01fe641ba690b6c69986e3fdd654a64f4157bae15f82f3c056ff7a' },
  'who-original-w-1200.webp': { width: 1200, height: 900, bytes: 79348, sha256: 'e2d9f16f3ab4f924d32c814bd47880e334a054afdf94014914040d76321f689d' },
  'hook-frustrated-774.webp': { width: 774, height: 432, bytes: 32844, sha256: '67fe5e4bea72e46589fd122da21c24eb0ff123e9380d47ed086d9e8b1b0a08c6' },
  'hook-frustrated-1376.webp': { width: 1376, height: 768, bytes: 70794, sha256: '829faf0b3a213894b4147c4298e1e0611dad7e1fbb4c14aa0c4d30e0d10de2f9' },
  'why-hustle-640.webp': { width: 640, height: 478, bytes: 31708, sha256: '9810c4a5dddcad5845f1a77b10a38a3ee94ab363fc1e014de24bbbfaf13441e6' },
  'why-hustle-1200.webp': { width: 1200, height: 896, bytes: 68056, sha256: '8f67650a65ff872447a82ffafac60e4e9478de9ea72c95b31fb09ec773a68984' },
  'where-together-774.webp': { width: 774, height: 432, bytes: 60118, sha256: '510099d09ac9a7896c59aa6eeb82a85c6572d1542950fd373e1944480a6e1150' },
  'where-together-1376.webp': { width: 1376, height: 768, bytes: 112474, sha256: '484d39c0452e7d3f247ac22c5ba0437202dee0621136ccbcc124b21e60e3c7d9' },
}

export type SiteMediaKind = 'app-screen' | 'ai-generated'

export interface SitePicture {
  id: string
  kind: SiteMediaKind
  /** File names in SITE_MEDIA_FILES, smallest first. */
  files: readonly string[]
  alt: string
}

const picture = (id: string, kind: SiteMediaKind, files: string[], alt: string): SitePicture => ({ id, kind, files, alt })

export const SITE_PICTURES = {
  screenReaction: picture(
    'screen-reaction',
    'app-screen',
    ['screen-reaction-780.webp'],
    'A reaction on Splitpost: the reaction on top and the original cooking video underneath, shown together, with the original creator named.',
  ),
  screenHome: picture(
    'screen-home',
    'app-screen',
    ['screen-home-780.webp'],
    'The Splitpost Home feed: your Clique at the top, then the newest post from someone you follow.',
  ),
  screenInsights: picture(
    'screen-insights',
    'app-screen',
    ['screen-insights-780.webp'],
    'Insights on Splitpost: likes, comments, reactions and saves on your posts over the last 28 days.',
  ),
  screenSplit: picture(
    'screen-split',
    'app-screen',
    ['screen-split-780.webp'],
    'My Split on Splitpost: simulated Connection Points, marked as simulated, and how you earn them.',
  ),
  original: picture(
    'original',
    'ai-generated',
    ['orig-cook-w-480.webp', 'orig-cook-w-900.webp'],
    'A creator cooking in her kitchen, filming her own video on a phone on a small tripod.',
  ),
  reaction: picture(
    'reaction',
    'ai-generated',
    ['react-couch-480.webp', 'react-couch-900.webp'],
    'Someone in headphones reacting to the same cooking video on his phone, a ring light behind him.',
  ),
  leader: picture(
    'leader',
    'ai-generated',
    ['who-leader-w-640.webp', 'who-leader-w-1200.webp'],
    'A community leader talking with a mixed group of people sitting in a circle.',
  ),
  fullTime: picture(
    'full-time',
    'ai-generated',
    ['who-fulltime-640.webp', 'who-fulltime-1200.webp'],
    'A creator editing a video on his laptop at a home desk, a camera and microphone beside him.',
  ),
  originalCreator: picture(
    'original-creator',
    'ai-generated',
    ['who-original-w-640.webp', 'who-original-w-1200.webp'],
    'A ceramic artist shaping a bowl on a pottery wheel, filming herself on a phone on a tripod.',
  ),
  frustrated: picture(
    'frustrated',
    'ai-generated',
    ['hook-frustrated-774.webp', 'hook-frustrated-1376.webp'],
    'A creator at her desk late at night, her camera and ring light switched off, staring at her phone, tired and frustrated.',
  ),
  hustle: picture(
    'hustle',
    'ai-generated',
    ['why-hustle-640.webp', 'why-hustle-1200.webp'],
    'A creator in his home studio carefully setting up a light beside his camera, focused like a professional at work.',
  ),
  together: picture(
    'together',
    'ai-generated',
    ['where-together-774.webp', 'where-together-1376.webp'],
    'Two creators of different generations laughing and high-fiving over a phone in a sunny loft.',
  ),
} as const

export type SitePictureKey = keyof typeof SITE_PICTURES

export const siteMediaUrl = (file: string) => `${SITE_MEDIA_BASE}/${file}`
