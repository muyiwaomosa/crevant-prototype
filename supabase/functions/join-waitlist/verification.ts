// BL-009: the waitlist verification email. Pure, so it can be unit tested.
// The link carries the token after '#', so it never reaches a server log:
// the public site's /waitlist/verify page reads it and posts it back.
import { escapeHtml, footer, type Mail, type SendResult } from '../_shared/email.ts'

export const VERIFY_PATH = '/waitlist/verify'

/** The site origin links point at: https only, and one of the allowed origins. */
export function verifyOriginFor(origin: string, allowed: string[]): string | null {
  return /^https:\/\/[a-z0-9.-]+$/.test(origin) && allowed.includes(origin) ? origin : null
}

export function verificationMail(to: string, origin: string, token: string): Mail {
  const link = `${origin}${VERIFY_PATH}#${token}`
  const privacy = `${origin}/privacy`
  const f = footer('You are receiving this because this address was entered on the Splitpost waitlist.')
  const text = [
    'Confirm your email for the Splitpost waitlist',
    '',
    'Open this link to confirm the address. Only confirmed addresses can be considered for the invitation-only pilot.',
    link,
    '',
    'The link works once and expires in 48 hours.',
    "If you didn't join the waitlist, ignore this email: an unconfirmed address is never invited, and it is deleted under our retention policy.",
    `How we handle your information: ${privacy}`,
    '',
    f.text,
  ].join('\n')
  const html = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#111;max-width:520px;margin:0 auto;padding:24px">
<h1 style="font-size:20px">Confirm your email for the Splitpost waitlist</h1>
<p>Open this link to confirm the address. Only confirmed addresses can be considered for the invitation-only pilot.</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#1d3fd8;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none">Confirm my email</a></p>
<p style="font-size:13px">The link works once and expires in 48 hours.</p>
<p style="font-size:13px">If you didn't join the waitlist, ignore this email: an unconfirmed address is never invited, and it is deleted under our retention policy.</p>
<p style="font-size:13px"><a href="${escapeHtml(privacy)}">How we handle your information</a></p>
${f.html}
</body></html>`
  return { to, subject: 'Confirm your email for the Splitpost waitlist', text, html }
}

// ---------------------------------------------------------------------------
// SP-PRODUCT-005A A17: verification emails are tested on Staging only.
//
// The email goes out only when every one of these holds: the function runs on staging or local Supabase (the waitlist
// project, which is Production, needs the separate founder approval below), a usable sending key (RESEND_API_KEY) and
// an allowed https verification origin (WAITLIST_VERIFY_ORIGIN) are set, the database login works, and the database
// issued a token (the address is on the list and unverified). Otherwise nothing is sent and the visitor gets the same
// answer.

/**
 * The founder's approval for verification emails on the waitlist project (Production). It changes only by a reviewed
 * pull request, after the privacy notice that describes the email is approved and published; until then the waitlist
 * project sends no verification email even with a key set. (Staging and local Supabase need no approval.)
 */
export const PRODUCTION_VERIFICATION_EMAILS_APPROVED: boolean = false

export type WaitlistProject = 'staging' | 'local' | 'waitlist' | null

/** Whether this project may send verification emails at all. */
export function verificationEmailsAllowed(project: WaitlistProject, productionApproved: boolean = PRODUCTION_VERIFICATION_EMAILS_APPROVED): boolean {
  return project === 'staging' || project === 'local' || (project === 'waitlist' && productionApproved === true)
}

/** Why no verification email can be sent here, for the function's log (fixed text, never a secret), or null. */
export function verificationEmailProblem(project: WaitlistProject, keySet: boolean, verifyOrigin: string | null, productionApproved: boolean = PRODUCTION_VERIFICATION_EMAILS_APPROVED): string | null {
  if (!verificationEmailsAllowed(project, productionApproved)) {
    return project === 'waitlist' ? 'verification emails are not approved on the waitlist project (Production); none is sent' : 'not a waitlist project; no verification email is sent'
  }
  if (!keySet) return 'RESEND_API_KEY is not set; no verification email is sent and entries stay unverified'
  if (!verifyOrigin) return 'WAITLIST_VERIFY_ORIGIN is not an https origin in WAITLIST_ALLOWED_ORIGINS; no verification email is sent'
  return null
}

export interface AfterJoinDeps {
  project: WaitlistProject
  productionApproved?: boolean
  verifyOrigin: string | null
  resendKey: string
  /** The database's single-use 48-hour token for this address, or null (not on the list, already verified). */
  issue(email: string): Promise<string | null>
  send(mail: Mail, key: string): Promise<SendResult>
}

/** join-waitlist's step after an accepted submission (BL-009), behind the A17 gate. Throws only when the provider refused. */
export function makeAfterJoin(d: AfterJoinDeps): (email: string) => Promise<'sent' | 'skipped'> {
  return async (email) => {
    if (!verificationEmailsAllowed(d.project, d.productionApproved ?? PRODUCTION_VERIFICATION_EMAILS_APPROVED) || !d.verifyOrigin || !d.resendKey) return 'skipped'
    const token = await d.issue(email)
    if (!token) return 'skipped'
    const sent = await d.send(verificationMail(email, d.verifyOrigin, token), d.resendKey)
    if (!sent.ok) throw new Error(sent.error)
    return 'sent'
  }
}
