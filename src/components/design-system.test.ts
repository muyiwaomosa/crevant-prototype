import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// SP-UX-001 6.6 (visual acceptance): only role tokens in src/app and
// src/components. Type sizes come from the scale (text-caption, text-meta,
// text-body, text-subhead, text-title, text-title-lg, text-display,
// text-hero), and colours from the token set in src/index.css.

const ROOT = join(__dirname, '..', '..')
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}
const FILES = [...sources(join(ROOT, 'src', 'app')), ...sources(join(ROOT, 'src', 'components'))]

function offenders(pattern: RegExp) {
  return FILES.flatMap((file) => {
    const found = readFileSync(file, 'utf8').match(pattern) ?? []
    return found.map((m) => `${relative(ROOT, file)}: ${m}`)
  })
}

describe('Cobalt Signature: only role tokens in the app (SP-UX-001 6.6)', () => {
  it('uses no arbitrary text sizes', () => {
    expect(offenders(/\btext-\[\d+(\.\d+)?(px|rem)\]/g)).toEqual([])
  })

  it('uses no arbitrary hex colours in colour utilities', () => {
    expect(offenders(/\b(bg|text|ring|border|fill|stroke|from|to|via|outline|decoration|divide)-\[#[0-9a-fA-F]{3,8}\]/g)).toEqual([])
  })
})
