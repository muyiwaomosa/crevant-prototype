// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AppApiProvider } from './AppApiContext'
import { ProfileForm, forgetRegistrationName } from './MemberArea'
import { AppApiError, toAppError, messageFor, type AppApi } from './api'

// IR-1: a display name that looks like a password is never saved through the profile form; an existing one is left alone.
describe('IR-1 profile form', () => {
  afterEach(cleanup)
  function setup(initial?: { username: string; displayName: string }) {
    const saveProfile = vi.fn(async () => {})
    render(
      <AppApiProvider api={{ saveProfile } as unknown as AppApi}>
        <ProfileForm onSaved={() => {}} submitLabel="Save" initial={initial} />
      </AppApiProvider>,
    )
    return saveProfile
  }

  it('refuses a new password-like display name before anything is sent', async () => {
    const save = setup()
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ada_n' } })
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Synth3tic!Pass-IR1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('That looks like a password, not a name. Choose the name people will see.')).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })

  it('saves an ordinary name, and an unchanged existing name', async () => {
    const save = setup({ username: 'kate', displayName: 'Legacy2024Name' })
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'kate_b' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith({ username: 'kate_b', displayName: 'Legacy2024Name' }))
    cleanup()
    const again = setup()
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ada_n' } })
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Ada Lovelace' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(again).toHaveBeenCalledWith({ username: 'ada_n', displayName: 'Ada Lovelace' }))
  })

  it("the server's refusal has its own message", () => {
    const e = toAppError({ message: 'display_name_password_like', code: 'P0001' })
    expect(e).toBeInstanceOf(AppApiError)
    expect(messageFor(e)).toBe('That looks like a password, not a name. Choose the name people will see.')
  })

  it('forgetRegistrationName clears only display_name in the account metadata, and never throws', async () => {
    const updateUser = vi.fn(async () => ({ data: {}, error: null }))
    await forgetRegistrationName({ auth: { updateUser } })
    expect(updateUser).toHaveBeenCalledWith({ data: { display_name: null } })
    await expect(forgetRegistrationName({ auth: { updateUser: vi.fn(async () => { throw new Error('offline') }) } })).resolves.toBeUndefined()
    await expect(forgetRegistrationName(null)).resolves.toBeUndefined()
  })
})
