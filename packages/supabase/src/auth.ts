import type {
  AuthChallengeOptions,
  AuthMfaProvider,
  AuthOtpSignInInput,
  AuthOtpVerificationInput,
  AuthProvider,
  AuthSession,
  AuthUser,
  Credentials,
  OAuthOptions,
  Unsubscribe,
} from '@doscientos/auth-core'
import { AuthError } from '@doscientos/auth-core'
import {
  isAuthError,
  type AuthChangeEvent,
  type Provider,
  type Session,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js'

import { assertNoAuthError, asAuthError, requireAuthData, runAuthOperation } from './errors.js'
import { createSupabaseMfa } from './mfa.js'

export type SupabaseAuthOptions = {
  displayNameMetadataKeys?: string[]
  avatarMetadataKeys?: string[]
}

export function mapSupabaseUser(user: User, options: SupabaseAuthOptions = {}): AuthUser {
  return {
    id: user.id,
    email: user.email ?? null,
    name: firstMetadataString(
      user.user_metadata,
      options.displayNameMetadataKeys ?? ['full_name', 'name', 'display_name'],
    ),
    avatarUrl: firstMetadataString(
      user.user_metadata,
      options.avatarMetadataKeys ?? ['avatar_url', 'picture'],
    ),
    metadata: user.user_metadata ?? {},
  }
}

export function createSupabaseAuth(
  client: SupabaseClient,
  options: SupabaseAuthOptions = {},
): AuthProvider & { mfa: AuthMfaProvider } {
  const mapUser = (user: User): AuthUser => mapSupabaseUser(user, options)
  const mapSession = (session: Session): AuthSession => ({
    user: mapUser(session.user),
    accessToken: session.access_token ?? null,
    expiresAt: session.expires_at ? new Date(session.expires_at * 1000) : null,
  })

  const mfa = createSupabaseMfa(client)
  const getSession = () =>
    runAuthOperation('get_session', async () => {
      const { data, error } = await client.auth.getSession()
      assertNoAuthError(error, 'get_session')
      return data.session ? mapSession(data.session) : null
    })

  return {
    async getSession() {
      return getSession()
    },
    async getUser() {
      const user = await getCurrentUser(client)
      return user ? mapUser(user) : null
    },
    async getAccessToken() {
      return (await getSession())?.accessToken ?? null
    },
    async refreshSession() {
      return runAuthOperation('refresh_session', async () => {
        const { data, error } = await client.auth.refreshSession()
        assertNoAuthError(error, 'refresh_session')
        return data.session ? mapSession(data.session) : null
      })
    },
    async signIn(credentials: Credentials) {
      return runAuthOperation('sign_in', async () => {
        const { email, password, captchaToken } = credentials
        const { data, error } = await client.auth.signInWithPassword({
          email,
          password,
          ...(captchaToken ? { options: { captchaToken } } : {}),
        })
        assertNoAuthError(error, 'sign_in')
        if (!data.session) throw new AuthError('unexpected_response', 'sign_in')
        return mapSession(data.session)
      })
    },
    async signInWithOtp(input: AuthOtpSignInInput) {
      return runAuthOperation('sign_in_with_otp', async () => {
        const { email, phone, redirectTo, shouldCreateUser, metadata, captchaToken } = input
        const commonOptions = {
          ...(shouldCreateUser !== undefined ? { shouldCreateUser } : {}),
          ...(metadata ? { data: metadata } : {}),
          ...(captchaToken ? { captchaToken } : {}),
        }
        const { error } = email
          ? await client.auth.signInWithOtp({
              email,
              options: { ...commonOptions, ...(redirectTo ? { emailRedirectTo: redirectTo } : {}) },
            })
          : await client.auth.signInWithOtp({ phone: phone!, options: commonOptions })
        assertNoAuthError(error, 'sign_in_with_otp')
      })
    },
    async verifyOtp(input: AuthOtpVerificationInput) {
      return runAuthOperation('verify_otp', async () => {
        const { data, error } = await client.auth.verifyOtp(input)
        assertNoAuthError(error, 'verify_otp')
        return data.session ? mapSession(data.session) : null
      })
    },
    async signInWithOAuth(options: OAuthOptions) {
      return runAuthOperation('sign_in_with_oauth', async () => {
        const { error } = await client.auth.signInWithOAuth({
          provider: (options.provider ?? 'google') as Provider,
          options: { redirectTo: options.redirectTo, queryParams: options.queryParams },
        })
        assertNoAuthError(error, 'sign_in_with_oauth')
      })
    },
    async signOut() {
      return runAuthOperation('sign_out', async () => {
        const { error } = await client.auth.signOut()
        assertNoAuthError(error, 'sign_out')
      })
    },
    async requestPasswordReset(
      email: string,
      redirectTo: string,
      challengeOptions: AuthChallengeOptions = {},
    ) {
      return runAuthOperation('request_password_reset', async () => {
        const { error } = await client.auth.resetPasswordForEmail(email, {
          redirectTo,
          ...(challengeOptions.captchaToken ? { captchaToken: challengeOptions.captchaToken } : {}),
        })
        assertNoAuthError(error, 'request_password_reset')
      })
    },
    async updatePassword(password: string) {
      return runAuthOperation('update_password', async () => {
        const { error } = await client.auth.updateUser({ password })
        assertNoAuthError(error, 'update_password')
      })
    },
    onAuthStateChange(callback) {
      let active = true
      const { data } = client.auth.onAuthStateChange((_event: AuthChangeEvent, session) => {
        if (active) callback(session ? mapSession(session) : null)
      })
      const unsubscribe: Unsubscribe = () => {
        active = false
        data.subscription.unsubscribe()
      }
      return unsubscribe
    },
    mfa,
  }
}

/**
 * Verifies the caller with Supabase Auth and returns the user, or null when there
 * is no session. Unlike `getSession()`, this never trusts stored session data on
 * its own: with no token it verifies the session's access token with the server,
 * and with a token it verifies that exact token (the pattern used by clients that
 * send the access token in an `Authorization: Bearer` header instead of cookies).
 */
export async function getCurrentUser(
  client: SupabaseClient,
  accessToken?: string,
): Promise<User | null> {
  try {
    const { data, error } = accessToken
      ? await client.auth.getUser(accessToken)
      : await client.auth.getUser()
    if (error) {
      if (isAuthError(error) && error.name === 'AuthSessionMissingError') return null
      throw asAuthError(error, 'get_user')
    }
    return data.user ?? null
  } catch (error) {
    if (isAuthError(error) && error.name === 'AuthSessionMissingError') return null
    throw asAuthError(error, 'get_user')
  }
}

function firstMetadataString(metadata: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys)
    if (typeof metadata[key] === 'string' && metadata[key]) return metadata[key]
  return null
}
