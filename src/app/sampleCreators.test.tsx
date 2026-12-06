// @vitest-environment jsdom
// SP-ACT-001 R2.5 (decision D12): the "Sample creator, run by Splitpost"
// badge, the profile disclosure, the Help entry and the About sample creators
// page, and how they behave on a database without app_sample_creators
// (member Production before 20270121000000). The database side is proven in
// supabase/tests-local/720_sample_creators.sql.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { AppApi, Post } from './api'
import { AppApiProvider } from './AppApiContext'
import { MemberLink, PostItem } from './components'
import { PostTile } from './tiles'
import { clearSessionCaches } from './sessionCaches'
import {
  ABOUT_SAMPLE_CREATORS_PATH,
  AboutSampleCreatorsPage,
  SAMPLE_BADGE_TEXT,
  SampleCreatorBadge,
  SampleCreatorDisclosure,
  SampleCreatorsHelpLink,
  SampleCreatorsProvider,
} from './sampleCreators'

const SAMPLE = { id: 'sample-1', username: 'sample_food', displayName: 'Mara Quill' }
const MEMBER = { id: 'member-1', username: 'jane', displayName: 'Jane' }

function fakeApi(over: Partial<AppApi> = {}): AppApi {
  const base: Partial<AppApi> = {
    sampleCreators: vi.fn(async () => [{ id: SAMPLE.id, topic: 'int.food' }]),
    officialAccount: vi.fn(async () => null),
    ...over,
  }
  // Anything a test did not provide fails loudly.
  return new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : () => Promise.reject(new Error(`unexpected call: ${k}`))),
  }) as AppApi
}

