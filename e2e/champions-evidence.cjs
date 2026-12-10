// TEST ONLY: SP-UX-002 v1.3 S7 Community Champions evidence in the real Champions page (e2e/harness/champions),
// backed by the LOCAL throwaway database seeded by scripts/db/champions-evidence.sh (synthetic test members only;
// never Staging or Production, no Supabase cloud). Run through scripts/e2e/champions-evidence.sh.
//
// Every Champions read and preference change from the page is executed as the signed-in synthetic member against
// public.app_champions / public.app_champions_set_show in that database (psql, one transaction per call, role
// authenticated with the member's JWT claims, as PostgREST would). At 390x844 and 1440x900 (device scale 2):
// populated weekly, monthly and all-time tabs; every tab visit reads the server again (never cached); another member
// opting out disappears on the next load with positions renumbered and no gap; the viewer's own switch hides them at
// once; opting back in restores. Screenshots go to SCREENSHOT_DIR (default e2e-dist/champions-evidence, never
// committed). Prints PASS/FAIL lines.
'use strict'
const { chromium } = require('playwright')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { mkdirSync } = require('node:fs')

const BASE = process.env.HARNESS_URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE || '')) throw new Error('Set HARNESS_URL to the local harness, for example http://127.0.0.1:4187')
const DB = process.env.CHAMPIONS_EVIDENCE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/champions_evidence'
if (!/^postgresql:\/\/[^@]+@(127\.0\.0\.1|localhost):\d+\/[a-z_][a-z0-9_]*$/.test(DB) || /supabase\.(co|com)/.test(DB)) {
  throw new Error('CHAMPIONS_EVIDENCE_URL must be a local throwaway database')
}
const OUT = process.env.SCREENSHOT_DIR || path.join(__dirname, '..', 'e2e-dist', 'champions-evidence')
mkdirSync(OUT, { recursive: true })

