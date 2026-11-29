import { describe, expect, it, vi } from 'vitest'
import { createSupabaseAuth, createSupabaseOrganizationAccess } from '@doscientos/auth-supabase'

const missingSession = { __isAuthError: true, name: 'AuthSessionMissingError', message: 'Auth session missing!' }

describe('Supabase user session', () => {
  it('returns null and no memberships when there is no session', async () => {
    const client = {
      auth: { getUser: vi.fn(async () => ({ data: { user: null }, error: missingSession })) },
      from: vi.fn(),
    }
    await expect(createSupabaseAuth(client as never).getUser()).resolves.toBeNull()
    await expect(createSupabaseOrganizationAccess(client as never).listMemberships()).resolves.toEqual([])
    expect(client.from).not.toHaveBeenCalled()
  })

  it('handles a missing-session error thrown by the client', async () => {
    const client = { auth: { getUser: vi.fn(async () => { throw missingSession }) } }
    await expect(createSupabaseAuth(client as never).getUser()).resolves.toBeNull()
  })

  it('propagates other errors instead of treating them as a missing session', async () => {
    const error = new Error('network unavailable')
    const client = { auth: { getUser: vi.fn(async () => ({ data: { user: null }, error })) } }
    await expect(createSupabaseAuth(client as never).getUser()).rejects.toBe(error)
    await expect(createSupabaseOrganizationAccess(client as never).listMemberships()).rejects.toBe(error)
  })

  it('maps a verified user', async () => {
    const client = { auth: { getUser: vi.fn(async () => ({
      data: { user: { id: 'user-1', email: 'user@example.test', user_metadata: { full_name: 'User' } } },
      error: null,
    })) } }
    await expect(createSupabaseAuth(client as never).getUser()).resolves.toMatchObject({ id: 'user-1', name: 'User' })
  })
})