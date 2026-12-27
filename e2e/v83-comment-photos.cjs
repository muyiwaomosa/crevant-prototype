// TEST ONLY: Splitpost v8.3 photos in comments in a real browser, on the local screenshot harness (premium scenario,
// &cp=1: comment_photos on, sample data and repo photos only; e2e/harness/signature/v83commentPhotos.ts). It opens the
// thread with landscape, portrait and reply photos (light and dark), attaches a photo in the composer, sends it with
// the staged progress, opens the viewer and closes it with Esc and with a downward swipe, and shows the daily limit
// error (&cpfail=limit). Runs axe (WCAG 2.2 AA) on the thread, the tray and the viewer. Usage:
//
//   node_modules/.bin/vite build --config e2e/harness/signature.vite.config.ts
//   node_modules/.bin/vite preview --config e2e/harness/signature.vite.config.ts --host 127.0.0.1 --port 4181
//   HARNESS_URL=http://127.0.0.1:4181 OUT=/some/dir node e2e/v83-comment-photos.cjs
//
// Every check prints PASS or FAIL; the process exits non zero on any failure. Screenshots go to OUT.
'use strict'
const { chromium } = require('playwright')
const path = require('node:path')
const { mkdirSync, readFileSync } = require('node:fs')

const BASE = process.env.HARNESS_URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE || '')) throw new Error('Set HARNESS_URL to the local harness, for example http://127.0.0.1:4181')
const OUT = process.env.OUT || path.join(__dirname, '..', 'e2e-dist', 'v83-comment-photos')
mkdirSync(OUT, { recursive: true })
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
const PHOTO = path.join(__dirname, '..', 'public', 'media', 'tour', 'posts', 'kofi-harvest.jpg')
const POST = '/app/post/00000000-0000-4000-b000-000000000002'
const Q = '?sp=premium&v3=1&px=1&cp=1'

