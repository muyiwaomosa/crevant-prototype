/**
 * The official welcome post's body (founder acceptance, Nov 28): the existing
 * visual "How Splitpost works" (WelcomeIntro, inline) instead of plain text,
 * with the app tour one tap away. The post itself is unchanged: the same post,
 * written once by ops.setup_official_account, read here wherever it appears
 * (the "From Splitpost" slot on Home, the official profile, the post page).
 */
import { Link } from 'react-router-dom'
import { buttonClass } from '../components/ui'
import { useTour } from './tour'
import { WelcomeIntro } from './welcome'

/** The welcome text ops.setup_official_account writes. Only ever true for the official account's posts (checked by the caller). */
export function isWelcomeText(body: string): boolean {
  return /^Welcome to Splitpost\. Here is how it works:/.test(body.trim())
}

export function OfficialWelcomeBody({ postId }: { postId?: string }) {
  const tour = useTour()
  return (
    <div data-testid="official-welcome-body">
      <WelcomeIntro inline />
      <div className="flex flex-wrap gap-2 px-4 pb-4 sm:px-5">
        {tour && (
          <button type="button" onClick={() => tour.start()} className={buttonClass('secondary')}>
            Take the app tour
          </button>
        )}
        {postId && (
          <Link to={`/app/post/${postId}`} className={buttonClass('secondary')}>
            Open the post
          </Link>
        )}
      </div>
    </div>
  )
}