function wrap(api: AppApi, children: ReactNode) {
  return render(
    <MemoryRouter>
      <AppApiProvider api={api}>
        <SampleCreatorsProvider>{children}</SampleCreatorsProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

/** The data layer stays mounted (as in the members area) while the badge's provider comes and goes. */
function remountable(api: AppApi) {
  const tree = (on: boolean) => (
    <MemoryRouter>
      <AppApiProvider api={api}>
        {on && (
          <SampleCreatorsProvider>
            <SampleCreatorBadge memberId={SAMPLE.id} />
          </SampleCreatorsProvider>
        )}
      </AppApiProvider>
    </MemoryRouter>
  )
  const r = render(tree(true))
  return { hide: () => r.rerender(tree(false)), show: () => r.rerender(tree(true)) }
}

function post(author: { id: string; username: string; displayName: string }, body = 'Slow-roasted tomatoes, three ways.'): Post {
  return {
    id: `post-${author.id}`,
    author,
    body,
    createdAt: '2027-01-21T10:00:00Z',
    likeCount: 0,
    commentCount: 0,
    likedByMe: false,
    authorInMyClique: false,
    isMine: false,
    media: null,
  } as unknown as Post
}

afterEach(() => {
  cleanup()
  clearSessionCaches()
})

describe('the sample creator badge', () => {
  it('appears beside a sample creator’s name only, from the server’s list', async () => {
    const api = fakeApi()
    wrap(
      api,
      <>
        <p data-testid="sample-name">
          <MemberLink member={SAMPLE} />
        </p>
        <p data-testid="member-name">
          <MemberLink member={MEMBER} />
        </p>
      </>,
    )
    const badge = await within(screen.getByTestId('sample-name')).findByTestId('sample-creator-badge')
    expect(badge.textContent).toContain(SAMPLE_BADGE_TEXT)
    expect(within(screen.getByTestId('member-name')).queryByTestId('sample-creator-badge')).toBeNull()
    // A name alone never makes an account a sample creator.
    expect(api.sampleCreators).toHaveBeenCalledTimes(1)
  })

  it('tells assistive technology it is a Splitpost-managed fictional account, in full even when shortened', async () => {
    wrap(
      fakeApi(),
      <>
        <span data-testid="full">
          <SampleCreatorBadge memberId={SAMPLE.id} />
        </span>
        <span data-testid="short">
          <SampleCreatorBadge memberId={SAMPLE.id} short />
        </span>
      </>,
    )
    const full = await within(screen.getByTestId('full')).findByTestId('sample-creator-badge')
    expect(full.textContent).toBe('Sample creator, run by Splitpost: a Splitpost-managed fictional account')
    expect(full.querySelector('.sr-only')?.textContent).toMatch(/Splitpost-managed fictional account/)
    expect(full.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    const short = within(screen.getByTestId('short')).getByTestId('sample-creator-badge')
    // Visible: "Sample creator"; read: the same full wording.
    expect(short.querySelector('.truncate')?.textContent).toBe('Sample creator')
    expect(short.textContent).toBe('Sample creator, run by Splitpost: a Splitpost-managed fictional account')
    expect(short.getAttribute('title')).toBe('Sample creator, run by Splitpost: a Splitpost-managed fictional account')
  })

  it('marks the post header of a sample creator’s post, and no one else’s', async () => {
    wrap(
      fakeApi(),
      <>
        <PostItem post={post(SAMPLE)} linkToPost={false} />
        <PostItem post={post(MEMBER)} linkToPost={false} />
      </>,
    )
    const [first, second] = screen.getAllByTestId('post')
    const badge = await within(first.querySelector('header')!).findByTestId('sample-creator-badge')
    expect(badge.textContent).toContain(SAMPLE_BADGE_TEXT)
    expect(within(second).queryByTestId('sample-creator-badge')).toBeNull()
  })

  it('names a sample creator as one in a post tile’s label (the tile shows no name)', async () => {
    wrap(
      fakeApi(),
      <>
        <PostTile post={post(SAMPLE, 'Tomatoes')} />
        <PostTile post={post(MEMBER, 'Bread')} />
      </>,
    )
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Post by Mara Quill (sample creator, a Splitpost-managed fictional account): Tomatoes' })).toBeTruthy(),
    )
    expect(screen.getByRole('link', { name: 'Post by Jane: Bread' })).toBeTruthy()
  })

  it('reads the list once for the session, across pages', async () => {
    const api = fakeApi()
    const view = remountable(api)
    await screen.findByTestId('sample-creator-badge')
    view.hide()
    view.show()
    await screen.findByTestId('sample-creator-badge')
    expect(api.sampleCreators).toHaveBeenCalledTimes(1)
    // Signing out drops it: the next account reads again.
    view.hide()
    clearSessionCaches()
    view.show()
    await screen.findByTestId('sample-creator-badge')
    expect(api.sampleCreators).toHaveBeenCalledTimes(2)
  })
})

describe('the profile disclosure and the Help entry', () => {
  it('says what the account is and links to About sample creators', async () => {
    wrap(
      fakeApi(),
      <>
        <SampleCreatorDisclosure memberId={SAMPLE.id} />
        <div data-testid="other">
          <SampleCreatorDisclosure memberId={MEMBER.id} />
        </div>
        <SampleCreatorsHelpLink />
      </>,
    )
    const note = await screen.findByTestId('sample-creator-disclosure')
    expect(note.textContent).toMatch(/fictional sample creator, run by Splitpost/)
    expect(note.textContent).toMatch(/isn’t a real person/)
    expect(note.textContent).toMatch(/doesn’t comment or reply/)
    expect(note.textContent).toMatch(/simulated and have no monetary value/)
    expect(within(note).getByRole('link', { name: 'About sample creators' }).getAttribute('href')).toBe(ABOUT_SAMPLE_CREATORS_PATH)
    expect(within(screen.getByTestId('other')).queryByTestId('sample-creator-disclosure')).toBeNull()
    expect(screen.getByTestId('help-sample-creators').getAttribute('href')).toBe(ABOUT_SAMPLE_CREATORS_PATH)
  })

  it('keeps the Help entry when there are no sample creators yet (the database knows about them)', async () => {
    wrap(fakeApi({ sampleCreators: vi.fn(async () => []) }), <SampleCreatorsHelpLink />)
    expect(await screen.findByTestId('help-sample-creators')).toBeTruthy()
  })
})

describe('without the function (member Production before the migration)', () => {
  it('badges no one, shows no disclosure or Help entry, and logs no error', async () => {
    const errors = vi.spyOn(console, 'error')
    const api = fakeApi({ sampleCreators: vi.fn(async () => null) })
    wrap(
      api,
      <>
        <MemberLink member={SAMPLE} />
        <PostItem post={post(SAMPLE)} linkToPost={false} />
        <SampleCreatorDisclosure memberId={SAMPLE.id} />
        <SampleCreatorsHelpLink />
      </>,
    )
    await waitFor(() => expect(api.sampleCreators).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByTestId('sample-creator-badge')).toBeNull()
    expect(screen.queryByTestId('sample-creator-disclosure')).toBeNull()
    expect(screen.queryByTestId('help-sample-creators')).toBeNull()
    expect(screen.getByText('Mara Quill', { selector: 'header a' })).toBeTruthy()
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })

  it('treats any other failure the same way, quietly, and tries again next time', async () => {
    const api = fakeApi({ sampleCreators: vi.fn(async () => Promise.reject(new Error('network'))) })
    const view = remountable(api)
    await waitFor(() => expect(api.sampleCreators).toHaveBeenCalledTimes(1))
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByTestId('sample-creator-badge')).toBeNull()
    view.hide()
    view.show()
    await waitFor(() => expect(api.sampleCreators).toHaveBeenCalledTimes(2))
  })

  it('still renders the About page, which reads nothing', () => {
    const api = fakeApi({ sampleCreators: vi.fn(async () => null) })
    render(
      <MemoryRouter>
        <AppApiProvider api={api}>
          <AboutSampleCreatorsPage />
        </AppApiProvider>
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { level: 1, name: 'About sample creators' })).toBeTruthy()
    expect(api.sampleCreators).not.toHaveBeenCalled()
  })
})

