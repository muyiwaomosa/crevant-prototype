import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { MentionSuggestion } from './api'
import { useAppApi } from './AppApiContext'
import { PictureAvatar } from './avatars'

/**
 * SP-PRODUCT-004 B1 (mentions), shared by the simplified composer and every comment, reply and conversation box
 * (TextComposer): finding the handle being written, offering people for it and putting the chosen one in its place.
 * Email addresses are left alone (an @ straight after a letter or digit is never a mention).
 */

/** The handle being written just before the cursor (without its @), or null. */
export function activeMention(text: string, caret: number): string | null {
  const m = /(?:^|[^a-z0-9_])@([a-z0-9_]{0,30})$/i.exec(text.slice(0, caret))
  return m ? m[1] : null
}

/** The text with the handle before the cursor replaced by @username and a space, and where the cursor goes. */
export function insertMention(text: string, caret: number, username: string): { text: string; caret: number } | null {
  const query = activeMention(text, caret)
  if (query === null) return null
  const from = caret - query.length - 1
  const after = text.slice(caret)
  const add = `@${username}${/^\s/.test(after) ? '' : ' '}`
  return { text: text.slice(0, from) + add + after, caret: from + add.length }
}

/**
 * People to offer for the handle being written, connected people first. Asked a moment after typing pauses; shows
 * nothing when there is no one to offer, the server can't answer, or the function is missing.
 */
export function MentionSuggestions({ query, onChoose, faces = false }: { query: string; onChoose: (username: string) => void; /** Create (design_v3): people as a row of faces, and a line saying what to do when there is no one to show. */ faces?: boolean }) {
  const api = useAppApi()
  const [found, setFound] = useState<{ query: string; people: MentionSuggestion[] } | null>(null)
  useEffect(() => {
    if (!api.mentionSuggestions) return
    let live = true
    const t = setTimeout(() => {
      api.mentionSuggestions!(query).then(
        (people) => live && setFound({ query, people: people ?? [] }),
        () => live && setFound({ query, people: [] }),
      )
    }, 150)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [api, query])
  const people = found?.query === query ? found.people : []
  if (faces) {
    if (!api.mentionSuggestions || found === null) return null
    const waiting = found.query !== query
    return (
      <div className="v8n-people" data-testid="mention-people">
        <p role="status">{people.length > 0 || waiting ? 'Tap someone to mention them and let them know. Or keep typing a name.' : query ? `No one found for “${query}”. Try their username.` : 'Type a name or username.'}</p>
        {people.length > 0 && (
          <ul aria-label="People to mention" data-testid="mention-suggestions">
            {people.map((m) => (
              <li key={m.id}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onChoose(m.username)} data-testid="mention-suggestion">
                  <PictureAvatar id={m.id} name={m.displayName} size={52} />
                  <b>{m.displayName}</b>
                  <small>@{m.username}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  }
  if (people.length === 0) return null
  return (
    <ul role="listbox" aria-label="People to mention" className="mt-1 overflow-hidden rounded-card border border-hairline bg-card shadow-sm" data-testid="mention-suggestions">
      {people.map((m) => (
        <li key={m.id} role="option" aria-selected="false">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChoose(m.username)}
            className="flex min-h-11 w-full items-center gap-2.5 px-3 py-1.5 text-left hover:bg-ink-50"
            data-testid="mention-suggestion"
          >
            <PictureAvatar id={m.id} name={m.displayName} size={28} />
            <span className="min-w-0">
              <span className="block truncate text-body font-semibold text-ink-900">{m.displayName}</span>
              <span className="block truncate text-meta text-ink-500">@{m.username}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/**
 * SP-PRODUCT-005 B3: the same @ suggestions for any plain text box whose words become a post's text (editing a
 * published post or reaction, a reaction's caption, a written reaction). The box passes its ref, reports where the
 * cursor is (track, from onChange and onSelect), and shows `suggestions` under itself. Choosing a member puts @username
 * in place and keeps the cursor after it. The server decides who is recorded (and alerted) when the text is saved.
 */
export function useMentionField(
  value: string,
  setValue: (next: string) => void,
  enabled: boolean,
): {
  ref: RefObject<HTMLTextAreaElement | null>
  track: (el: HTMLTextAreaElement) => void
  suggestions: ReactNode
} {
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const [caret, setCaret] = useState<number | null>(null)
  const end = Math.min(caret ?? value.length, value.length)
  const query = enabled ? activeMention(value, end) : null
  function choose(username: string) {
    const next = insertMention(value, end, username)
    if (!next) return
    setValue(next.text)
    setCaret(next.caret)
    requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.setSelectionRange?.(next.caret, next.caret)
    })
  }
  return {
    ref,
    track: (el) => setCaret(el.selectionStart ?? null),
    suggestions: query !== null ? <MentionSuggestions query={query} onChoose={choose} /> : null,
  }
}
