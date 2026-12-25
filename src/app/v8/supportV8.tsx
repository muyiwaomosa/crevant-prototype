import { PictureAvatar } from '../avatars'
import { usePublicCreatorInfo } from '../profileIdentity'
import './profile-create.css'

/**
 * v8 redesign (design_v3 only): the head of the Support sheet, under its title ("Support Noor"): the creator's portrait
 * and "@handle · first creator topic" (the title already names them). Words only; the sheet's actions, the Staging-only prototype and its full note are
 * unchanged (supportCreator.tsx, supportPrototype.tsx).
 */
export function V8SupportHead({ creator }: { creator: { id: string; username: string; displayName: string } }) {
  const topic = usePublicCreatorInfo(creator.id).topics[0] ?? null
  return (
    <div className="v8s-head" data-testid="v8-support-head">
      <PictureAvatar id={creator.id} name={creator.displayName} size={44} />
      <small className="min-w-0">{[`@${creator.username}`, topic].filter(Boolean).join(' · ')}</small>
    </div>
  )
}
