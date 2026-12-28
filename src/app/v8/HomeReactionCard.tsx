import { useContext, type CSSProperties, type ReactNode, type Ref } from 'react'
import type { Post, PostReaction } from '../api'
import { usePostReaction } from '../reactions'
import { ReactionPostView } from '../reactionCard'
import { V8ColourBlock } from '../v8Primitives'
import { usePostField, type V8Field } from '../v8Colour'
import { V8HomeReact } from './HomeCard'
import { V8ReactionStrip } from './HomeReactions'
import { PhotoSrc, useHomeCards, useV8Skin } from './homeShared'
import { InlineReaction } from './homeFold'

/**
 * v8.1 Home (design_v3): a reaction post in the v8 colour-block language, in both skins (founder: "not every post has
 * the colorful design"; on Production a reaction such as "Oghale reacted to Olumuyiwa's video" was the old white card).
 *
 * The reaction itself is exactly the app's own (ReactionPostView, reactionCard.tsx): the reaction-led header ("Priya
 * reacted to Lena's video", the time, the quiet 50/50 label where it shows today, the menu), the players with their
 * picture-in-picture swap, sequencing, sound and seeking, the photo pair, the written reaction with its quoted original,
 * the permanence states. Only its surroundings change: it sits on a colour from the same palette as the other cards
 * (light: the rotating palette; dark: sampled from the original's photo where there is one), its text on that colour
 * at AA (the field's own text colour), with the counts pill (Like, Comment, Repost, Save, Share) and the white React
 * pill beneath it, and its own reactions strip when others reacted to it.
 *
 * Inline (InlineReaction): the same card opened inside an original's reactions strip (consolidated reactions,
 * v8/homeFold.tsx). It takes the strip's colour instead of a block of its own and has no strip of its own; it is still
 * the ordinary post card (FullPost), so its view, reading and video tracking are exactly the feed's.
 */

type Props = {
  post: Post
  reaction: PostReaction
  body: string
  editing: boolean
  watch: Ref<HTMLElement>
  menu: ReactNode
  when: ReactNode
  views?: ReactNode
  inClique?: boolean
  /** The card's own Like and Comment buttons (FullPost), then Repost, Save, Share (and the eye where it shows). */
  like: ReactNode
  comment: ReactNode
  actions: ReactNode
  takeAllowed: boolean
  identityOn: boolean
  onReactUse?: () => void
  above?: ReactNode
  below?: ReactNode
}

export function V8HomeReactionCard(props: Props) {
  const skin = useV8Skin()
  const original = props.reaction.original
  // The dark skin samples the original's photo (the picture the card leads with), as the other cards do.
  const sample = skin === 'dark' && original?.media?.kind === 'photo' ? original.id : null
  return <PhotoSrc id={sample}>{(src) => <Body {...props} src={src} sampleId={sample} />}</PhotoSrc>
}

function Body({ post, reaction, body, editing, watch, menu, when, views, inClique, like, comment, actions, takeAllowed, identityOn, onReactUse, above, below, src, sampleId }: Props & { src: string | null; sampleId: string | null }) {
  const skin = useV8Skin()
  const inline = useContext(InlineReaction)
  const cards = useHomeCards()
  const index = cards?.indexOf(post.id) ?? 0
  const avoidHue = skin === 'dark' ? cards?.hues.get(index - 1) : undefined
  // The reaction keeps this colour on its page and in Trending (usePostField).
  const field: V8Field = usePostField({ postId: post.id, sampleId: sampleId ? `post:${sampleId}` : null, src: sampleId ? (src ?? undefined) : null, index, skin, avoidHue })
  if (!inline) cards?.hues.set(index, field.hue)
  const info = usePostReaction(post.id)
  const react = takeAllowed ? <V8HomeReact post={post} identityOn={identityOn} onUse={onReactUse} /> : null
  const counts = (
    <div className="v8-counts v8h-counts" data-testid="post-actions">
      {like}
      {comment}
      {actions}
    </div>
  )
  const view = (
    <div className="v8h-rxv" data-testid="v8-reaction-view">
      <ReactionPostView post={post} reaction={reaction} body={body} editing={editing} menu={menu} when={when} views={views} inClique={inClique} />
    </div>
  )
  const takes = info?.takes ?? 0
  if (inline)
    return (
      <article ref={watch} aria-label={`Post by ${post.author.displayName}`} data-testid="post" data-post-id={post.id} data-variant="reaction" data-v8="home" data-inline="true" data-skin={skin} className="v8h-rxi">
        {view}
        <div className="v8-block-actions">
          {counts}
          {react}
        </div>
        {below}
      </article>
    )
  return (
    <div className="v8h-pw v8h-rxw" data-testid="post-flat" data-design="v8" style={{ '--v8-fs': field.strip, '--v8-t': field.text, '--v8-pill': field.pill, '--v8-f': field.field } as CSSProperties}>
      <article ref={watch} aria-label={`Post by ${post.author.displayName}`} data-testid="post" data-post-id={post.id} data-variant="reaction" data-v8="home" data-skin={skin}>
        {above && <div className="v8h-above">{above}</div>}
        <V8ColourBlock field={field} layout="light" counts={counts} react={react} label={`Reaction by ${post.author.displayName}`} className="v8h-card v8h-rxcard" testId="v8-block">
          {view}
        </V8ColourBlock>
        {takes > 0 && <V8ReactionStrip postId={post.id} count={takes} react={react} skin={skin} />}
        {below}
      </article>
    </div>
  )
}
