// @vitest-environment jsdom
// The official Splitpost account in the app (20261225000000): the badge, the
// "From Splitpost" space on Home with the welcome post, the onboarding
// disclosure and the Control Center panel. The database rules themselves are
// proven in supabase/tests-local/360_official_account.sql.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import {
  displayNameProblem,
  impersonatesOfficial,
  officialAudienceJson,
  usernameProblem,
  type AppApi,
  type FounderOfficial,
  type OfficialItem,
  type Post,
} from './api'
import { AppApiProvider } from './AppApiContext'
import { OfficialBadge, OfficialProvider } from './officialContext'
import { OfficialFollowCard, OfficialFollowNotice, OfficialProfileActions, OfficialSlot, welcomeParts } from './official'
import { OfficialPanel, audienceSummary } from './control'
import { MemberLink, PostItem, RelationshipButtons } from './components'
import { SupportCreatorButton } from './supportCreator'
import { isWelcomeText } from './officialWelcome'

const start = vi.fn()
vi.mock('./tour', () => ({ useTour: () => ({ start }) }))
vi.mock('./media', () => ({
  // The real composer needs the photo and video providers; the panel only needs its onPost.
  PostComposer: ({ onPost, label }: { onPost: (p: { text: string; requestId: string }) => Promise<void>; label: string }) => (
    <button type="button" onClick={() => void onPost({ text: 'Discover now has topics.', requestId: 'req-1' })}>
      Post ({label})
    </button>
  ),
}))

const OFFICIAL = { id: 'off-1', username: 'splitpost', displayName: 'Splitpost' }
const WELCOME_BODY = [
  'Welcome to Splitpost. Here is how it works:',
  '',
  'Discover: Find valuable content and people who share your interests.',
  'Connect: Build meaningful relationships through following and your Clique.',
  'Create: Share your knowledge, creativity and experiences.',
  'Contribute: Help others grow through meaningful engagement, sharing and genuine referrals.',
  'Earn: Understand how eligible contributions, qualification, review and rewards allocation work together.',
  '',
  'You follow Splitpost for updates. You can unfollow any time.',
].join('\n')

function item(over: Partial<OfficialItem> = {}): OfficialItem {
  return {
    id: 'welcome-1',
    author: { id: OFFICIAL.id, username: OFFICIAL.username, displayName: OFFICIAL.displayName },
    body: WELCOME_BODY,
    createdAt: '2026-11-28T10:00:00Z',
    likeCount: 0,
    commentCount: 0,
    likedByMe: false,
    authorInMyClique: false,
    isMine: false,
    media: null,
    officialKind: 'welcome',
    deliveredAt: '2026-11-28T10:00:00Z',
    editedAt: null,
    ...over,
  }
}

