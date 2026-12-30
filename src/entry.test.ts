import { describe, expect, it } from 'vitest'
import { resolveEntry } from './entry'

const at = (pathname: string, hostname = 'crevant-prototype-git-main-example.vercel.app', search = '', hash = '') =>
  resolveEntry({ hostname, pathname, search, hash })

describe('production fallback', () => {
  it('serves only the sample prototype on the production demo address, whatever the path', () => {
    for (const p of ['/', '/sign-in', '/request-invite', '/tour', '/discover']) expect(at(p, 'crevant-prototype.vercel.app')).toEqual({ kind: 'demo-fallback' })
    expect(at('/', 'CREVANT-PROTOTYPE.VERCEL.APP')).toEqual({ kind: 'demo-fallback' })
  })

  it('serves the public site on preview and local addresses', () => {
    expect(at('/', 'localhost')).toEqual({ kind: 'public' })
    expect(at('/')).toEqual({ kind: 'public' })
    expect(at('/sign-in')).toEqual({ kind: 'public' })
  })
})

describe('the retired tour', () => {
  it('redirects /tour and everything under it to the homepage', () => {
    for (const p of ['/tour', '/tour/', '/tour/welcome', '/tour/discover', '/tour/creator/amara']) expect(at(p), p).toEqual({ kind: 'public', redirectTo: '/' })
    expect(at('/tour/welcome', undefined, '?invite=7c1e94a2b05d3f68e1a9')).toEqual({ kind: 'public', redirectTo: '/' })
    expect(at('/tourist')).toEqual({ kind: 'public' })
  })

  it('redirects every old prototype path, which used to open the tour, to the homepage', () => {
    for (const p of [
      '/welcome',
      '/discover',
      '/create',
      '/creator/maya',
      '/post/p1',
      '/rewards',
      '/profile',
      '/profile/tools',
      '/points',
      '/studio',
      '/studio/rewards',
    ])
      expect(at(p), p).toEqual({ kind: 'public', redirectTo: '/' })
    expect(at('/rewards', undefined, '?tab=cp', '#top')).toEqual({ kind: 'public', redirectTo: '/' })
  })

  it('leaves public paths alone', () => {
    for (const p of ['/', '/request-invite', '/sign-in', '/something-else', '/creator']) expect(at(p)).toEqual({ kind: 'public' })
  })
})

describe('the member app address (app.splitpost.ca)', () => {
  const app = (pathname: string, search = '', hash = '') => resolveEntry({ hostname: 'app.splitpost.ca', pathname, search, hash })

  it('serves the member pages there, untouched', () => {
    for (const p of [
      '/app',
      '/app/',
      '/app/discover',
      '/app/u/someone',
      '/app/account',
      '/sign-in',
      '/forgot-password',
      '/auth/confirm',
      '/auth/set-password',
      '/privacy',
    ])
      expect(app(p), p).toEqual({ kind: 'member' })
    // The invitation link keeps its fragment: no redirect touches it.
    expect(app('/auth/confirm', '', '#token_hash=abc&type=invite')).toEqual({ kind: 'member' })
    expect(app('/sign-in', '?next=%2Fapp%2Fdiscover')).toEqual({ kind: 'member' })
    expect(resolveEntry({ hostname: 'APP.SPLITPOST.CA', pathname: '/app', search: '', hash: '' })).toEqual({ kind: 'member' })
  })

  it('serves each member document there, and each at one version (what an earlier required version is linked at)', () => {
    for (const doc of ['/terms', '/member-privacy', '/community-standards', '/rewards-rules'])
      for (const p of [doc, `${doc}/`, `${doc}/1.0-interim`, `${doc}/1.6-interim`, `${doc}/2.0`, `${doc}/1.6-interim/`]) expect(app(p), p).toEqual({ kind: 'member' })
    // Only a published version's form, one level deep, and only under a member document.
    for (const p of ['/member-privacy/latest', '/member-privacy/0.9', '/member-privacy/1.6-interim/extra', '/member-privacy/1.6-INTERIM', '/member-privacy//evil.example', '/member-privacy1.6-interim', '/privacy/1.6-interim', '/anything/1.6-interim'])
      expect(app(p), p).toEqual({ kind: 'member', redirectTo: '/app' })
  })

  it('sends everything else (landing page, waitlist, sample tour, old prototype paths) to /app', () => {
    for (const p of [
      '/',
      '/join',
      '/join/creator',
      '/pilot-access',
      '/request-invite',
      '/tour',
      '/tour/discover',
      '/discover',
      '/studio',
      '/apple',
      '/sign-in/extra',
      '/anything',
    ])
      expect(app(p), p).toEqual({ kind: 'member', redirectTo: '/app' })
  })

  it('does not change any other address', () => {
    expect(at('/')).toEqual({ kind: 'public' })
    expect(at('/', 'www.splitpost.ca')).toEqual({ kind: 'public' })
    expect(at('/app', 'splitpost.ca')).toEqual({ kind: 'public' })
    expect(at('/', 'app.splitpost.ca.evil.example')).toEqual({ kind: 'public' })
    expect(at('/', 'crevant-prototype.vercel.app')).toEqual({ kind: 'demo-fallback' })
  })
})
