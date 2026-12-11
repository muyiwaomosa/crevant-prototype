/**
 * IR-1 (Dec 11, 2026): a name must never carry a password.
 *
 * A pilot member saw his registration password as his suggested username: the
 * "Your name" value reached user metadata and the first profile step held the
 * password. These checks keep a password out of every name the app stores or
 * shows, whatever put it there (typing, autofill or a password manager).
 *
 * looksLikePassword is mirrored on the server by ops.name_looks_like_password
 * (20270126700000): the same rule, so a direct API sign-up or profile save gets
 * the same answer as the form. Keep the two in step (credentialSafety.test.ts
 * and supabase/tests/101_ir1_registration_name_guard.sql share their cases).
 */

/** Characters that real names don't use but passwords do (apostrophes, hyphens and full stops stay allowed). */
const PASSWORD_SYMBOLS = /[!@#$%^&*_=+?/\\|<>~`;:"{}()[\]]/

/**
 * True for a single run of 8 or more characters, with no space, that has a
 * digit or a password symbol: Chrome, Safari and most
 * password managers generate exactly these, and names almost never look like
 * them. Names with spaces, apostrophes, hyphens, accents or any script pass,
 * and so do short handles ("Kate88"). After NFKC, so full-width digits and odd
 * spaces count as their plain forms.
 */
export function looksLikePassword(raw: string | null | undefined): boolean {
  const s = (raw ?? '').normalize('NFKC').trim()
  if ([...s].length < 8 || /\s/u.test(s)) return false
  return /[0-9]/.test(s) || PASSWORD_SYMBOLS.test(s)
}

/** Lowercase letters and digits only, accents removed: "Ab-c!1" and "abc1" compare equal. */
function compact(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

/** The registration name holds the password (as typed, ignoring case, or ignoring symbols, spaces and accents). */
export function nameContainsPassword(name: string, password: string): boolean {
  const p = password.normalize('NFKC').toLowerCase().trim()
  if (!p) return false
  if (name.normalize('NFKC').toLowerCase().includes(p)) return true
  const cp = compact(password)
  return cp.length >= 6 && compact(name).includes(cp)
}

/**
 * The password holds the name. Also catches a password cut short by the name
 * field's 50 character limit. Only for names of 8 or more letters and digits,
 * so a short name inside a long password is not refused.
 */
export function passwordContainsName(name: string, password: string): boolean {
  const cn = compact(name)
  return cn.length >= 8 && compact(password).includes(cn)
}

export const NAME_LOOKS_LIKE_PASSWORD = 'That looks like a password, not a name. Enter your name as you’d like people to see it.'
export const NAME_HOLDS_PASSWORD = 'Your name can’t include your password. Enter your name as you’d like people to see it.'
export const PASSWORD_HOLDS_NAME = 'Choose a password that doesn’t include your name.'

/** What's wrong with this name and password together, or null. Checked when the form is sent, whatever filled it. */
export function nameAndPasswordProblem(name: string, password: string): { field: 'name' | 'password'; message: string } | null {
  if (nameContainsPassword(name, password)) return { field: 'name', message: NAME_HOLDS_PASSWORD }
  if (looksLikePassword(name)) return { field: 'name', message: NAME_LOOKS_LIKE_PASSWORD }
  if (passwordContainsName(name, password)) {
    // A long name found inside the password is the password cut short by the field's limit, not a name.
    if ([...name.trim()].length >= 40) return { field: 'name', message: NAME_HOLDS_PASSWORD }
    return { field: 'password', message: PASSWORD_HOLDS_NAME }
  }
  return null
}
