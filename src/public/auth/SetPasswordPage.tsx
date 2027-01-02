import { useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { buttonClass } from '../../components/ui'
import { useAuth } from '../../auth/AuthProvider'
import { AuthCard, Message, PasswordField } from './AuthUi'

export const MIN_PASSWORD_LENGTH = 10
const MAX_PASSWORD_BYTES = 72 // the password hashing limit

/** Returns a message when the password is not acceptable, otherwise null. */
export function passwordProblem(password: string, confirm: string): string | null {
  if ([...password].length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) return 'That password is too long. Use a shorter one.'
  if (password !== confirm) return "The two passwords don't match."
  return null
}

/**
 * Why Supabase Auth refused a password (weak_password, with its reasons). "pwned": its exact text is on a public list of
 * passwords leaked from other sites, however long it is; nothing to do with this member's Splitpost account.
 */
export function weakPasswordMessage(err: unknown): string {
  const reasons = (err as { reasons?: unknown } | null)?.reasons
  const has = (r: string) => Array.isArray(reasons) && reasons.includes(r)
  if (has('pwned')) return "This password is on a public list of passwords leaked from other websites, so it's easier to guess. Please choose a different one."
  if (has('length')) return `Choose a longer password, with at least ${MIN_PASSWORD_LENGTH} characters.`
  return 'This password is too easy to guess. Please choose a different one.'
}

/** Choose a password after accepting an invitation or resetting it. Signed-in members only. */
export function SetPasswordPage() {
  const { client } = useAuth()
  const navigate = useNavigate()
  const reason = (useLocation().state as { reason?: string } | null)?.reason
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!client || saving) return
    const problem = passwordProblem(password, confirm)
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    setError(null)
    const { error: err } = await client.auth.updateUser({ password })
    setSaving(false)
    if (!err) {
      navigate('/app', { replace: true, state: { passwordSet: true } })
      return
    }
    if (err.code === 'weak_password') setError(weakPasswordMessage(err))
    else if (err.code === 'same_password') setError('Choose a password different from your current one.')
    else setError('We could not save your password. Please try again.')
  }

  return (
    <AuthCard
      title={reason === 'recovery' ? 'Choose a new password' : 'Choose your password'}
      intro={<p>You will use it with your email address to sign in to Splitpost.</p>}
    >
      <form onSubmit={onSubmit} className="grid gap-[18px]" noValidate>
        {error && <Message tone="error">{error}</Message>}
        <PasswordField
          id="new-password"
          label="New password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          required
        />
        <PasswordField
          id="confirm-password"
          label="Type it again"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
        />
        <button type="submit" disabled={saving} className={`${buttonClass('primary', 'lg')} w-full`}>
          {saving ? 'Saving…' : 'Save password'}
        </button>
      </form>
    </AuthCard>
  )
}
