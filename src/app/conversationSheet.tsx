import type { Post } from './api'
import { Sheet } from '../components/ui'
import { ConversationSection } from './conversations'

/**
 * SP-PRODUCT-004 (slide-up conversations, concept approved Dec 15): while design_v2 and conversations are on, a
 * card's comment control opens the post's whole conversation in a sheet over the post, instead of the latest
 * comments under the card. It is the same ConversationSection as the post page: the same threads, replies, pins,
 * hiding, follow and mute, the same comment functions and the same server rules for points. Nothing is earned by
 * opening it. Escape, the scrim, Close or a swipe down closes it, and focus goes back to the comment control.
 */
export function ConversationSheet({ post, count, onClose, onCount }: { post: Post; count: number; onClose: () => void; onCount: (n: number) => void }) {
  return (
    <Sheet
      open
      onClose={onClose}
      title="Conversation"
      description={count === 1 ? '1 comment' : `${count} comments`}
      testId="conversation-sheet"
      side
    >
      <ConversationSection post={post} onChanged={async () => undefined} variant="sheet" onCount={onCount} />
    </Sheet>
  )
}
