// The preview of a shared post in chat apps (api/link-preview.js) and who is sent to it (vercel.json).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import handler, { card, page, PROJECT, readPost, short } from '../api/link-preview.js'

const json = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'))
const ID = '00000000-0000-4000-8000-0000000000a1'
const post = (over = {}) => ({ id: ID, body: 'Golden hour', displayName: 'Maya', username: 'maya', media: { kind: 'photo', src: null, small: '/object/sign/post-photos/a/b-feed.jpg?token=t&x=1', description: null }, ...over })

test('reads the member Production project, the one the app uses', () => {
  assert.equal(PROJECT, `https://${json('config/supabase-projects.json').memberProduction.ref}.supabase.co`)
})

test('only link readers on the member app go there, before the catch-all; people get the app', () => {
  const [first, second] = json('vercel.json').rewrites
  assert.equal(first.destination, '/api/link-preview?id=:id')
  assert.equal(second.destination, '/index.html')
  const ua = new RegExp(`^${first.has.find((h) => h.type === 'header').value}$`)
  assert.deepEqual(first.has.find((h) => h.type === 'host'), { type: 'host', value: 'app.splitpost.ca' })
  for (const bot of [
    'WhatsApp', 'WhatsApp/2.24 i', 'Mozilla/5.0 (compatible; WhatsApp/2.24.1)', 'Meta-ExternalFetcher/1.1',
    'Mozilla/5.0 (compatible; meta-externalfetcher/1.1)', 'facebookcatalog/1.0', 'TwitterBot/1.0',
    'WhatsApp/2.23.20.0', 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'Twitterbot/1.0', 'TelegramBot (like TwitterBot)',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0',
    'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)', 'LinkedInBot/1.0 (compatible; Mozilla/5.0)',
  ]) assert.match(bot, ua)
  for (const person of [
    'Mozilla/5.0 (iPhone) Mobile Safari/604.1 WhatsApp/2.24.1',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0 [FBAN/FBIOS;FBAV/480.0]',
  ]) assert.doesNotMatch(person, ua)
  const path = new RegExp(`^${first.source.replace(':id', '')}$`)
  assert.match(`/p/${ID}`, path)
  assert.doesNotMatch('/p/abc', path)
})

test('a photo, a video and words each get their own card', () => {
  assert.deepEqual(card(post()), { title: 'Maya shared a photo on Splitpost', description: 'Golden hour', image: `${PROJECT}/storage/v1/object/sign/post-photos/a/b-feed.jpg?token=t&x=1`, width: null, height: null, alt: 'The photo Maya shared' })
  const v = card(post({ body: '', media: { kind: 'video', small: null } }))
  assert.equal(v.title, 'Maya shared a video on Splitpost')
  assert.equal(v.description, 'Tap to watch it on Splitpost.')
  assert.match(v.image, /share-card\.jpg$/)
  assert.equal(card(post({ media: null })).title, 'Maya shared a post on Splitpost')
  assert.match(card(post({ media: { kind: 'photo', small: 'https://example.com/x.jpg' } })).image, /share-card\.jpg$/)
  assert.match(card(null).title, /^Splitpost/)
})

test('nothing a member writes can break out of the page', () => {
  const html = page(ID, card(post({ body: '"><script>alert(1)</script>', displayName: `<b>"O'Neil"` })))
  assert.doesNotMatch(html, /<script|<b>/)
  assert.match(html, /&#60;script&#62;/)
  assert.ok(html.includes('token=t&#38;x=1'))
  assert.ok(!page('"><x>', card(null)).includes('"><x>'))
})

test('long words are cut between words', () => {
  assert.equal(short('one two three four', 12), 'one two…')
  assert.equal(short('  a\n\n b ', 10), 'a b')
  assert.equal([...short('x'.repeat(300), 200)].length, 200)
})

test('asks as a preview (no visit counted), and any trouble gives the plain card', async () => {
  const calls = []
  assert.equal((await readPost(ID, async (u, o) => (calls.push([u, JSON.parse(o.body)]), new Response(JSON.stringify(post()))))).displayName, 'Maya')
  assert.deepEqual(calls, [[`${PROJECT}/functions/v1/post-media/public-post`, { id: ID, preview: true }]])
  assert.equal(await readPost(ID, async () => new Response('{}', { status: 404 })), null)
  assert.equal(await readPost(ID, async () => { throw new Error('x') }), null)
  assert.equal(await readPost('nope', async () => assert.fail('asked')), null)
  const res = { h: {}, setHeader(k, v) { this.h[k] = v }, end(b) { this.body = b } }
  await handler({ query: { id: 'nope' } }, res)
  assert.equal(res.h['Cache-Control'], 'no-store')
  assert.match(res.body, /og:image/)
})

test('a referral link for an eligible video advertises its poster and omits the referral and video URL', async (t) => {
  const small = '/object/sign/post-videos/a/b-poster.jpg?token=example'
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.deepEqual(JSON.parse(options.body), { id: ID, preview: true })
    return Response.json(post({ media: { kind: 'video', small, src: null } }))
  })
  const res = { setHeader() {}, end(body) { this.body = body } }
  await handler({ query: { id: ID, r: '1234567890abcdef' } }, res)
  for (const name of ['og:image', 'twitter:image']) {
    assert.ok(res.body.includes(`"${name}" content="${PROJECT}/storage/v1${small}"`))
  }
  assert.doesNotMatch(res.body, /share-card|1234567890abcdef|\.mp4/)
})