function fakeApi(over: Partial<AppApi> = {}): AppApi {
  const base: Partial<AppApi> = {
    officialAccount: vi.fn(async () => OFFICIAL),
    officialFeed: vi.fn(async () => [item()]),
    dismissOfficial: vi.fn(async () => undefined),
    member: vi.fn(async () => ({ id: OFFICIAL.id, username: 'splitpost', displayName: 'Splitpost', postCount: 1, followerCount: 3, followingCount: 0, followedByMe: true, inMyClique: false, isMe: false })),
    follow: vi.fn(async () => undefined),
    unfollow: vi.fn(async () => undefined),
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
        <OfficialProvider>{children}</OfficialProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => start.mockReset())
afterEach(() => cleanup())

describe('the official designation', () => {
  it('reserves names that read as splitpost, with look-alike characters, and no others', () => {
    for (const n of ['splitpost', 'splitpost_official', 'official_splitpost', 'spl1tp0st', 'SPLIT POST', 'Spl1t Post Team'])
      expect(impersonatesOfficial(n), n).toBe(true)
    for (const n of ['jane_doe', 'Post Split', 'splitting posters', 'posts']) expect(impersonatesOfficial(n), n).toBe(false)
    expect(usernameProblem('splitpost_team')).toMatch(/reserved/)
    expect(displayNameProblem('Splitpost')).toMatch(/reserved for Splitpost/)
    expect(usernameProblem('jane_doe')).toBeNull()
  })

  it('shows the Official badge only beside the account the server names', async () => {
    wrap(
      fakeApi(),
      <>
        <p data-testid="a">
          Splitpost <OfficialBadge memberId={OFFICIAL.id} />
        </p>
        <p data-testid="b">
          Someone <OfficialBadge memberId="member-2" />
        </p>
      </>,
    )
    await waitFor(() => expect(within(screen.getByTestId('a')).getByText('Official')).toBeTruthy())
    expect(within(screen.getByTestId('b')).queryByText('Official')).toBeNull()
  })

  it('shows no badge before the official account is set up', async () => {
    const api = fakeApi({ officialAccount: vi.fn(async () => null) })
    wrap(api, <OfficialBadge memberId={OFFICIAL.id} />)
    await waitFor(() => expect(api.officialAccount).toHaveBeenCalled())
    expect(screen.queryByText('Official')).toBeNull()
  })
})

describe('the welcome post on Home', () => {
  it('reads the five founder-approved principles from the post', () => {
    const p = welcomeParts(WELCOME_BODY)
    expect(p.principles.map((x) => x.name)).toEqual(['Discover', 'Connect', 'Create', 'Contribute', 'Earn'])
    expect(p.principles[0].text).toBe('Find valuable content and people who share your interests.')
    expect(p.outro).toEqual(['You follow Splitpost for updates. You can unfollow any time.'])
  })

  it('is the first item, labelled From Splitpost, showing its own text (no welcome cards, no tour button, SP-UX-001 UX-01) and dismiss', async () => {
    const api = fakeApi()
    wrap(api, <OfficialSlot />)
    const slot = await screen.findByTestId('official-slot')
    expect(within(slot).getByRole('heading', { name: /From Splitpost/ })).toBeTruthy()
    const welcome = within(slot).getByTestId('official-welcome')
    // The post's own words: the intro, the five principles and the outro.
    const body = within(welcome).getByTestId('official-welcome-body')
    expect(within(body).getByText('Welcome to Splitpost. Here is how it works:')).toBeTruthy()
    expect([...body.querySelectorAll('dt')].map((d) => d.textContent)).toEqual(['Discover', 'Connect', 'Create', 'Contribute', 'Earn'])
    expect(within(body).getByText('Find valuable content and people who share your interests.')).toBeTruthy()
    expect(within(body).getByText('You follow Splitpost for updates. You can unfollow any time.')).toBeTruthy()
    // Not the welcome cards, and not a second way into the tour.
    expect(within(welcome).queryByTestId('welcome')).toBeNull()
    expect(within(welcome).queryByRole('heading', { name: "Don't just post. Get your split." })).toBeNull()
    expect(within(welcome).queryByRole('button', { name: /tour/i })).toBeNull()
    expect(start).not.toHaveBeenCalled()
    await waitFor(() => expect(within(welcome).getByText('Official')).toBeTruthy())
    expect(within(welcome).getByRole('link', { name: 'Open the post' }).getAttribute('href')).toBe('/app/post/welcome-1')
    fireEvent.click(within(welcome).getByRole('button', { name: 'Dismiss the welcome post' }))
    await waitFor(() => expect(api.dismissOfficial).toHaveBeenCalledWith('welcome-1'))
    expect(screen.queryByTestId('official-slot')).toBeNull()
  })

  it('shows nothing when there are no official items', async () => {
    const api = fakeApi({ officialFeed: vi.fn(async () => []) })
    wrap(api, <OfficialSlot />)
    await waitFor(() => expect(api.officialFeed).toHaveBeenCalled())
    expect(screen.queryByTestId('official-slot')).toBeNull()
  })

  it('puts a dismissed item back if the server refuses', async () => {
    const api = fakeApi({ dismissOfficial: vi.fn(async () => Promise.reject(new Error('network'))) })
    wrap(api, <OfficialSlot />)
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss the welcome post' }))
    await waitFor(() => expect(screen.getByTestId('official-welcome')).toBeTruthy())
  })
})

describe('onboarding', () => {
  it('discloses the automatic follow before it happens, once the official account exists', async () => {
    wrap(fakeApi(), <OfficialFollowNotice />)
    expect((await screen.findByTestId('official-follow-notice')).textContent).toBe("You'll follow Splitpost for updates; you can unfollow any time.")
    cleanup()
    const api = fakeApi({ officialAccount: vi.fn(async () => null) })
    wrap(api, <OfficialFollowNotice />)
    await waitFor(() => expect(api.officialAccount).toHaveBeenCalled())
    expect(screen.queryByTestId('official-follow-notice')).toBeNull()
  })

  it('lets the member unfollow, and follow again, straight away', async () => {
    const api = fakeApi()
    wrap(api, <OfficialFollowCard />)
    const card = await screen.findByTestId('official-follow-card')
    expect(card.textContent).toMatch(/You're following Splitpost for updates. You can unfollow any time./)
    fireEvent.click(within(card).getByRole('button', { name: 'Unfollow' }))
    await waitFor(() => expect(api.unfollow).toHaveBeenCalledWith(OFFICIAL.id))
    fireEvent.click(await within(card).findByRole('button', { name: 'Follow' }))
    await waitFor(() => expect(api.follow).toHaveBeenCalledWith(OFFICIAL.id, 'profile'))
  })
})

describe('the official profile', () => {
  it('offers follow and unfollow only: no Clique, no Support', async () => {
    const api = fakeApi()
    const onChange = vi.fn(async () => undefined)
    wrap(api, <OfficialProfileActions memberId={OFFICIAL.id} followedByMe onChange={onChange} />)
    const box = screen.getByTestId('official-profile-actions')
    expect(within(box).queryByText(/Clique|Support/)).toBeNull()
    fireEvent.click(within(box).getByRole('button', { name: 'Following' }))
    await waitFor(() => expect(api.unfollow).toHaveBeenCalledWith(OFFICIAL.id))
    expect(onChange).toHaveBeenCalled()
  })
})

describe('the Control Center official panel', () => {
  const status: FounderOfficial = {
    setUp: true,
    account: { ...OFFICIAL, followers: 12, automaticFollows: 10, setUpAt: '2026-11-28T09:00:00Z' },
    eligible: 11,
    posts: [
      { id: 'welcome-1', kind: 'welcome', body: WELCOME_BODY, mediaKind: null, audience: {}, publishedAt: '2026-11-28T09:00:00Z', editedAt: null, withdrawnAt: null, recipients: 10, dismissed: 2, hidden: false },
      { id: 'a-1', kind: 'announcement', body: 'For creators', mediaKind: 'photo', audience: { cohorts: ['creator'], minMemberDays: 7 }, publishedAt: '2026-11-28T11:00:00Z', editedAt: null, withdrawnAt: null, recipients: 4, dismissed: 0, hidden: false },
    ],
    actions: [{ id: 3, occurredAt: '2026-11-28T11:00:00Z', action: 'published', postId: 'a-1', kind: 'announcement', mediaKind: 'photo', recipients: 4 }],
  }

  it('says how to set the account up before it exists', async () => {
    wrap(fakeApi({ founderOfficial: vi.fn(async () => ({ ...status, setUp: false, account: null, posts: [], actions: [] })) }), <OfficialPanel />)
    expect((await screen.findByTestId('official-panel')).textContent).toMatch(/isn't set up yet/)
  })

  it('publishes to a selected audience by the approved criteria only, and shows counts, never who', async () => {
    const api = fakeApi({
      founderOfficial: vi.fn(async () => status),
      founderOfficialAudienceCount: vi.fn(async () => 4),
      founderOfficialPublish: vi.fn(async () => ({ postId: 'a-2', recipients: 4 })),
    })
    wrap(api, <OfficialPanel />)
    const panel = await screen.findByTestId('official-panel')
    expect(within(panel).getByTestId('official-counts').textContent).toMatch(/Followers12Followed at setup10Eligible now11/)
    expect(within(panel).getByText('Creators · members for at least 7 days · sent to 4', { exact: false })).toBeTruthy()
    fireEvent.click(within(panel).getByLabelText('A selected audience'))
    const audience = within(panel).getByTestId('official-audience')
    // Cohort, membership age and onboarding only: no interest, topic or activity control exists.
    expect(within(audience).getAllByRole('checkbox').map((c) => (c.parentElement?.textContent ?? '').trim())).toEqual(['Creators', 'Fans', 'Testers', 'Founder'])
    expect(within(audience).getAllByRole('textbox').length + within(audience).getAllByRole('combobox').length).toBe(3)
    expect(within(audience).queryByLabelText(/interest|topic|activity/i)).toBeNull()
    fireEvent.click(within(audience).getByLabelText('Creators'))
    fireEvent.change(within(audience).getByLabelText('Member for at least (days)'), { target: { value: '7' } })
    await waitFor(() => expect(api.founderOfficialAudienceCount).toHaveBeenLastCalledWith({ cohorts: ['creator'], minMemberDays: 7 }))
    expect((await within(panel).findByText('Reaches 4 members now')).textContent).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: 'Post (Official post)' }))
    await waitFor(() =>
      expect(api.founderOfficialPublish).toHaveBeenCalledWith({
        body: 'Discover now has topics.',
        requestId: 'req-1',
        audience: { cohorts: ['creator'], minMemberDays: 7 },
        mediaId: undefined,
        mediaDescription: undefined,
        welcome: false,
      }),
    )
    expect((await within(panel).findByRole('status')).textContent).toMatch(/Sent to 4 members/)
  })

  it('withdraws only with a recorded reason', async () => {
    const api = fakeApi({ founderOfficial: vi.fn(async () => status), founderOfficialAudienceCount: vi.fn(async () => 11), founderOfficialWithdraw: vi.fn(async () => undefined) })
    wrap(api, <OfficialPanel />)
    const rows = await screen.findAllByTestId('official-post')
    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Withdraw' }))
    const confirm = within(rows[1]).getByRole('button', { name: 'Withdraw everywhere' }) as HTMLButtonElement
    expect(confirm.disabled).toBe(true)
    fireEvent.change(within(rows[1]).getByLabelText(/Why it's being withdrawn/), { target: { value: 'Sent too early' } })
    fireEvent.click(confirm)
    await waitFor(() => expect(api.founderOfficialWithdraw).toHaveBeenCalledWith('a-1', 'Sent too early'))
  })
})

describe('audiences', () => {
  it('are spelled as the server expects, and summarised in words', () => {
    expect(officialAudienceJson({})).toEqual({})
    expect(officialAudienceJson({ cohorts: ['creator', 'fan'], minMemberDays: 7, maxMemberDays: 30, onboarding: 'complete' })).toEqual({
      cohorts: ['creator', 'fan'],
      min_member_days: 7,
      max_member_days: 30,
      onboarding: 'complete',
    })
    expect(audienceSummary({})).toBe('Everyone who follows Splitpost')
    expect(audienceSummary({ cohorts: ['fan'], onboarding: 'incomplete' })).toBe('Fans · setup not complete')
  })
})

describe('founder acceptance refinements (Nov 28)', () => {
  it('puts the Official badge beside the official name wherever a name is shown, and never beside a member', async () => {
    const api = fakeApi()
    wrap(
      api,
      <>
        <MemberLink member={{ id: OFFICIAL.id, username: 'splitpost', displayName: 'Splitpost' }} />
        <MemberLink member={{ id: 'm-1', username: 'jane', displayName: 'Jane' }} />
      </>,
    )
    await waitFor(() => expect(screen.getAllByTestId('official-badge')).toHaveLength(1))
    // Outside the link, so the link's name stays the display name.
    expect(screen.getByRole('link', { name: 'Splitpost' }).textContent).toBe('Splitpost')
  })

  it('shows the official welcome post in its own words on the profile and post page, with no tour button', async () => {
    const api = fakeApi()
    const post = { ...item(), officialKind: undefined } as unknown as Post
    wrap(api, <PostItem post={post} linkToPost={false} />)
    const body = await screen.findByTestId('official-welcome-body')
    expect(within(body).getByText('Find valuable content and people who share your interests.')).toBeTruthy()
    expect(within(body).queryByRole('heading', { name: "Don't just post. Get your split." })).toBeNull()
    expect(within(body).queryByRole('button', { name: /tour/i })).toBeNull()
    // The principles are laid out by name, not repeated as raw "Discover: ..." lines.
    expect(screen.queryByText(/^Discover: Find valuable content/)).toBeNull()
  })

  it('shows the same text from anyone else as an ordinary post', async () => {
    const api = fakeApi()
    const post = { ...item(), author: { id: 'm-1', username: 'jane', displayName: 'Jane' } } as unknown as Post
    wrap(api, <PostItem post={post} linkToPost={false} />)
    await waitFor(() => expect(api.officialAccount).toHaveBeenCalled())
    expect(screen.queryByTestId('official-welcome-body')).toBeNull()
    expect(screen.getByText(/Discover: Find valuable content/)).toBeTruthy()
  })

  it('recognises welcome text only at the start', () => {
    expect(isWelcomeText(WELCOME_BODY)).toBe(true)
    expect(isWelcomeText('Hello. Welcome to Splitpost. Here is how it works:')).toBe(false)
  })

  it('looks for the official account again when the member returns to the tab, until it exists', async () => {
    let ready = false
    const api = fakeApi({ officialAccount: vi.fn(async () => (ready ? OFFICIAL : null)) })
    wrap(api, <OfficialBadge memberId={OFFICIAL.id} />)
    await waitFor(() => expect(api.officialAccount).toHaveBeenCalledTimes(1))
    expect(screen.queryByTestId('official-badge')).toBeNull()
    ready = true
    fireEvent.focus(window)
    await waitFor(() => expect(screen.getByTestId('official-badge')).toBeTruthy())
    fireEvent.focus(window)
    expect(api.officialAccount).toHaveBeenCalledTimes(2)
  })
})

describe('the official account offers Follow or Unfollow only, on every surface (Nov 29)', () => {
  const official = { id: OFFICIAL.id, displayName: 'Splitpost', followedByMe: true, inMyClique: false }
  const member = { id: 'm-1', displayName: 'Jane', followedByMe: true, inMyClique: false }

  it('Discover, search and recommendation rows (compact) show Following, never Join Clique, for the official account', async () => {
    const api = fakeApi()
    wrap(api, <RelationshipButtons member={official} onChange={() => undefined} compact />)
    await waitFor(() => expect(screen.getByRole('button', { name: /Following/ })).toBeTruthy())
    expect(screen.queryByRole('button', { name: /Join Clique/ })).toBeNull()
  })

  it('full relationship buttons show Following, never Join Clique, for the official account', async () => {
    const api = fakeApi()
    wrap(api, <RelationshipButtons member={official} onChange={() => undefined} />)
    await waitFor(() => expect(api.officialAccount).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('button', { name: /Join Clique/ })).toBeNull())
    expect(screen.getByRole('button', { name: /Following/ })).toBeTruthy()
  })

  it('a member still gets Join Clique in the same rows', async () => {
    const api = fakeApi()
    wrap(api, <RelationshipButtons member={member} onChange={() => undefined} compact />)
    await waitFor(() => expect(api.officialAccount).toHaveBeenCalled())
    expect(screen.getByRole('button', { name: /Join Clique/ })).toBeTruthy()
  })

  it('Support never appears for the official account, and does for a member (the nonfinancial Support, SP-PRODUCT-007)', async () => {
    const api = fakeApi()
    const props = { onChange: () => undefined, onShare: () => undefined, onSeePosts: () => undefined }
    wrap(
      api,
      <>
        <SupportCreatorButton creator={{ id: OFFICIAL.id, username: 'splitpost', displayName: 'Splitpost', followedByMe: true, inMyClique: false }} {...props} />
        <SupportCreatorButton creator={{ id: 'm-1', username: 'jane', displayName: 'Jane', followedByMe: false, inMyClique: false }} {...props} />
      </>,
    )
    await waitFor(() => expect(api.officialAccount).toHaveBeenCalled())
    await waitFor(() => expect(screen.getAllByTestId('support-creator-button')).toHaveLength(1))
    expect(screen.getByTestId('support-creator-button').textContent).toBe('Support Jane')
  })
})
