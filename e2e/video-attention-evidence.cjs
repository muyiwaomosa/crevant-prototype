// TEST ONLY: PTS-2 video attention, in a real browser (Chromium) against the real database functions in a LOCAL
// throwaway database (scripts/db/video-attention-evidence.sh), through the harness e2e/harness/video-attention: the
// member app's own tracker (src/app/videoSession.ts) on a real <video controls> playing a 12-second fixture.
//
// The two false positives found on Dec 11, 2026, each played for real:
//   A. playback at 1.5x (the player's own speed control);
//   B. a slow connection: the session start answers 4 seconds after Play, at 1x.
// Each must leave the session ordinary viewing (never artificial), with no anomaly and no flag on the member.
// And the control: a report claiming 12 s of playback 1 s into a session is still closed as artificial, recorded
// on the session only, with no flag on the member.
//
// Run by scripts/e2e/video-attention-evidence.sh. With EXPECT=before (on a checkout without PTS-2) it reports what
// the old rules did instead, to reproduce the false positives: it exits 0 when both scenarios ARE flagged.
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')

const BASE = process.env.HARNESS_URL || 'http://127.0.0.1:4191'
const DB = process.env.VIDEO_EVIDENCE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/video_attention_evidence'
if (!/^postgresql:\/\/[^@]+@(127\.0\.0\.1|localhost):\d+\/[a-z_][a-z0-9_]*$/.test(DB) || /supabase\.(co|com)/.test(DB)) {
  throw new Error('VIDEO_EVIDENCE_URL must be a local throwaway database')
}
const BEFORE = process.env.EXPECT === 'before'
const VIEWER = '00000000-0000-4000-8000-00000ad70002'
const POSTS = ['00000000-0000-4000-8000-00000ad7e001', '00000000-0000-4000-8000-00000ad7e002', '00000000-0000-4000-8000-00000ad7e003']
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function sql(q) {
  return execFileSync('psql', [DB, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim()
}
/** One call as the viewer, in its own transaction, as PostgREST makes it. */
function asViewer(q) {
  const claims = JSON.stringify({ sub: VIEWER, role: 'authenticated' })
  const script = `begin;\nselect set_config('request.jwt.claims', '${claims}', true) is null;\nset local role authenticated;\n${q};\ncommit;\n`
  const out = execFileSync('psql', [DB, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1'], { input: script, encoding: 'utf8' })
  return JSON.parse(out.trim().split('\n').pop())
}
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`
const reset = () => {
  sql(`delete from sim.video_sessions where member_id = '${VIEWER}'`)
  sql(`alter table sim.integrity_flags disable trigger integrity_flags_append_only;
       delete from sim.integrity_flags where member_id = '${VIEWER}';
       alter table sim.integrity_flags enable trigger integrity_flags_append_only`)
}
const hasAnomalyColumn = () => sql(`select count(*) from information_schema.columns where table_schema = 'sim' and table_name = 'video_sessions' and column_name = 'anomaly'`) === '1'
function sessions() {
  const anomaly = hasAnomalyColumn() ? 'coalesce(anomaly::text, \'\')' : "''"
  const rows = sql(`select coalesce(outcome, 'open') || '|' || reported_ms || '|' || covered::text || '|' || ${anomaly} from sim.video_sessions where member_id = '${VIEWER}' order by started_at`)
  return rows ? rows.split('\n').map((l) => { const [outcome, reported, covered, anomaly] = l.split('|'); return { outcome, reported: Number(reported), covered, anomaly } }) : []
}
const flags = () => Number(sql(`select count(*) from sim.integrity_flags where member_id = '${VIEWER}'`))

const results = []
function check(cond, what, detail) {
  results.push({ ok: !!cond, what })
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}${detail ? ' :: ' + detail : ''}`)
}

async function play(browser, { rate, startDelayMs, post }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.addInitScript((p) => { window.__videoPost = p }, post)
  await page.exposeFunction('__videoDb', async (call, arg) => {
    if (call === 'start') {
      // A slow connection: the request reaches the server late, so the session's clock starts late.
      if (startDelayMs) await sleep(startDelayMs)
      return asViewer(`select public.app_video_session_start(${lit(arg)})::text`)
    }
    if (call === 'report') {
      return asViewer(`select public.app_video_session_report(${lit(arg.session)}, ${lit(JSON.stringify(arg.intervals))}, ${arg.final ? 'true' : 'false'})::text`)
    }
    throw new Error('bad call')
  })
  await page.goto(`${BASE}/`)
  const player = page.getByTestId('player')
  await player.waitFor()
  await page.waitForFunction(() => document.querySelector('video').readyState >= 3)
  // The member presses play, and sets the speed with the player's own control.
  const t0 = Date.now()
  await page.evaluate((r) => { const v = document.querySelector('video'); v.playbackRate = r; return v.play() }, rate)
  await page.waitForFunction(() => document.querySelector('video').ended, null, { timeout: 30000 })
  const wall = Date.now() - t0
  // The final report is sent on ended; give it a moment to land.
  await sleep(1500)
  await ctx.close()
  return { wall, errors }
}

;(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
  try {
    for (const [name, opts] of [
      ['A. 1.5x playback', { rate: 1.5, startDelayMs: 0, post: POSTS[0] }],
      ['B. slow session start (4 s) at 1x', { rate: 1, startDelayMs: 4000, post: POSTS[1] }],
    ]) {
      reset()
      const { wall, errors } = await play(browser, opts)
      const s = sessions()
      const artificial = s.some((x) => x.outcome === 'artificial')
      const detail = `played 12 s of video in ${(wall / 1000).toFixed(1)} s; sessions: ${JSON.stringify(s)}; member flags: ${flags()}`
      if (BEFORE) {
        check(artificial && flags() > 0, `${name}: reproduced on the old rules: the session is closed as artificial and the member is flagged`, detail)
      } else {
        check(s.length > 0 && !artificial, `${name}: ordinary viewing, never artificial`, detail)
        check(s.every((x) => !x.anomaly), `${name}: no anomaly recorded`)
        check(flags() === 0, `${name}: no flag on the member`)
        check(s.some((x) => x.covered.startsWith('[[')), `${name}: the playback counts (coverage recorded)`, s.map((x) => x.covered).join(' '))
      }
      check(errors.length === 0, `${name}: no page errors`, errors.join('; '))
    }
    if (!BEFORE) {
      // The control: a scripted report, 12 s of video 1 s into a session.
      reset()
      const start = asViewer(`select public.app_video_session_start(${lit(POSTS[2])})::text`)
      await sleep(1000)
      const r = asViewer(`select public.app_video_session_report(${lit(start.session)}, '[[0, 12000, 1]]', true)::text`)
      const s = sessions()
      check(r.status === 'artificial' && s[0].outcome === 'artificial' && s[0].anomaly.includes('pts2-v1'),
        'C. a scripted report (12 s of video 1 s into the session) is still closed as artificial, with its anomaly', JSON.stringify(s))
      check(flags() === 0, 'C. one anomalous session does not flag the member')
    }
  } finally {
    await browser.close()
  }
  const failed = results.filter((r) => !r.ok).length
  console.log(`RESULT: ${failed ? 'FAIL' : 'PASS'} (${results.length - failed} of ${results.length})`)
  process.exit(failed ? 1 : 0)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
