// scripts/media/image-brief.mjs --status: the intake check of the opening images accepts Gemini's 21:9 covers and
// still refuses a cover of any other shape, an original below the minimum size, and an image the generation
// ledger does not account for. Synthetic images in a temporary folder; nothing is recorded.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const hasMagick = spawnSync('convert', ['-version']).status === 0
const manifest = JSON.parse(readFileSync('docs/sp-act-001/media/opening-manifest.json', 'utf8'))
const SIZE = { avatar: [1024, 1024], cover: [1584, 672], photo: [1264, 848] }

test('intake accepts 21:9 covers and keeps the shape, size and ledger checks', { skip: !hasMagick && 'ImageMagick not installed' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'brief-'))
  try {
    const rows = manifest.images.filter((r) => r.batch === 'media-test-1')
    const covers = rows.filter((r) => r.type === 'cover')
    const photos = rows.filter((r) => r.type === 'photo')
    const oldCover = covers[0].filename.replace(/\.png$/, '')
    const smallCover = covers[1].filename.replace(/\.png$/, '')
    const smallPhoto = photos[0].filename.replace(/\.png$/, '')
    rows.forEach((r, i) => {
      const base = r.filename.replace(/\.png$/, '')
      let [w, h] = SIZE[r.type]
      if (base === oldCover) [w, h] = [1536, 1024] // the old 3:2 cover shape
      if (base === smallCover) [w, h] = [1400, 600] // 21:9-ish but narrower than the stored 1500 x 600
      if (base === smallPhoto) [w, h] = [960, 640]
      execFileSync('convert', ['-size', `${w}x${h}`, `xc:rgb(${i * 10},${200 - i * 5},90)`, join(dir, `${base}.jpg`)])
    })
    const res = spawnSync('node', ['scripts/media/image-brief.mjs', '--status', dir, '--batch', 'media-test-1'], { encoding: 'utf8' })
    assert.equal(res.status, 1)
    const line = (base) => res.stdout.split('\n').find((l) => l.includes(` ${base}.jpg`)) ?? ''
    for (const r of covers) {
      const base = r.filename.replace(/\.png$/, '')
      if (base === oldCover) assert.match(line(base), /wrong shape \(1536 x 1024; Wide landscape, 21:9/)
      else if (base === smallCover) assert.match(line(base), /too small \(1400 x 600, at least 1500 x 600\)/)
      else assert.match(line(base), /1584 x 672 +JPEG +no matching generation request in the ledger$/)
    }
    assert.match(line(smallPhoto), /too small \(960 x 640, at least 1024 x 680\)/)
    assert.match(res.stdout, /no matching generation request in the ledger/)
    assert.match(res.stdout, /\n0 of 18 ready for sample-media-prepare\.mts/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