let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
async function axe(page, name, scope) {
  await page.addScriptTag({ content: AXE })
  const v = await page.evaluate(async (sel) => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(sel ? document.querySelector(sel) : document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })
    return r.violations.map((x) => `${x.id} (${x.nodes.length}): ${x.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
  }, scope)
  check(`axe: ${name}`, v.length === 0, v.join('; '))
}
async function open(browser, theme, extra = '') {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  await context.addInitScript((t) => window.localStorage.setItem('splitpost.theme', t), theme)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto(`${BASE}${POST}${Q}${extra}`)
  await page.waitForFunction(() => {
    const l = [...document.querySelectorAll('[data-testid="comment-photo"] img')]
    return l.length >= 3 && l.every((i) => i.complete && i.naturalWidth > 0)
  }, null, { timeout: 15000 })
  return { context, page, errors }
}

;(async () => {
  const browser = await chromium.launch()
  for (const theme of ['light', 'dark']) {
    const { context, page, errors } = await open(browser, theme)
    const shapes = await page.$$eval('[data-testid="comment"]', (rows) =>
      rows.flatMap((r) => {
        const p = r.querySelector(':scope [data-testid="comment-photo"]')
        return p && p.closest('[data-testid="comment"]') === r ? [[r.getAttribute('data-comment-id').slice(-3), p.getAttribute('data-shape'), Math.round(p.getBoundingClientRect().width)]] : []
      }),
    )
    check(`${theme}: landscape 200, portrait 148, reply portrait 140`, JSON.stringify(shapes) === JSON.stringify([['831', 'landscape', 200], ['833', 'portrait', 140], ['832', 'portrait', 148]]), JSON.stringify(shapes))
    check(`${theme}: no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await page.getByTestId('comment-photo').first().scrollIntoViewIfNeeded()
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(OUT, `thread-${theme}.png`) })
    // The thread itself (the reactions rail above it is an earlier screen, checked by its own suite).
    await axe(page, `${theme} thread`, '[data-testid="conversation-threads"]')
    check(`${theme}: no console errors`, errors.length === 0, errors.join('; ').slice(0, 300))
    await context.close()
  }

  // The composer, sending and the viewer (light).
  {
    const { context, page, errors } = await open(browser, 'light')
    check('the photo button is labelled', (await page.getByTestId('comment-photo-button').first().getAttribute('aria-label')) === 'Add a photo')
    await page.getByTestId('comment-photo-input').first().setInputFiles(PHOTO)
    const tray = page.getByTestId('comment-photo-tray').first()
    await tray.waitFor()
    check('the tray shows Photo added and the audience note', /Photo added/.test(await tray.innerText()) && /Everyone who can see this post can see it\./.test(await tray.innerText()))
    await page.screenshot({ path: path.join(OUT, 'composer-attached.png') })
    await axe(page, 'composer tray', '[data-testid="composer-tray"]')
    await page.getByTestId('comment-photo-describe').click()
    await page.getByTestId('comment-photo-description-input').fill('Greens from the market')
    await page.getByTestId('comment-photo-description-input').press('Enter')
    await page.getByLabel('Write a comment').first().fill('Look what I found')
    await page.getByRole('button', { name: 'Comment', exact: true }).click()
    await page.getByTestId('comment-photo-sending').waitFor()
    check('sending shows progress and Cancel', (await page.getByTestId('comment-photo-cancel').count()) === 1 && (await page.getByRole('progressbar').count()) >= 1)
    await page.screenshot({ path: path.join(OUT, 'composer-sending.png') })
    await page.getByTestId('comment-photo-tray').waitFor({ state: 'detached', timeout: 10000 })
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="comment-photo"]').length === 4)
    check('the new photo comment is in the thread', (await page.getByText('Look what I found').count()) >= 1)

    const opener = page.getByTestId('comment-photo-open').first()
    await opener.click()
    const viewer = page.getByTestId('comment-photo-viewer')
    await viewer.waitFor()
    await page.waitForTimeout(300)
    await page.screenshot({ path: path.join(OUT, 'viewer.png') })
    check('the viewer offers Reply, Copy link and Report', (await viewer.getByTestId('comment-photo-reply').count()) === 1 && (await viewer.getByTestId('comment-photo-copy').count()) === 1 && /Report/.test(await viewer.innerText()))
    await axe(page, 'viewer', '[data-testid="comment-photo-viewer"]')
    await page.keyboard.press('Escape')
    check('Esc closes the viewer', (await viewer.count()) === 0)
    await opener.click()
    await viewer.waitFor()
    const box = await viewer.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + 300)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + 360, { steps: 3 })
    await page.mouse.move(box.x + box.width / 2, box.y + 460, { steps: 3 })
    await page.mouse.up()
    await page.waitForTimeout(200)
    check('a downward swipe closes the viewer', (await viewer.count()) === 0)
    check('composer and viewer: no console errors', errors.length === 0, errors.join('; ').slice(0, 300))
    await context.close()
  }

  // The daily limit.
  {
    const { context, page } = await open(browser, 'light', '&cpfail=limit')
    await page.getByTestId('comment-photo-input').first().setInputFiles(PHOTO)
    await page.getByTestId('comment-photo-tray').first().waitFor()
    await page.getByLabel('Write a comment').first().fill('Same trail!')
    await page.getByRole('button', { name: 'Comment', exact: true }).click()
    const note = page.getByTestId('comment-photo-error')
    await note.waitFor({ timeout: 10000 })
    check('the limit says Photo not sent and offers Send words only', /Photo not sent: daily limit reached/.test(await note.innerText()) && (await page.getByTestId('comment-photo-words-only').count()) === 1)
    await page.screenshot({ path: path.join(OUT, 'limit.png') })
    await page.getByTestId('comment-photo-words-only').click()
    await page.getByText('Same trail!', { exact: true }).first().waitFor({ timeout: 5000 }).catch(() => {})
    check('Send words only posts the words', (await page.getByText('Same trail!', { exact: true }).count()) >= 1)
    await context.close()
  }
  await browser.close()
  console.log(failures ? `${failures} failed` : 'All passed')
  process.exit(failures ? 1 : 0)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
