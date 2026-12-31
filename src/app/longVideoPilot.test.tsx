// @vitest-environment jsdom
// The founder's list for the pilot of longer videos (long_videos), and what the app does with a pilot member's limits.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, createSupabaseApi, type AppApi, type LongVideoPilot } from './api'
import { AppApiProvider } from './AppApiContext'
import { LongVideoPilotPanel } from './longVideoPilot'
import { MAX_SOURCE_BYTES, checkVideo, prepareAndUpload } from './videoPrep'

vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({}) }))
afterEach(cleanup)

const show = (api: Partial<AppApi>) =>
  render(
    <AppApiProvider api={api as AppApi}>
      <LongVideoPilotPanel />
    </AppApiProvider>,
  )

describe('the longer videos pilot panel', () => {
  it('lists, adds and removes members', async () => {
    let r: LongVideoPilot = { on: false, members: [] }
    const change = vi.fn(async (username: string, allowed: boolean) => {
      r = { on: false, members: allowed ? [{ username, displayName: 'Priya', videos: 2, usedBytes: 1.5 * 1073741824 }] : [] }
    })
    show({ founderLongVideos: async () => r, founderLongVideoMember: change })
    expect(await screen.findByText('Nobody but you yet.')).toBeTruthy()
    expect(screen.getByTestId('long-video-pilot').textContent).toContain('once the Longer videos switch is on')
    fireEvent.change(screen.getByLabelText('Add a member by username'), { target: { value: ' priya ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to the pilot' }))
    expect(await screen.findByText(/2 longer videos, 1\.5 of 3 GB used/)).toBeTruthy()
    expect(change).toHaveBeenCalledWith('priya', true)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Priya' }))
    await waitFor(() => expect(change).toHaveBeenLastCalledWith('priya', false))
    expect(await screen.findByText('Nobody but you yet.')).toBeTruthy()
  })
  it('says why a member could not be added', async () => {
    show({ founderLongVideos: async () => ({ on: true, members: [] }), founderLongVideoMember: async () => Promise.reject(new AppApiError('member_not_found')) })
    fireEvent.change(await screen.findByLabelText('Add a member by username'), { target: { value: 'nobody' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to the pilot' }))
    expect(await screen.findByText('There is no active member with that username.')).toBeTruthy()
  })
  it('shows nothing on a database without it', async () => {
    const rpc = vi.fn(async (name: string) => ({ data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name}() in the schema cache` } }))
    const api = createSupabaseApi({ rpc } as unknown as SupabaseClient, 'me')
    await expect(api.founderLongVideos!()).resolves.toBeNull()
    await expect(api.founderLongVideoMember!('a', true)).rejects.toBeTruthy()
    const { container } = show(api)
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(3))
    expect(container.innerHTML).toBe('')
  })
})

describe('the file a longer video comes from', () => {
  const steps = (check: ReturnType<typeof vi.fn>) => ({ check: check as unknown as typeof checkVideo, convert: vi.fn() as never, poster: vi.fn() as never })
  const run = (limits: object) => {
    const check = vi.fn(async (..._a: unknown[]) => Promise.reject(new AppApiError('video_too_long')))
    return prepareAndUpload({} as AppApi, new Blob(['x']), 'post', { stage() {}, progress() {} }, undefined, steps(check), limits).then(
      () => [],
      () => check.mock.calls[0].slice(1),
    )
  }
  it('may be larger for a pilot member only', async () => {
    expect(await run({ maxSeconds: 1200, maxSourceBytes: 6442450944 })).toEqual([1200, 6442450944])
    expect(await run({ maxSeconds: 300, maxSourceBytes: 6442450944 })).toEqual([300])
    expect(await run({})).toEqual([300])
  })
  it('is refused before anything is read', async () => {
    const big = { size: MAX_SOURCE_BYTES + 1 } as Blob
    await expect(checkVideo(big)).rejects.toMatchObject({ code: 'video_source_too_large' })
    await expect(checkVideo({ size: 6442450945 } as Blob, 1200, 6442450944)).rejects.toMatchObject({ code: 'video_source_too_large' })
    await expect(checkVideo(big, 1200, 6442450944)).rejects.not.toMatchObject({ code: 'video_source_too_large' })
  })
})
