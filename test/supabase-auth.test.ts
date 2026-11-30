import { createSupabaseAuth, createSupabaseOrganizationAccess } from '@doscientos/auth-supabase'
import { describe, expect, it, vi } from 'vitest'

const missingSession = {
  __isAuthError: true,
  name: 'AuthSessionMissingError',
  message: 'Auth session missing!',
}

describe('Supabase user session', () => {
  it('returns null and no memberships when there is no session', async () => {
    const client = {
      auth: { getUser: vi.fn(async () => ({ data: { user: null }, error: missingSession })) },
      from: vi.fn(),
    }
    await expect(createSupabaseAuth(client as never).getUser()).resolves.toBeNull()
    await expect(
      createSupabaseOrganizationAccess(client as never).listMemberships(),
    ).resolves.toEqual([])
    expect(client.from).not.toHaveBeenCalled()
  })

  it('handles a missing-session error thrown by the client', async () => {
    const client = {
      auth: {
        getUser: vi.fn(async () => {
          throw missingSession
        }),
      },
    }
    await expect(createSupabaseAuth(client as never).getUser()).resolves.toBeNull()
  })

  it('propagates other errors instead of treating them as a missing session', async () => {
    const error = new Error('network unavailable')
    const client = { auth: { getUser: vi.fn(async () => ({ data: { user: null }, error })) } }
    await expect(createSupabaseAuth(client as never).getUser()).rejects.toMatchObject({
      name: 'AuthError',
      code: 'provider_error',
      operation: 'get_user',
      cause: error,
    })
    await expect(
      createSupabaseOrganizationAccess(client as never).listMemberships(),
    ).rejects.toMatchObject({
      name: 'AuthError',
      code: 'provider_error',
      operation: 'get_user',
      cause: error,
    })
  })

  it('maps a verified user', async () => {
    const client = {
      auth: {
        getUser: vi.fn(async () => ({
          data: {
            user: {
              id: 'user-1',
              email: 'user@example.test',
              user_metadata: { full_name: 'User' },
            },
          },
          error: null,
        })),
      },
    }
    await expect(createSupabaseAuth(client as never).getUser()).resolves.toMatchObject({
      id: 'user-1',
      name: 'User',
    })
  })

  it('passes captcha tokens to password and OTP sign-in', async () => {
    const auth = {
      signInWithPassword: vi.fn(async () => ({
        data: { session: { user: { id: 'u1', user_metadata: {} }, access_token: 'token' } },
        error: null,
      })),
      signInWithOtp: vi.fn(async () => ({ data: {}, error: null })),
    }
    const provider = createSupabaseAuth({ auth } as never)
    await provider.signIn({
      email: 'user@example.test',
      password: 'secret',
      captchaToken: 'captcha',
    })
    await provider.signInWithOtp?.({
      email: 'user@example.test',
      redirectTo: 'https://example.test/callback',
      captchaToken: 'captcha',
    })
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'user@example.test',
      password: 'secret',
      options: { captchaToken: 'captcha' },
    })
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'user@example.test',
      options: { emailRedirectTo: 'https://example.test/callback', captchaToken: 'captcha' },
    })
  })

  it('verifies an email OTP and maps the resulting session', async () => {
    const auth = {
      verifyOtp: vi.fn(async () => ({
        data: {
          session: { user: { id: 'u1', user_metadata: {} }, access_token: 'verified-token' },
        },
        error: null,
      })),
    }
    const provider = createSupabaseAuth({ auth } as never)
    await expect(
      provider.verifyOtp?.({ email: 'user@example.test', token: '123456', type: 'email' }),
    ).resolves.toMatchObject({ user: { id: 'u1' }, accessToken: 'verified-token' })
    expect(auth.verifyOtp).toHaveBeenCalledWith({
      email: 'user@example.test',
      token: '123456',
      type: 'email',
    })
  })

  it('supports TOTP MFA enrollment and assurance level mapping', async () => {
    const auth = {
      mfa: {
        enroll: vi.fn(async () => ({
          data: {
            id: 'factor-1',
            type: 'totp',
            friendly_name: 'Authenticator',
            totp: { qr_code: 'qr', secret: 'secret', uri: 'otpauth://totp' },
          },
          error: null,
        })),
        listFactors: vi.fn(async () => ({
          data: {
            all: [
              {
                id: 'factor-1',
                factor_type: 'totp',
                status: 'unverified',
                friendly_name: 'Authenticator',
              },
            ],
          },
          error: null,
        })),
        challenge: vi.fn(async () => ({
          data: { id: 'challenge-1', expires_at: '2026-11-30T12:00:00Z' },
          error: null,
        })),
        verify: vi.fn(async () => ({ data: {}, error: null })),
        getAuthenticatorAssuranceLevel: vi.fn(async () => ({
          data: { currentLevel: 'aal1', nextLevel: 'aal2' },
          error: null,
        })),
      },
    }
    const provider = createSupabaseAuth({ auth } as never)
    await expect(provider.mfa.enroll({ friendlyName: 'Authenticator' })).resolves.toMatchObject({
      factor: { id: 'factor-1', factorType: 'totp', status: 'unverified' },
      qrCode: 'qr',
      secret: 'secret',
      uri: 'otpauth://totp',
    })
    await expect(provider.mfa.listFactors()).resolves.toMatchObject([
      { id: 'factor-1', factorType: 'totp' },
    ])
    await expect(provider.mfa.challenge('factor-1')).resolves.toMatchObject({
      id: 'challenge-1',
      expiresAt: expect.any(Date),
    })
    await expect(
      provider.mfa.verify({ factorId: 'factor-1', challengeId: 'challenge-1', code: '123456' }),
    ).resolves.toBeUndefined()
    expect(auth.mfa.verify).toHaveBeenCalledWith({
      factorId: 'factor-1',
      challengeId: 'challenge-1',
      code: '123456',
    })
    await expect(provider.mfa.getAssurance()).resolves.toEqual({
      currentLevel: 'aal1',
      nextLevel: 'aal2',
    })
  })
})