describe('About sample creators', () => {
  it('says plainly what they are, why, what members can do, the points and their retirement', () => {
    render(
      <MemoryRouter>
        <AboutSampleCreatorsPage />
      </MemoryRouter>,
    )
    const page = screen.getByTestId('about-sample-creators')
    const text = page.textContent ?? ''
    for (const heading of ['What they are', 'Why they exist', 'What you can do', 'Points', 'When they go'])
      expect(within(page).getByRole('heading', { level: 2, name: heading })).toBeTruthy()
    expect(text).toMatch(/fictional accounts created and run by Splitpost/)
    expect(text).toMatch(/not real people/)
    expect(text).toMatch(/early members have something to read while genuine creators join/)
    expect(text).toMatch(/Follow a sample creator and add it to your Clique/)
    expect(text).toMatch(/Comment on their posts\. Sample creators don’t comment or reply/)
    expect(text).toMatch(/simulated\. They have no monetary value and cannot be redeemed/)
    expect(text).toMatch(/retired as genuine creators join/)
    expect(text).toContain(`“${SAMPLE_BADGE_TEXT}”`)
    // No promise about pilot balances (D12).
    expect(text).not.toMatch(/convert|cash|withdraw|will be worth/i)
    expect(screen.getByRole('link', { name: /Help & getting started/ }).getAttribute('href')).toBe('/app/help')
  })
})

describe('colours (WCAG 2.2 AA)', () => {
  const css = readFileSync(join(__dirname, '..', 'index.css'), 'utf8')
  const token = (name: string) => {
    const m = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css)
    if (!m) throw new Error(`no token ${name}`)
    return m[1]
  }
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const ratio = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
    return (x + 0.05) / (y + 0.05)
  }

  it('the badge text is at least 4.5:1 on its own fill, so on every surface', () => {
    expect(ratio(token('spark-700'), token('spark-50'))).toBeGreaterThanOrEqual(4.5)
    // The disclosure's text and link on the same fill.
    expect(ratio(token('ink-900'), token('spark-50'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(token('brand-700'), token('spark-50'))).toBeGreaterThanOrEqual(4.5)
  })

  it('the badge stands out from every surface it sits on by at least 3:1 (outline or fill)', () => {
    for (const surface of ['card', 'paper']) expect(ratio(token('spark-500'), token(surface))).toBeGreaterThanOrEqual(3)
    // The cobalt hero card: the light fill itself.
    expect(ratio(token('spark-50'), token('brand-600'))).toBeGreaterThanOrEqual(3)
  })
})