const uid = (n) => {
  if (!/^\d{2}$/.test(n)) throw new Error('bad member')
  return `00000000-0000-4000-8000-00000ce000${n}`
}
let reads = 0
/** One call as a member in the local database: read a period, or set the preference. */
function asMember(n, call, arg) {
  let sql
  if (call === 'read') {
    if (!['week', 'month', 'all'].includes(arg)) throw new Error('bad period')
    sql = `select public.app_champions('${arg}')::text`
    reads += 1
  } else if (call === 'set') {
    if (typeof arg !== 'boolean') throw new Error('bad choice')
    sql = `select public.app_champions_set_show(${arg})::text`
  } else throw new Error('bad call')
  const claims = JSON.stringify({ sub: uid(n), role: 'authenticated' })
  const script = `begin;\nselect set_config('request.jwt.claims', '${claims}', true) is null;\nset local role authenticated;\n${sql};\ncommit;\n`
  const out = execFileSync('psql', [DB, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1'], { input: script, encoding: 'utf8' })
  const last = out.trim().split('\n').pop()
  const j = JSON.parse(last)
  return call === 'set' ? j.show_in_champions : j
}

const results = []
function check(cond, what, detail) {
  results.push({ ok: !!cond, what })
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}${cond || !detail ? '' : ' :: ' + detail}`)
}
async function board(page) {
  await page.waitForSelector('[data-testid="champions-me"]')
  return page.evaluate(() => ({
    me: document.querySelector('[data-testid="champions-me"]')?.textContent ?? '',
    show: document.querySelector('[data-testid="champions-show"]')?.getAttribute('aria-checked'),
    rows: [...document.querySelectorAll('[data-testid="champions-list"] li')].map((li) => {
      const s = li.querySelectorAll(':scope > span')
      return [Number(s[0].textContent), s[2].textContent, Number(s[3].textContent.replace(/[^\d]/g, ''))]
    }),
  }))
}
const contiguous = (rows) => rows.every((r, i) => r[0] === i + 1)
const dbRows = (n, period) => asMember(n, 'read', period).rows.map((r) => [r.position, r.display_name, Number(r.points)])
async function tab(page, label) {
  await page.getByRole('tab', { name: label }).click()
  await page.waitForFunction((l) => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent === l, label)
  await page.waitForSelector('[data-testid="champions-list"], [data-testid="champions-empty"]')
  await page.waitForTimeout(250)
}
async function shot(page, name) {
  // Whole page in one picture with the fixed header and tab bar where a person sees them: grow the viewport to the
  // page height (a fullPage capture leaves fixed elements mid-page), then restore it.
  const file = path.join(OUT, `${name}.png`)
  const size = page.viewportSize()
  await page.evaluate(() => window.scrollTo(0, 0))
  const h = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, h) })
  await page.waitForTimeout(250)
  await page.screenshot({ path: file })
  await page.setViewportSize(size)
  return file
}

;(async () => {
  const browser = await chromium.launch()
  const shots = []
  try {
    for (const [vp, size] of [
      ['mobile', { width: 390, height: 844 }],
      ['desktop', { width: 1440, height: 900 }],
    ]) {
      // Start from the seeded state: everyone in it opted in.
      asMember('12', 'set', true)
      asMember('17', 'set', true)
      const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 2 })
      const page = await ctx.newPage()
      const errors = []
      page.on('pageerror', (e) => errors.push(String(e)))
      await page.exposeFunction('__championsDb', (n, call, arg) => asMember(n, call, arg))
      await page.goto(`${BASE}/app/split/champions?as=17`)
      await page.waitForSelector('[data-testid="champions-list"]')
      await page.waitForTimeout(300)

      // Populated: weekly, monthly, all-time.
      let b = await board(page)
      check(b.rows.length === 10 && contiguous(b.rows), `${vp}: weekly tab populated with 10 opted-in test members, positions 1..10`, JSON.stringify(b.rows))
      check(JSON.stringify(b.rows) === JSON.stringify(dbRows('17', 'week')), `${vp}: weekly rows on screen equal app_champions('week') from the local database`)
      check(/#7/.test(b.me) && /120 verified points this week/.test(b.me), `${vp}: viewer Test Champion 07 sees "#7, 120 verified points this week"`, b.me)
      check(!b.rows.some((r) => /No Preference|Opted Out|Founder|Held Week/.test(r[1])), `${vp}: no-preference, opted-out, team and held-week members are not shown`)
      shots.push(await shot(page, `${vp}-01-weekly-before`))
      await tab(page, 'Monthly')
      b = await board(page)
      check(b.rows.length >= 10 && contiguous(b.rows) && JSON.stringify(b.rows) === JSON.stringify(dbRows('17', 'month')), `${vp}: monthly tab populated, equal to the database, positions contiguous`, JSON.stringify(b.rows))
      shots.push(await shot(page, `${vp}-02-monthly`))
      await tab(page, 'All-time')
      b = await board(page)
      check(b.rows.length === 11 && contiguous(b.rows) && JSON.stringify(b.rows) === JSON.stringify(dbRows('17', 'all')), `${vp}: all-time tab populated (11), equal to the database, positions contiguous`, JSON.stringify(b.rows))
      shots.push(await shot(page, `${vp}-03-all-time`))

      // Never cached: each tab visit reads the server again.
      await tab(page, 'Weekly')
      const r0 = reads
      await tab(page, 'Monthly')
      await tab(page, 'Weekly')
      check(reads - r0 >= 2, `${vp}: never cached: revisiting tabs read the server again each time (${reads - r0} fresh reads for 2 visits)`)

      // Another member (Test Champion 02) turns "show in Champions" off; NO refresh. Next load in the open page (tab
      // switch, no reload), then a full reload.
      check(asMember('12', 'set', false) === false, `${vp}: Test Champion 02 turns show in Champions off (as that member, in the database)`)
      await tab(page, 'Monthly')
      await tab(page, 'Weekly')
      b = await board(page)
      check(!b.rows.some((r) => r[1] === 'Test Champion 02') && b.rows.length === 9 && contiguous(b.rows),
        `${vp}: on the very next load (tab switch, no page reload, no refresh) Test Champion 02 is gone, 9 rows, positions 1..9 with no gap`, JSON.stringify(b.rows))
      check(b.rows[1] && b.rows[1][1] === 'Test Champion 03' && b.rows[1][0] === 2 && /#6/.test(b.me), `${vp}: Test Champion 03 moved up to #2; the viewer moved up to #6`, JSON.stringify(b.rows) + ' ' + b.me)
      await page.reload()
      await page.waitForSelector('[data-testid="champions-list"]')
      await page.waitForTimeout(300)
      b = await board(page)
      check(!b.rows.some((r) => r[1] === 'Test Champion 02') && contiguous(b.rows), `${vp}: after a full reload Test Champion 02 is still gone, positions contiguous`)
      shots.push(await shot(page, `${vp}-04-weekly-after-other-member-opted-out`))

      // The viewer's own switch.
      await page.locator('[data-testid="champions-show"]').click()
      await page.waitForFunction(() => document.querySelector('[data-testid="champions-show"]')?.getAttribute('aria-checked') === 'false')
      await page.waitForTimeout(300)
      b = await board(page)
      check(b.show === 'false' && /hidden from rankings/.test(b.me) && !b.rows.some((r) => r[1] === 'Test Champion 07') && b.rows.length === 8 && contiguous(b.rows),
        `${vp}: viewer turns the switch off: shown as hidden, gone from the list at once, 8 rows, positions 1..8`, JSON.stringify(b))
      check(!dbRows('11', 'week').some((r) => r[1] === 'Test Champion 07'), `${vp}: and another member (Test Champion 01) no longer sees the viewer on their next read`)
      shots.push(await shot(page, `${vp}-05-weekly-viewer-switched-off`))

      // Back on.
      await page.locator('[data-testid="champions-show"]').click()
      await page.waitForFunction(() => document.querySelector('[data-testid="champions-show"]')?.getAttribute('aria-checked') === 'true')
      await page.waitForFunction(() => /#\d/.test(document.querySelector('[data-testid="champions-me"]')?.textContent ?? ''))
      b = await board(page)
      check(b.rows.some((r) => r[1] === 'Test Champion 07') && /#6/.test(b.me) && contiguous(b.rows), `${vp}: viewer turns it back on: reappears at #6 at once`, JSON.stringify(b))
      asMember('12', 'set', true)
      await tab(page, 'Monthly')
      await tab(page, 'Weekly')
      b = await board(page)
      check(b.rows.length === 10 && b.rows[2][1] === 'Test Champion 02' && /#7/.test(b.me) && contiguous(b.rows),
        `${vp}: Test Champion 02 opts back in: reappears at #3 on the next load, viewer back to #7`, JSON.stringify(b.rows))
      shots.push(await shot(page, `${vp}-06-weekly-everyone-back`))

      check(errors.length === 0, `${vp}: no page errors`, errors.join(' | '))
      await ctx.close()
    }
  } finally {
    await browser.close()
  }
  const failed = results.filter((r) => !r.ok).length
  console.log(`Screenshots (${shots.length}):\n${shots.map((s) => '  ' + s).join('\n')}`)
  console.log(failed ? `RESULT: FAIL (${failed} failed, ${results.length - failed} passed)` : `RESULT: PASS (${results.length} browser checks)`)
  process.exit(failed ? 1 : 0)
})().catch((e) => {
  console.error(e)
  console.log('RESULT: FAIL (the run stopped)')
  process.exit(1)
})
