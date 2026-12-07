import type { RegistrationOutcome } from './api'

/**
 * Why a signed-in account has no pilot membership yet (the registration
 * claim's answers, 20261130000000), in the member's words. Also shown on the
 * register page when the early capacity check (20270119000000) answers full,
 * paused, referrer_limit or invalid before the password step. Its own module,
 * so public pages use it without loading the members area.
 */
export const REGISTRATION_MESSAGES: Record<RegistrationOutcome, string> = {
  link_required: "Your account hasn't been approved for the Splitpost pilot yet. You can join with an invitation or referral link, or join the waitlist.",
  not_confirmed: 'Confirm your email address first, using the link we sent you.',
  invalid: "The invitation or referral link you used isn't valid any more. Ask for a new link, or join the waitlist.",
  paused: 'Registration is paused right now. Please try again later, or join the waitlist.',
  closed: "The Splitpost pilot isn't open to new members yet. Please check back soon.",
  full: 'The pilot is full for now. Please try again later, or join the waitlist.',
  referrer_limit: 'This link has been used a lot today. Please try again tomorrow.',
  policies_required: "Splitpost's terms and policies have changed since you signed up. Please accept the current versions to finish joining.",
  retry: "We couldn't set up your access just now. Please try again.",
}
