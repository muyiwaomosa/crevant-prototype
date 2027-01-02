// Public site build: browser checks against a running site build, with the
// real security headers from vercel.json applied.
//
// Usage (scripts/e2e/public-site.sh does all of this):
//   npm run build:site && npx vite preview --port 4176 --strictPort &
//   node e2e/public-site.e2e.cjs [base-url]
//
// Requires Playwright with Chromium available (not a project dependency).
// Every check prints PASS or FAIL; the process exits non zero on any failure.

const { readFileSync } = require('node:fs')
const path = require('node:path')
const { chromium, devices } = require('playwright')
const AXE = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8')

const BASE = (process.argv[2] || 'http://localhost:4176').replace(/\/$/, '')
// Fonts are self-hosted: no third party is allowed on the public pages.
const ALLOWED_THIRD_PARTY = []
const vercel = JSON.parse(readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
const SECURITY_HEADERS = Object.fromEntries(vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value]))

// Member pages that exist in the full app. In the site build every one of
// them must be the public "not found" page, with nothing to type into.
const MEMBER_SIGN_IN = 'https://app.splitpost.ca/sign-in'
const COMMUNITY_STANDARDS = 'https://app.splitpost.ca/community-standards'
const MEMBER_PATHS = ['/sign-in', '/sign-in?next=%2Fapp', '/forgot-password', '/auth/confirm', '/auth/confirm#token_hash=abc&type=invite', '/auth/set-password', '/app', '/app/account', '/app/anything']

