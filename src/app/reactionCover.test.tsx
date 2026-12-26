// @vitest-environment jsdom
// v8.3: Thumbnail for a video reaction (reactionCover.tsx): the row in the reaction's preview and the cover's upload.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { AppApiProvider } from './AppApiContext'
import type { AppApi } from './api'
import { ReactionCoverRow, useReactionCover } from './reactionCover'

afterEach(cleanup)

const apiWith = (designV3: boolean, uploadVideoPoster = vi.fn(async () => undefined)) =>
  ({ features: async () => ({ designV3 }), uploadVideoPoster }) as unknown as AppApi
const wrap = (api: AppApi) => ({ children }: { children: ReactNode }) => <AppApiProvider api={api}>{children}</AppApiProvider>

describe('v8.3 reaction Thumbnail', () => {
  it('sends nothing without a chosen cover (the automatic poster stays), and the chosen JPEG to the clip once chosen', async () => {
    const uploadVideoPoster = vi.fn(async () => undefined)
    const { result } = renderHook(() => useReactionCover(), { wrapper: wrap(apiWith(true, uploadVideoPoster)) })
    await act(() => result.current.send('u1'))
    expect(uploadVideoPoster).not.toHaveBeenCalled()
    const jpeg = new Blob(['x'], { type: 'image/jpeg' })
    act(() => result.current.choose(jpeg))
    expect(result.current.jpeg).toBe(jpeg)
    await act(() => result.current.send('u1'))
    expect(uploadVideoPoster).toHaveBeenCalledWith('u1', jpeg)
    act(() => result.current.clear())
    expect(result.current.jpeg).toBeNull()
  })
  it('a refused cover stops the share with the refusal (the reaction is not created without it)', async () => {
    const refusal = new Error('image_invalid')
    const { result } = renderHook(() => useReactionCover(), { wrapper: wrap(apiWith(true, vi.fn(async () => Promise.reject(refusal)))) })
    act(() => result.current.choose(new Blob(['x'], { type: 'image/jpeg' })))
    await expect(result.current.send('u1')).rejects.toBe(refusal)
  })
  it('design_v3: a Thumbnail row (44px and more, a dialog) that opens the Thumbnail sheet', async () => {
    function Row() {
      const cover = useReactionCover()
      return <ReactionCoverRow clip={new Blob(['v'], { type: 'video/mp4' })} cover={cover} />
    }
    render(<Row />, { wrapper: wrap(apiWith(true)) })
    const row = await screen.findByTestId('reaction-cover-open')
    expect(row.getAttribute('aria-haspopup')).toBe('dialog')
    expect(row.className).toMatch(/min-h-12/)
    expect(row.textContent).toBe('ThumbnailAutomatic. Choose a frame or a photo')
    fireEvent.click(row)
    expect(await screen.findByTestId('cover-sheet')).toBeTruthy()
    expect(screen.getByTestId('cover-mode-video')).toBeTruthy()
    expect(screen.getByTestId('cover-mode-photo')).toBeTruthy()
  })
  it('classic (design_v3 off): no row', async () => {
    function Row() {
      const cover = useReactionCover()
      return <ReactionCoverRow clip={new Blob(['v'], { type: 'video/mp4' })} cover={cover} />
    }
    const features = vi.fn(async () => ({ designV3: false }))
    render(<Row />, { wrapper: wrap({ features, uploadVideoPoster: vi.fn() } as unknown as AppApi) })
    await waitFor(() => expect(features).toHaveBeenCalled())
    expect(screen.queryByTestId('reaction-cover-open')).toBeNull()
  })
})
