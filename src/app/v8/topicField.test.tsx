// @vitest-environment jsdom
import { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppApi, PostLabelOptions } from '../api'
import { AppApiProvider } from '../AppApiContext'
import { NO_CATEGORY, type PostCategory } from '../content'
import { MentionSuggestions } from '../mentionSuggest'
import { V8TopicField, categoriesOf, findTopics } from './topicField'

const t = (id: string, label: string, subject: string) => ({ id, label, subject, sensitivity: null }) as never
const OPTIONS = {
  subjects: [
    { id: 'int.music', label: 'Music', legacySlug: 'music', sensitivity: null },
    { id: 'int.food', label: 'Food & cooking', legacySlug: 'food', sensitivity: null },
    { id: 'int.faith', label: 'Faith & Spirituality', legacySlug: null, sensitivity: null },
  ],
  topics: [
    t('food.baking', 'Baking', 'int.food'), t('food.quick', 'Quick meals', 'int.food'), t('food.vegan', 'Plant-based', 'int.food'), t('food.world', 'World cuisines', 'int.food'),
    t('music.gospel', 'Gospel', 'int.music'),
  ],
  purposes: [],
  suggested: { subjects: ['int.food'], topics: ['food.world'], purposes: [] },
} as unknown as PostLabelOptions

const saved = vi.fn<(v: PostCategory) => void>()
function Field({ start = NO_CATEGORY, options = OPTIONS }: { start?: PostCategory; options?: PostLabelOptions | null }) {
  const [v, setV] = useState(start)
  return <V8TopicField value={v} onChange={(x) => (saved(x), setV(x))} topics={[{ slug: 'food', label: 'Food & cooking' }] as never} options={options} />
}
const show = (ui: React.ReactNode, api: Partial<AppApi> = {}) => render(<AppApiProvider api={{ features: async () => ({ ux13ThreeTopics: true }), ...api } as unknown as AppApi}>{ui}</AppApiProvider>)
afterEach(() => {
  cleanup()
  saved.mockClear()
})

describe('V8TopicField: what a post is about', () => {
  it('the member’s own category first, none preselected; a category is enough, and its topics come after', () => {
    show(<Field />)
    const tiles = within(screen.getByTestId('topic-quick')).getAllByRole('button')
    expect(tiles.map((b) => b.textContent)).toEqual(['Food & cooking', 'Music', 'Faith & Spirituality'])
    expect(tiles.every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true)
    fireEvent.click(tiles[0])
    expect(saved).toHaveBeenLastCalledWith({ topic: 'food', labels: { subject: 'int.food', topics: [], purpose: null } })
    expect(screen.getByRole('button', { name: 'Topic: Food & cooking. Change' })).toBeTruthy()
    // Their own topic first, only topics of this category.
    expect(screen.getAllByTestId('topic-option').map((b) => b.textContent)).toEqual(['World cuisines', 'Baking', 'Quick meals', 'Plant-based'])
  })

  it('up to the limit, then the rest wait until one is taken off', () => {
    show(<Field start={{ topic: 'food', labels: { subject: 'int.food', topics: [], purpose: null } }} />)
    const limit = Number(screen.getByTestId('topic-specific').textContent!.match(/Up to (\d)/)![1])
    for (let i = 0; i < limit; i++) fireEvent.click(screen.getAllByTestId('topic-option')[0])
    expect(screen.getAllByTestId('topic-chip')).toHaveLength(limit)
    expect((screen.getAllByTestId('topic-option') as HTMLButtonElement[]).every((b) => b.disabled)).toBe(true)
    fireEvent.click(screen.getAllByTestId('topic-chip')[0])
    expect((screen.getAllByTestId('topic-option') as HTMLButtonElement[]).every((b) => !b.disabled)).toBe(true)
  })

  it('search says which category a topic is in, and choosing it sets both', async () => {
    show(<Field />)
    fireEvent.click(screen.getByTestId('composer-topic'))
    const sheet = within(await screen.findByTestId('topic-sheet'))
    fireEvent.change(sheet.getByRole('searchbox'), { target: { value: 'gosp' } })
    expect(sheet.getByTestId('topic-found').textContent).toBe('GospelIn Music')
    fireEvent.click(sheet.getByRole('button', { name: /Gospel/ }))
    expect(saved).toHaveBeenLastCalledWith({ topic: 'music', labels: { subject: 'int.music', topics: ['music.gospel'], purpose: null } })
    await waitFor(() => expect(screen.queryByTestId('topic-sheet')).toBeNull())
  })

  it('changing the category drops the old one’s topics and keeps the purpose', async () => {
    show(<Field start={{ topic: 'food', labels: { subject: 'int.food', topics: ['food.baking'], purpose: 'teach' as never } }} />)
    fireEvent.click(screen.getByTestId('composer-topic'))
    fireEvent.click(within(await screen.findByTestId('topic-sheet')).getByRole('button', { name: 'Faith & Spirituality' }))
    expect(saved).toHaveBeenLastCalledWith({ topic: '', labels: { subject: 'int.faith', topics: [], purpose: 'teach' } })
  })

  it('a post that holds a topic of another category shows it, and it can be taken off', () => {
    show(<Field start={{ topic: 'food', labels: { subject: 'int.food', topics: ['food.baking', 'music.gospel'], purpose: null } }} />)
    expect(screen.getAllByTestId('topic-chip').map((b) => b.textContent)).toEqual(['Baking', 'Gospel'])
    // Taking off the only topic of its own category: the server reads the first topic's category as the post's.
    fireEvent.click(screen.getByRole('button', { name: 'Baking' }))
    expect(saved).toHaveBeenLastCalledWith({ topic: 'music', labels: { subject: 'int.music', topics: ['music.gospel'], purpose: null } })
  })

  it('without labels, the plain topics', () => {
    show(<Field options={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Food & cooking' }))
    expect(saved).toHaveBeenLastCalledWith({ ...NO_CATEGORY, topic: 'food' })
    expect(screen.queryByTestId('topic-specific')).toBeNull()
  })

  it('findTopics: names that start with the words first, then the catalog’s other words', () => {
    const c = categoriesOf([], OPTIONS)
    const names = (q: string, w?: Map<string, string[]>) => findTopics(c, q, w).map((f) => f.topic?.label ?? f.category.label)
    expect(names('co')).toEqual(['Food & cooking'])
    expect(names('bread')).toEqual([])
    expect(names('bread', new Map([['food.baking', ['bread', 'cakes']]]))).toEqual(['Baking'])
    expect(names('  ')).toEqual([])
  })
})

describe('Mention in Create: faces to tap', () => {
  it('shows people for a bare @, narrows, and says so when there is no one', async () => {
    const people = [{ id: 'a', username: 'mia', displayName: 'Mia Cole' }]
    const mentionSuggestions = vi.fn(async (q: string) => (q === 'zz' ? [] : people)) as never
    const choose = vi.fn()
    const api = { mentionSuggestions } as Partial<AppApi>
    const { rerender } = show(<MentionSuggestions query="" onChoose={choose} faces />, api)
    fireEvent.click(await screen.findByTestId('mention-suggestion'))
    expect(choose).toHaveBeenCalledWith('mia')
    rerender(<AppApiProvider api={api as AppApi}><MentionSuggestions query="zz" onChoose={choose} faces /></AppApiProvider>)
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('No one found for “zz”. Try their username.'))
  })
})