// The homepage pictures live in the public site-media bucket, never in this
// repository; on Vercel, vercel.json forwards /media/site/<version>/<file> to it
// (pinned by scripts/vercel-headers.test.mjs). Here the bucket is stood in for:
// each registered file name (src/public/landing/media.ts) is answered with a
// plain picture of exactly its registered size, so layout, loading and
// sharpness are checked for real. Any other name under /media/site is a 404.
// The real files are checked against their SHA-256 by scripts/check-site-media.mjs.
const SITE_MEDIA = (() => {
  const src = readFileSync(path.join(__dirname, '..', 'src', 'public', 'landing', 'media.ts'), 'utf8')
  const version = /SITE_MEDIA_VERSION = '([a-z0-9]+)'/.exec(src)[1]
  const files = new Map([...src.matchAll(/'([a-z0-9-]+\.webp)': \{ width: (\d+), height: (\d+),/g)].map((m) => [m[1], [Number(m[2]), Number(m[3])]]))
  return { version, files }
})()
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function plainPng(width, height) {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2
  const row = Buffer.alloc(1 + width * 3, 0xb4); row[0] = 0
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', require('node:zlib').deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const PNG_CACHE = new Map()

let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
async function shows(locator, timeout = 5000) {
  await locator.first().waitFor({ state: 'visible', timeout }).catch(() => {})
  return locator.first().isVisible()
}

async function newContext(browser, options = {}) {
  const ctx = await browser.newContext(options)
  // Apply the production security headers to every page, so a CSP problem
  // shows up here exactly as it would on Vercel.
  await ctx.route(`${BASE}/media/site/**`, async (route) => {
    const m = new URL(route.request().url()).pathname.match(/^\/media\/site\/([a-z0-9]+)\/([a-z0-9-]+\.webp)$/)
    const size = m && m[1] === SITE_MEDIA.version && SITE_MEDIA.files.get(m[2])
    if (!size) return route.fulfill({ status: 404, body: 'not found' }).catch(() => {})
    if (!PNG_CACHE.has(m[2])) PNG_CACHE.set(m[2], plainPng(size[0], size[1]))
    await route.fulfill({ status: 200, contentType: 'image/png', body: PNG_CACHE.get(m[2]) }).catch(() => {})
  })
  await ctx.route(`${BASE}/**`, async (route) => {
    // A request can outlive its page (the test moves on while a font is still
    // downloading). Then there's nothing left to answer, so it's ignored
    // rather than crashing the run.
    // Only pages need the headers; scripts, styles, images and fonts pass
    // straight through, so they're never fetched twice.
    if (route.request().resourceType() !== 'document') return route.fallback()
    try {
      const res = await route.fetch()
      const headers = { ...res.headers() }
      if ((headers['content-type'] || '').includes('text/html')) Object.assign(headers, SECURITY_HEADERS)
      await route.fulfill({ response: res, headers })
    } catch (e) {
      if (!/disposed|closed|Target page|Route is already handled/i.test(String(e && e.message))) throw e
    }
  })
  return ctx
}

;(async () => {
  const browser = await chromium.launch()
  const requests = []
  const problems = []
  try {
    for (const [label, options] of [
      ['desktop', { viewport: { width: 1280, height: 900 } }],
      ['phone', { ...devices['iPhone 13'] }],
    ]) {
      const ctx = await newContext(browser, options)
      const page = await ctx.newPage()
      page.on('request', (r) => requests.push(r.url()))
      page.on('console', (m) => {
        // The inline script control below is meant to be blocked; anything else is a problem.
        if (m.type() === 'error' && !/inline script/i.test(m.text())) problems.push(`${label}: ${m.text()}`)
      })
      page.on('pageerror', (e) => problems.push(`${label}: ${e.message}`))

      // 1. It is the public site build.
      await page.goto(`${BASE}/`)
      // Control: the injected Content Security Policy is really in force. An
      // inline script added to the page must be blocked (and not run).
      const inlineRan = await page.evaluate(() => {
        const el = document.createElement('script')
        el.textContent = 'window.__cspControl = 1'
        document.head.appendChild(el)
        return window.__cspControl === 1
      })
      check(`${label}: the security headers are applied (an inline script is blocked)`, inlineRan === false)
      check(`${label}: the page is the public site build`, (await page.locator('meta[name="crevant-build"]').getAttribute('content')) === 'public-site')
      // The typefaces come from this site, and the headline really uses them.
      const fonts = await page.evaluate(async () => {
        await document.fonts.ready
        const loaded = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, ''))
        const h1 = getComputedStyle(document.querySelector('h1')).fontFamily
        return { loaded: [...new Set(loaded)], h1, archivo: document.fonts.check('900 40px "Archivo Variable"'), inter: document.fonts.check('400 16px "Inter Variable"') }
      })
      check(`${label}: the self-hosted Archivo and Inter load, and the headline uses Archivo`, fonts.archivo && fonts.inter && fonts.loaded.includes('Archivo Variable') && fonts.loaded.includes('Inter Variable') && /Archivo Variable/.test(fonts.h1), JSON.stringify(fonts))
      check(`${label}: the page names the commit it was built from`, /^([0-9a-f]{7}|local)$/.test((await page.locator('meta[name="splitpost-commit"]').getAttribute('content')) || ''))
      check(`${label}: the landing page renders`, await shows(page.getByRole('heading', { level: 1 })))
      // While registration is closed the buttons say so (they switch to "Join the Waitlist" when it opens).
      check(`${label}: the waitlist button says it opens soon while registration is closed`, await shows(page.getByRole('link', { name: 'Waitlist Opens Soon' })))
      check(`${label}: no button invites a signup that isn't possible yet`, (await page.getByRole('link', { name: 'Join the Waitlist' }).count()) === 0)

      // 2. No links to member pages of this site. The member app's own sign-in
      //    page (a plain link to app.splitpost.ca) is the one approved exception.
      const memberHrefs = await page.$$eval('a[href]', (as, allowed) => as.map((a) => a.getAttribute('href')).filter((h) => h !== allowed && /sign-in|forgot-password|\/auth\/|^\/app(\/|$)/.test(h)), MEMBER_SIGN_IN)
      check(`${label}: no links to sign in or member pages`, memberHrefs.length === 0, memberHrefs.join(', '))
      check(`${label}: no "Sign in" text`, (await page.getByText(/Sign in|Already invited/).count()) === 0)

      // 3. /join is the closed waitlist page: nothing to type into.
      await page.goto(`${BASE}/join`)
      check(`${label}: /join says plainly that you can't sign up yet`, await shows(page.getByText("You can't sign up just yet.")))
      check(`${label}: /join has no form while the waitlist is off`, (await page.locator('form, input, select, textarea').count()) === 0)

      // 4. Every member path is the public "not found" page.
      for (const p of MEMBER_PATHS) {
        await page.goto(`${BASE}${p}`)
        const notFound = await shows(page.getByRole('heading', { name: 'Page not found' }))
        const inputs = await page.locator('form, input, select, textarea').count()
        check(`${label}: ${p} is not found, with nothing to type into`, notFound && inputs === 0, `inputs=${inputs}`)
      }

      // 4b. /privacy shows the approved notice; nothing to type into, not indexable.
      await page.goto(`${BASE}/privacy`)
      check(
        `${label}: /privacy shows the approved notice, version 1.0`,
        (await shows(page.getByTestId('privacy-notice'))) &&
          (await page.getByTestId('privacy-notice').textContent()).includes('Version 1.0, effective'),
      )
      check(`${label}: /privacy has nothing to type into`, (await page.locator('form, input, select, textarea').count()) === 0)
      check(`${label}: /privacy is noindex`, (await page.locator('meta[name="robots"]').getAttribute('content')) === 'noindex')

      // 4c. Sign In: the header and footer link to the member app's sign-in
      //     page, a plain link (the public site has no sign-in code). Join the
      //     Waitlist stays the header's primary action, after Sign In.
      await page.goto(`${BASE}/`)
      const signIn = page.locator('header [data-testid="header-sign-in"]')
      check(`${label}: the header offers Sign In, to the member app sign-in page`,
        (await shows(signIn)) && (await signIn.getAttribute('href')) === MEMBER_SIGN_IN && (await signIn.getAttribute('aria-label')) === 'Sign In')
      const order = await page.evaluate(() => {
        const a = document.querySelector('header [data-testid="header-sign-in"]')
        const b = document.querySelector('header [data-testid="header-waitlist-cta"]')
        return !!a && !!b && b.getAttribute('href') === '/join' && Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
      })
      check(`${label}: the waitlist button is still in the header, after Sign In`, order)
      check(`${label}: the footer offers Sign In, to the member app sign-in page`,
        (await page.locator('footer a', { hasText: 'Sign In' }).getAttribute('href')) === MEMBER_SIGN_IN)
      check(`${label}: nothing links to /pilot-access any more`, (await page.locator('a[href="/pilot-access"]').count()) === 0)
      let reached = false
      let ring = ''
      for (let i = 0; i < 10 && !reached; i++) {
        await page.keyboard.press('Tab')
        reached = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'header-sign-in')
        if (reached) ring = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle)
      }
      check(`${label}: the keyboard reaches Sign In, with a visible focus ring`, reached && ring !== 'none' && ring !== '', `outline ${ring}`)
      // /pilot-access, for older links: members sign in at the member app; newcomers join the waitlist.
      await page.goto(`${BASE}/pilot-access`)
      check(`${label}: /pilot-access asks whether you're already part of Splitpost`, await shows(page.getByRole('heading', { level: 1, name: 'Already part of Splitpost?' })))
      check(`${label}: /pilot-access says it's for invited members only`,
        /Splitpost is currently open to invited members only\./.test(await page.getByTestId('pilot-access').innerText()))
      check(`${label}: /pilot-access offers Sign In to the member app, then the waitlist`,
        (await page.locator('main a', { hasText: 'Sign In' }).getAttribute('href')) === MEMBER_SIGN_IN && (await page.locator('main a[href="/join"]').count()) === 1)
      check(`${label}: /pilot-access has nothing to type into`, (await page.locator('form, input, select, textarea').count()) === 0)
      check(`${label}: /pilot-access is noindex`, (await page.locator('meta[name="robots"]').getAttribute('content')) === 'noindex')
      await page.evaluate(AXE)
      const axeViolations = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id} x${v.nodes.length}`))
      check(`${label}: /pilot-access has no WCAG 2.2 AA violations`, axeViolations.length === 0, axeViolations.join(', '))

      // 5. The sample tour is retired: /tour, anything under it and the old
      //    prototype links that used to open it all land on the homepage.
      for (const p of ['/tour', '/tour/welcome?invite=7c1e94a2b05d3f68e1a9', '/tour/discover', '/discover']) {
        await page.goto(`${BASE}${p}`)
        await page.waitForURL(`${BASE}/`, { timeout: 5000 }).catch(() => {})
        check(`${label}: ${p} redirects to the homepage`, page.url() === `${BASE}/` && (await shows(page.locator('#hero-title'))), page.url())
        check(`${label}: ${p} shows nothing of the old tour`, (await page.getByRole('complementary', { name: 'Sample tour' }).count()) === 0)
      }

      await ctx.close()
    }

    // 5a. The header's waitlist button always shows its label, on one line,
    //     inside the screen with no sideways scrolling, either side of each
    //     breakpoint (390px: larger text; 420px: Sign In as text; 450px: the
    //     full label). It once showed an empty pill from 390 to 419px, and from
    //     420 to about 442px the full label ran past the edge of the screen.
    for (const width of [320, 375, 390, 400, 419, 420, 440, 449, 450, 768]) {
      const label = `${width}px`
      const ctx = await newContext(browser, { viewport: { width, height: 900 } })
      const page = await ctx.newPage()
      await page.goto(`${BASE}/`)
      await page.evaluate(() => document.fonts.ready)
      const cta = page.locator('header [data-testid="header-waitlist-cta"]')
      const name = await cta.getAttribute('aria-label')
      const text = (await cta.innerText()).trim()
      const box = await cta.boundingBox()
      const expected = name === 'Waitlist Opens Soon' ? (width < 450 ? 'Opens Soon' : 'Waitlist Opens Soon') : name
      check(`${label}: the header waitlist button shows "${expected}"`, text === expected, JSON.stringify(text))
      check(`${label}: the header waitlist button is one line, inside the screen`, !!box && box.height <= 40 && box.x >= 0 && box.x + box.width <= width,
        box ? `${Math.round(box.x)}..${Math.round(box.x + box.width)} h${Math.round(box.height)}` : 'missing')
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      check(`${label}: no sideways scrolling with the header`, extra <= 0, `${extra}px`)
      await ctx.close()
    }

    // 5b. The Splitpost homepage (founder's copy of Jan 2, 2027), from the smallest phone
    //     to a wide desktop: every section in order, no sideways scrolling, the
    //     six creator cards reflow, the limits sit beside the claims they
    //     qualify, every picture loads, and the app screens fit and are labelled.
    for (const width of [320, 390, 768, 1024, 1440]) {
      const label = `${width}px`
      const ctx = await newContext(browser, { viewport: { width, height: 900 } })
      const page = await ctx.newPage()
      page.on('request', (r) => requests.push(r.url()))
      page.on('console', (m) => m.type() === 'error' && problems.push(`${label}: ${m.text()}`))
      page.on('pageerror', (e) => problems.push(`${label}: ${e.message}`))
      await page.goto(`${BASE}/`)

      const ids = await page.locator('main section[id]').evaluateAll((els) => els.map((e) => e.id).join(','))
      check(`${label}: the seven sections in order (Hook, Why, Who, Where, How, Creator Protection, the invitation)`, ids === 'hero,why,who,where,how,protection,invitation', ids)
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      check(`${label}: no sideways scrolling on the landing page`, extra <= 0, `${extra}px`)
      {
        const box = await page.locator('header [data-testid="header-sign-in"]').boundingBox()
        const big = width >= 420 || (box && box.width >= 44 && box.height >= 44)
        check(`${label}: Sign In is in the header${width < 420 ? ', as an icon at least 44px square' : ''}`, !!box && big, box ? `${Math.round(box.width)}x${Math.round(box.height)}` : 'missing')
      }
      check(`${label}: no Crevant left on the landing page`, !/Crevant/i.test(await page.locator('body').innerText()))

      // WHO: six creators, three of the cards with a photo; one column on phones, two from 768px, three from 1024px.
      const who = await page.$$eval('#who li[data-testid^="who-"]', (els) => ({ cards: els.length, photos: els.filter((e) => e.querySelector('img[data-kind="ai-generated"]')).length, columns: new Set(els.map((el) => Math.round(el.getBoundingClientRect().left))).size }))
      check(`${label}: WHO shows six creator cards, three with a photo, ${width < 768 ? 'stacked' : 'side by side'}`, who.cards === 6 && who.photos === 3 && who.columns === (width < 768 ? 1 : width < 1024 ? 2 : 3), JSON.stringify(who))

      // The hero headline: each sentence starts on its own line, and no word is wider than the screen.
      const headline = await page.evaluate(() => {
        const h1 = document.querySelector('h1')
        const [a, b] = ['headline-line', 'headline-emphasis'].map((t) => h1.querySelector(`[data-testid="${t}"]`).getBoundingClientRect())
        return { ownLines: b.top >= a.bottom - 1, fits: h1.scrollWidth <= h1.clientWidth + 1 }
      })
      check(`${label}: the hero headline's two sentences each start a line, and nothing in it is cut off`, headline.ownLines && headline.fits, JSON.stringify(headline))
      // Every section heading fits the screen (long uppercase words once ran past the edge at 320px).
      const tooWide = await page.$$eval('main h1, main h2', (els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.slice(0, 30)))
      check(`${label}: every heading fits the screen`, tooWide.length === 0, tooWide.join(' | '))

      // Load every lazy image, then check each one decoded.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 500) {
          window.scrollTo(0, y)
          await new Promise((r) => setTimeout(r, 30))
        }
      })
      const imgs = await page.$$eval('main img', (els) =>
        Promise.all(els.map((img) => (img.complete ? img.naturalWidth : new Promise((ok) => img.addEventListener('load', () => ok(img.naturalWidth), { once: true }))))),
      )
      // Thirteen pictures from the site-media bucket (the hook's screen, the frustration, the work, two comparison photos, three creator
      // photos, where we're going, four app screens) and the founder photo.
      check(`${label}: every image loads (fourteen: thirteen homepage pictures and the founder photo)`, imgs.length === 14 && imgs.every((w) => w > 0), imgs.join(','))
      const placed = await page.evaluate(() => ['#hero [data-testid="hero-frustration"]', '#why [data-testid="why-picture"]', '#where [data-testid="where-picture"]'].map((s) => document.querySelector(`${s} img`)?.getAttribute('data-picture')))
      check(`${label}: the frustration, the work and where we're going each sit in their section`, placed.join() === 'frustrated,hustle,together', placed.join())

      const disclosures = await Promise.all(
        ['hero-small-print', 'where-disclosure', 'how-screen-label', 'how-reach', 'pilot-details', 'invitation-disclosure', 'people-note'].map((t) => page.getByTestId(t).isVisible()),
      )
      check(`${label}: each limitation is visible beside its claim, and the full pilot details near signup`, disclosures.every(Boolean))

      // HOW: seven steps, four of them with a different app screen, each fully on screen; the sample data label sits under them.
      const screens = await page.$$eval('#how ol > li[data-testid^="how-step-"]', (lis) =>
        lis.filter((li) => li.querySelector('img')).map((li) => {
          const vw = document.documentElement.clientWidth
          const img = li.querySelector('img')
          const r = img.getBoundingClientRect()
          return { id: li.getAttribute('data-testid'), src: img.getAttribute('src'), kind: img.getAttribute('data-kind'), fits: r.left >= -0.5 && r.right <= vw + 0.5 }
        }),
      )
      check(`${label}: the four app screens are on the page, all different`, screens.map((x) => x.id).join() === 'how-step-reach,how-step-credit,how-step-insights,how-step-split' && new Set(screens.map((x) => x.src)).size === 4, screens.map((x) => x.id).join())
      check(`${label}: each screen fits the screen and is an app screen with sample data`, screens.every((x) => x.fits && x.kind === 'app-screen'), JSON.stringify(screens))

      const steps = await page.$$eval('#how ol > li[data-testid^="how-step-"]', (lis) => lis.map((li) => li.querySelector('h3').textContent + (/Planned/.test(li.textContent) ? ' (Planned)' : '')))
      check(`${label}: seven steps, and only memberships marked Planned`, steps.length === 7 && steps.filter((t) => t.endsWith('(Planned)')).join() === 'Build recurring income. (Planned)', steps.join(' | '))

      // The official logo, the same file everywhere: header and footer (the sections are joined by waves, not logo seams).
      const logos = await page.$$eval('img[data-testid="splitpost-logo"]', (els) => els.map((e) => ({ src: e.getAttribute('src'), w: e.naturalWidth, box: Math.round(e.getBoundingClientRect().width), ratio: e.getBoundingClientRect().width / e.getBoundingClientRect().height })))
      check(`${label}: one logo file, used in the header and footer`, logos.length >= 2 && new Set(logos.map((l) => l.src)).size === 1 && logos.every((l) => l.w > 0), `${logos.length} logos, ${new Set(logos.map((l) => l.src)).size} sources`)
      check(`${label}: the logo keeps its proportions everywhere`, logos.every((l) => Math.abs(l.ratio - 1) < 0.02), logos.map((l) => l.ratio.toFixed(2)).join())
      await ctx.close()
    }

    // 5b1. The hero on phones (founder decision, Dec 29): the headline, then the app's reaction screen with the
    //      credited original labelled, then the words, the buttons and the disclosure. The screen and label stay upright and fully on
    //      screen with a margin on both sides, and the screen begins within the first screen of a standard phone.
    for (const width of [320, 360, 390, 430]) {
      const ctx = await newContext(browser, { viewport: { width, height: 844 } })
      const page = await ctx.newPage()
      await page.goto(`${BASE}/`)
      await page.evaluate(() => document.fonts.ready)
      const r = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth
        const scene = document.querySelector('[data-testid="hero-scene"]')
        const box = (el) => el.getBoundingClientRect()
        const parts = [scene.querySelector('img'), ...scene.querySelectorAll('[data-testid^="hero-badge-"]')].map(box)
        const tilted = [scene, ...scene.querySelectorAll('*')].some((el) => { const t = getComputedStyle(el).transform; return t !== 'none' && !/^matrix\(1, 0, 0, 1,/.test(t) })
        const top = (sel) => box(document.querySelector(sel)).top
        const order = ['#hero h1', '[data-testid="hero-scene"]', '[data-testid="hero-value"]', '[data-testid="hero-actions"]', '[data-testid="hero-small-print"]'].map(top)
        return {
          vw,
          tilted,
          badges: parts.length - 1,
          left: Math.round(Math.min(...parts.map((p) => p.left))),
          right: Math.round(vw - Math.max(...parts.map((p) => p.right))),
          stacked: order.every((y, i) => i === 0 || y > order[i - 1]),
          sceneTop: Math.round(box(scene).top),
        }
      })
      check(`${width}px: the hero's screen and its label stay upright`, !r.tilted && r.badges === 1, JSON.stringify(r))
      check(`${width}px: the hero's screen and labels fit on screen with a margin on both sides`, r.left >= 16 && r.right >= 16, JSON.stringify(r))
      check(`${width}px: headline, the split screen, the words, the buttons, then the disclosure, top to bottom`, r.stacked, JSON.stringify(r))
      check(`${width}px: the split screen begins on the first screen`, r.sceneTop < 844 - 200, JSON.stringify(r))
      await ctx.close()
    }

    // 5b2. The logo's derivatives are served as real files (not the app shell), with image types.
    {
      const ctx = await newContext(browser, { viewport: { width: 390, height: 844 } })
      const page = await ctx.newPage()
      for (const [path, type] of [
        ['/favicon.svg', 'image/svg+xml'],
        ['/favicon.ico', 'image/'],
        ['/media/brand/apple-touch-icon.png', 'image/png'],
        ['/media/brand/icon-192.png', 'image/png'],
        ['/media/brand/app-icon-192.png', 'image/png'],
        ['/media/brand/icon-512.png', 'image/png'],
        ['/media/brand/icon-maskable-512.png', 'image/png'],
        ['/media/brand/og-image.png', 'image/png'],
        ['/media/brand/share-card.jpg', 'image/jpeg'],
      ]) {
        const res = await page.request.get(`${BASE}${path}`)
        const ct = res.headers()['content-type'] || ''
        check(`logo file ${path} is served as an image`, res.ok() && ct.startsWith(type), `${res.status()} ${ct}`)
      }
      const manifest = await page.request.get(`${BASE}/media/brand/site.webmanifest`)
      check('the web manifest is served and names Splitpost', manifest.ok() && (await manifest.text()).includes('"Splitpost"'), String(manifest.status()))
      await ctx.close()
    }

    // 5c. Link audit, as a first-time visitor on desktop and on a phone: follow
    //     every link on the public pages. Each one must
    //     land somewhere that works, show Splitpost (never Crevant) in its text
    //     and title, and every #anchor must exist on the page it points to.
    for (const [label, options] of [
      ['desktop', { viewport: { width: 1280, height: 900 } }],
      ['phone', { ...devices['iPhone 13'] }],
    ]) {
      const ctx = await newContext(browser, options)
      const page = await ctx.newPage()
      page.on('pageerror', (e) => problems.push(`${label} audit: ${e.message}`))
      const queue = ['/', '/join', '/request-invite', '/privacy']
      const seen = new Set()
      const hashes = []
      const external = new Set()
      const bad = []
      while (queue.length && seen.size < 80) {
        const p = queue.shift()
        if (seen.has(p)) continue
        seen.add(p)
        const res = await page.goto(BASE + p, { waitUntil: 'networkidle' }).catch(() => null)
        const info = await page.evaluate(() => ({
          title: document.title,
          text: document.body.innerText,
          links: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')),
        }))
        if (!res || res.status() >= 400) bad.push(`${p}: HTTP ${res ? res.status() : 'error'}`)
        if (/Page not found/.test(info.text)) bad.push(`${p}: not found`)
        if (/crevant/i.test(info.text) || /crevant/i.test(info.title)) bad.push(`${p}: shows Crevant`)
        if (!/Splitpost/.test(info.title)) bad.push(`${p}: title "${info.title}"`)
        for (const href of info.links) {
          if (/^https?:/.test(href)) {
            external.add(href)
            continue
          }
          const u = new URL(href, BASE + p)
          if (u.origin !== new URL(BASE).origin) continue
          if (u.hash) hashes.push([u.pathname, u.hash.slice(1)])
          const next = u.pathname + u.search
          if (!seen.has(next)) queue.push(next)
        }
      }
      for (const [path, id] of [...new Map(hashes.map((h) => [h.join('#'), h])).values()]) {
        await page.goto(BASE + path, { waitUntil: 'networkidle' })
        if (!(await page.locator(`[id="${id}"]`).count())) bad.push(`${path}#${id}: no such anchor`)
      }
      check(`${label}: link audit of ${seen.size} pages: every link works and shows Splitpost`, bad.length === 0, bad.slice(0, 5).join(' | '))
      // The member app's sign-in page and Community Standards are the only approved outside links.
      const outside = [...external].filter((h) => h !== MEMBER_SIGN_IN && h !== COMMUNITY_STANDARDS)
      check(`${label}: no links to outside sites from the public pages, except the member sign-in page and the Community Standards`, outside.length === 0, outside.join(', '))
      check(`${label}: the member sign-in page is linked from the public pages`, external.has(MEMBER_SIGN_IN))
      check(`${label}: the Community Standards are linked from the homepage`, external.has(COMMUNITY_STANDARDS))
      await ctx.close()
    }

    // 5c2. Every "Join the Waitlist" button, on desktop and on a phone
    //      (including the phone's sticky bar), opens /join on this same site,
    //      so a Preview never sends visitors to another deployment.
    for (const [label, options] of [
      ['desktop', { viewport: { width: 1280, height: 900 } }],
      ['phone', { ...devices['iPhone 13'] }],
    ]) {
      const ctx = await newContext(browser, options)
      const page = await ctx.newPage()
      await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
      const ctas = page.getByRole('link', { name: /waitlist opens soon/i, includeHidden: true })
      const total = await ctas.count()
      const hrefs = await ctas.evaluateAll((as) => as.map((a) => a.href))
      const wrong = hrefs.filter((h) => h !== `${new URL(BASE).origin}/join`)
      check(`${label}: all ${total} waitlist buttons point to /join on this site`, total >= 4 && wrong.length === 0, wrong.join(', '))
      const failed = []
      let clicked = 0
      for (let i = 0; i < total; i++) {
        await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
        const link = page.getByRole('link', { name: /waitlist opens soon/i, includeHidden: true }).nth(i)
        // The phone's sticky bar slides in (and becomes focusable) only once
        // the hero has scrolled away; until then it is off screen.
        if ((await link.getAttribute('tabindex')) === '-1') {
          if (label !== 'phone') continue
          // Scroll just past the hero, however tall it is (UX-004-01 made the phone hero taller than the old fixed 1400 px).
          const pastHero = await page.evaluate(() => Math.ceil(document.getElementById('hero').getBoundingClientRect().bottom) + 200)
          await page.mouse.wheel(0, Math.max(1400, pastHero))
          await page.waitForFunction((el) => el.getAttribute('tabindex') === '0', await link.elementHandle(), { timeout: 3000 }).catch(() => {})
          if ((await link.getAttribute('tabindex')) !== '0') { failed.push(`link ${i + 1} (sticky bar) never appeared`); continue }
          await page.waitForTimeout(400)
        } else {
          await link.scrollIntoViewIfNeeded({ timeout: 1500 }).catch(() => {})
        }
        if (!(await link.isVisible())) continue
        clicked++
        await link.click()
        await page.waitForURL(`${BASE}/join`, { timeout: 5000 }).catch(() => {})
        const here = page.url()
        const heading = await shows(page.getByRole('heading', { level: 1, name: 'Be part of the beginning.' }), 3000)
        if (here !== `${BASE}/join` || !heading) failed.push(`link ${i + 1} went to ${here}`)
      }
      check(`${label}: clicking each of the ${clicked} visible waitlist buttons opens this site's /join page`, clicked >= 4 && failed.length === 0, failed.join(' | '))
      await ctx.close()
    }

    // 5c3. Every "Discover Splitpost" button, on desktop and on a phone, from
    //      the homepage and from /join, opens the homepage introduction
    //      ("Why Splitpost exists") on this site, never the old sample tour.
    //      (Since the final website brief, /join has no "See how Splitpost
    //      works" card, so a phone has just the hero button.)
    for (const [label, options] of [
      ['desktop', { viewport: { width: 1280, height: 900 } }],
      ['phone', { ...devices['iPhone 13'] }],
    ]) {
      const ctx = await newContext(browser, options)
      const page = await ctx.newPage()
      const failed = []
      let clicked = 0
      for (const start of ['/', '/join']) {
        await page.goto(`${BASE}${start}`, { waitUntil: 'networkidle' })
        const total = await page.getByRole('link', { name: 'Discover Splitpost', exact: true, includeHidden: true }).count()
        for (let i = 0; i < total; i++) {
          await page.goto(`${BASE}${start}`, { waitUntil: 'networkidle' })
          const link = page.getByRole('link', { name: 'Discover Splitpost', exact: true, includeHidden: true }).nth(i)
          const href = await link.evaluate((a) => a.href)
          if (href !== `${new URL(BASE).origin}/#why`) failed.push(`${start} link ${i + 1} points to ${href}`)
          await link.scrollIntoViewIfNeeded({ timeout: 1500 }).catch(() => {})
          if (!(await link.isVisible())) continue
          clicked++
          await link.click()
          await page.waitForURL(`${BASE}/#why`, { timeout: 5000 }).catch(() => {})
          const heading = page.locator('#why-title')
          await page.waitForTimeout(800)
          const box = await heading.boundingBox()
          const vh = page.viewportSize().height
          const inView = !!box && box.y < vh && box.y + box.height > 0
          const tour = await page.getByText('Sample tour.').count()
          if (page.url() !== `${BASE}/#why` || !inView || tour) failed.push(`${start} link ${i + 1}: ${page.url()}${inView ? '' : ', introduction not on screen'}${tour ? ', showed the sample tour' : ''}`)
        }
      }
      check(`${label}: each of the ${clicked} visible Discover Splitpost buttons (homepage and /join) opens the introduction on this site`, clicked >= (label === 'phone' ? 1 : 3) && failed.length === 0, failed.join(' | '))
      await ctx.close()
    }

    // 5c4. Repeated clicks, as people really use the page (no reload between
    //      them): Discover Splitpost, then back to the top, then Discover
    //      again, then the footer's How It Works. Each one must scroll to the
    //      introduction. (A second click to the same #section used to do
    //      nothing.)
    for (const [label, options] of [
      ['desktop', { viewport: { width: 1280, height: 900 } }],
      ['phone', { ...devices['iPhone 13'] }],
    ]) {
      const ctx = await newContext(browser, options)
      const page = await ctx.newPage()
      await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
      const onScreen = async (id = '#why-title') => {
        await page.waitForTimeout(700)
        const box = await page.locator(id).boundingBox()
        return !!box && box.y >= -5 && box.y < page.viewportSize().height
      }
      const hero = page.locator('[data-testid="hero-actions"]').getByRole('link', { name: 'Discover Splitpost' })
      const results = []
      await hero.click()
      results.push(['first Discover click', await onScreen()])
      await page.evaluate(() => window.scrollTo(0, 0))
      await hero.click()
      results.push(['second Discover click', await onScreen()])
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.getByRole('contentinfo').getByRole('link', { name: 'How It Works' }).click()
      results.push(['footer How It Works', await onScreen('#how-title')])
      const missed = results.filter(([, ok]) => !ok).map(([n]) => n)
      check(`${label}: Discover Splitpost and How It Works scroll to the introduction on every click, not just the first`, missed.length === 0, missed.join(', '))
      await ctx.close()
    }

    // 5d. Image quality on high-density screens: every image on the homepage
    //     and /join loads, and none is shown more than 1.25x larger than its
    //     real pixels (which is when photos start to look soft or blurry).
    for (const [label, viewport] of [
      ['desktop', { width: 1440, height: 900 }],
      ['phone', { width: 390, height: 844 }],
    ]) {
      const ctx = await newContext(browser, { viewport, deviceScaleFactor: 2 })
      const page = await ctx.newPage()
      const issues = []
      for (const path of ['/', '/join']) {
        // 'load', not 'networkidle': a slow third-party font request must not
        // stall the check. Whether each image finished loading is checked below.
        await page.goto(`${BASE}${path}`, { waitUntil: 'load' })
        // Bounded: at most 200 steps, and 30 seconds, so a page that keeps
        // growing or a stalled browser fails clearly instead of hanging the job.
        const scrolled = await Promise.race([
          page.evaluate(async () => {
            for (let y = 0, n = 0; y < document.body.scrollHeight && n < 200; y += 400, n++) {
              window.scrollTo(0, y)
              await new Promise((r) => setTimeout(r, 30))
            }
            return true
          }),
          new Promise((r) => setTimeout(() => r(false), 30000)),
        ])
        if (!scrolled) {
          issues.push(`${path}: scrolling through the page did not finish within 30 seconds`)
          continue
        }
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
        // Lazy images below the fold: give each one up to 10 seconds to finish.
        await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 10000 }).catch(() => {})
        const rows = await page.$$eval('img', (imgs) =>
          imgs.map((i) => {
            const r = i.getBoundingClientRect()
            const fit = getComputedStyle(i).objectFit
            // With a srcset, naturalWidth is density-adjusted; use the chosen file's real pixel width instead.
            const chosen = (i.getAttribute('srcset') || '').split(',').map((c) => c.trim().split(/\s+/)).find(([u]) => i.currentSrc.endsWith(u))
            if (chosen && /^\d+w$/.test(chosen[1] || '')) {
              const fileW = parseInt(chosen[1], 10)
              const fileH = (fileW * i.naturalHeight) / i.naturalWidth
              const s = fit === 'cover' ? Math.max(r.width / fileW, r.height / fileH) : r.width / fileW
              return { src: i.currentSrc, ok: i.complete && i.naturalWidth > 0, upscale: s * 2, shown: r.width > 0 }
            }
            const scale =
              fit === 'cover' ? Math.max(r.width / i.naturalWidth, r.height / i.naturalHeight) : fit === 'contain' ? Math.min(r.width / i.naturalWidth, r.height / i.naturalHeight) : r.width / i.naturalWidth
            return { src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0, upscale: scale * 2, shown: r.width > 0 }
          }),
        )
        for (const r of rows) {
          if (!r.ok) issues.push(`${path}: ${r.src} did not load`)
          // Vector images (the SVG logo) stay sharp at any size, so only raster images are checked for upscaling.
          else if (r.shown && !/^data:image\/svg|\.svg(\?|$)/.test(r.src || '') && r.upscale > 1.25) issues.push(`${path}: ${r.src} upscaled ${r.upscale.toFixed(2)}x`)
        }
      }
      check(`${label}: every image loads and stays sharp on a high-density screen`, issues.length === 0, issues.slice(0, 5).join(' | '))
      await ctx.close()
    }

    // 6. Nothing reached Supabase or any other outside service.
    const outside = [...new Set(requests.map((u) => new URL(u).hostname))].filter((h) => h !== new URL(BASE).hostname && !ALLOWED_THIRD_PARTY.includes(h))
    check('no request left this site (fonts aside)', outside.length === 0, outside.join(', '))
    check('no request to Supabase', !requests.some((u) => /supabase\.(co|com)/.test(u)))

    // 7. The security headers caused no errors (CSP violations are console errors).
    check('no console errors, including Content Security Policy violations', problems.length === 0, problems.slice(0, 3).join(' | '))
  } finally {
    await browser.close()
  }
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED')
  process.exit(failures ? 1 : 0)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
