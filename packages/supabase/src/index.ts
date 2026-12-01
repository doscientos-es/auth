import type {
  AuthAssurance,
  AuthChallengeOptions,
  AuthErrorCode,
  AuthFactorStatus,
  AuthFactorType,
  AuthMfaChallenge,
  AuthMfaEnrollInput,
  AuthMfaEnrollFactorType,
  AuthMfaEnrollment,
  AuthMfaFactor,
  AuthMfaProvider,
  AuthOtpSignInInput,
  AuthOtpVerificationInput,
  AuthProvider,
  AuthSession,
  AuthUser,
  AuthAssuranceLevel,
  Credentials,
  OAuthOptions,
  Unsubscribe,
  OrganizationAccessProvider,
  OrganizationMembership,
  OrganizationMode,
  AccessContext,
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

export type SupabaseAuthOptions = {
  displayNameMetadataKeys?: string[]
  avatarMetadataKeys?: string[]
}

const AUTH_ERROR_CODES: Record<string, AuthErrorCode> = {
  invalid_credentials: 'invalid_credentials',
  email_not_confirmed: 'email_not_confirmed',
  user_already_exists: 'user_already_exists',
  weak_password: 'weak_password',
  captcha_failed: 'captcha_failed',
  over_request_rate_limit: 'rate_limited',
  over_email_send_rate_limit: 'rate_limited',
  over_sms_send_rate_limit: 'rate_limited',
  otp_expired: 'invalid_otp',
  otp_disabled: 'invalid_otp',
  invalid_otp: 'invalid_otp',
  factor_not_found: 'factor_not_found',
  session_expired: 'session_expired',
  session_not_found: 'session_expired',
}

function asAuthError(error: unknown, operation: string): AuthError {
  if (error instanceof AuthError) return error
  const details = error && typeof error === 'object' ? (error as Record<string, unknown>) : {}
  const providerCode = typeof details.code === 'string' ? details.code : ''
  const status = typeof details.status === 'number' ? details.status : undefined
  const code =
    AUTH_ERROR_CODES[providerCode] ??
    (status === 429
      ? 'rate_limited'
      : error instanceof TypeError
        ? 'network_error'
        : 'provider_error')
  return new AuthError(code, operation, { cause: error })
}

async function runAuthOperation<T>(operation: string, action: () => Promise<T>): Promise<T> {
  try {
    return await action()
  } catch (error) {
    throw asAuthError(error, operation)
  }
}

function assertNoAuthError(error: unknown, operation: string): void {
  if (error) throw asAuthError(error, operation)
}

function requireAuthData<T>(data: T | null, operation: string): T {
  if (data === null) throw new AuthError('unexpected_response', operation)
  return data
}

function mapAssuranceLevel(level: string | null): AuthAssuranceLevel | null {
  return level === 'aal1' || level === 'aal2' ? level : null
}

export type SupabaseMembershipOptions<
  TRole extends string = string,
  TPermission extends string = string,
> = {
  mode?: OrganizationMode
  organizationId?: string
  table?: string
  userIdColumn?: string
  organizationIdColumn?: string
  roleColumn?: string
  permissionsColumn?: string
  statusColumn?: string
  organizationSelect?: string
  mapRole?: (value: unknown) => TRole
  mapPermission?: (value: unknown) => TPermission
}

export function createSupabaseAuth(
  client: SupabaseClient,
  options: SupabaseAuthOptions = {},
): AuthProvider & { mfa: AuthMfaProvider } {
  const mapUser = (user: User): AuthUser => ({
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
  })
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

export function createSupabaseMfa(client: SupabaseClient): AuthMfaProvider {
  const mapFactor = (factor: {
    id: string
    factor_type: AuthFactorType
    status: AuthFactorStatus
    friendly_name?: string | null
  }): AuthMfaFactor => ({
    id: factor.id,
    factorType: factor.factor_type,
    status: factor.status,
    friendlyName: factor.friendly_name ?? null,
  })

  const mapEnrollment = (data: {
    id: string
    type: AuthMfaEnrollFactorType
    friendly_name?: string | null
    totp?: { qr_code: string; secret: string; uri: string }
  }): AuthMfaEnrollment => ({
    factor: mapFactor({
      id: data.id,
      factor_type: data.type,
      status: 'unverified',
      friendly_name: data.friendly_name,
    }),
    qrCode: data.totp?.qr_code ?? null,
    secret: data.totp?.secret ?? null,
    uri: data.totp?.uri ?? null,
  })

  return {
    async listFactors() {
      return runAuthOperation('mfa_list_factors', async () => {
        const { data, error } = await client.auth.mfa.listFactors()
        assertNoAuthError(error, 'mfa_list_factors')
        return requireAuthData(data, 'mfa_list_factors').all.map(mapFactor)
      })
    },
    async enroll(input: AuthMfaEnrollInput = {}) {
      return runAuthOperation('mfa_enroll', async () => {
        const factorType = input.factorType ?? 'totp'
        if (factorType === 'phone') {
          if (!input.phone?.trim()) throw new AuthError('invalid_input', 'mfa_enroll')
          const { data, error } = await client.auth.mfa.enroll({
            factorType: 'phone',
            phone: input.phone,
            friendlyName: input.friendlyName,
          })
          assertNoAuthError(error, 'mfa_enroll')
          return mapEnrollment(requireAuthData(data, 'mfa_enroll'))
        }
        const { data, error } = await client.auth.mfa.enroll({
          factorType: 'totp',
          issuer: input.issuer,
          friendlyName: input.friendlyName,
        })
        assertNoAuthError(error, 'mfa_enroll')
        return mapEnrollment(requireAuthData(data, 'mfa_enroll'))
      })
    },
    async challenge(factorId: string): Promise<AuthMfaChallenge> {
      return runAuthOperation('mfa_challenge', async () => {
        const { data, error } = await client.auth.mfa.challenge({ factorId })
        assertNoAuthError(error, 'mfa_challenge')
        const challenge = requireAuthData(data, 'mfa_challenge')
        return {
          id: challenge.id,
          expiresAt: challenge.expires_at ? new Date(challenge.expires_at) : null,
        }
      })
    },
    async verify({ factorId, challengeId, code }) {
      return runAuthOperation('mfa_verify', async () => {
        const { error } = await client.auth.mfa.verify({ factorId, challengeId, code })
        assertNoAuthError(error, 'mfa_verify')
      })
    },
    async challengeAndVerify({ factorId, code }) {
      return runAuthOperation('mfa_challenge_and_verify', async () => {
        const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code })
        assertNoAuthError(error, 'mfa_challenge_and_verify')
      })
    },
    async unenroll(factorId: string) {
      return runAuthOperation('mfa_unenroll', async () => {
        const { error } = await client.auth.mfa.unenroll({ factorId })
        assertNoAuthError(error, 'mfa_unenroll')
      })
    },
    async getAssurance(): Promise<AuthAssurance> {
      return runAuthOperation('mfa_get_assurance', async () => {
        const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel()
        assertNoAuthError(error, 'mfa_get_assurance')
        const assurance = requireAuthData(data, 'mfa_get_assurance')
        return {
          currentLevel: mapAssuranceLevel(assurance.currentLevel),
          nextLevel: mapAssuranceLevel(assurance.nextLevel),
        }
      })
    },
  }
}

export function createSupabaseOrganizationAccess<
  TRole extends string = string,
  TPermission extends string = string,
>(
  client: SupabaseClient,
  options: SupabaseMembershipOptions<TRole, TPermission> = {},
): OrganizationAccessProvider<TRole, TPermission> {
  const config = {
    mode: 'single' as OrganizationMode,
    table: 'organization_memberships',
    userIdColumn: 'user_id',
    roleColumn: 'role',
    permissionsColumn: 'permissions',
    statusColumn: 'status',
    ...options,
  }
  const mapRole =
    options.mapRole ??
    ((value: unknown) => {
      if (value == null || String(value).trim() === '') {
        throw new Error('La membresía no contiene un rol válido.')
      }
      return String(value) as TRole
    })
  const mapPermission = options.mapPermission ?? ((value: unknown) => String(value) as TPermission)

  if (config.mode === 'multi' && !config.organizationIdColumn) {
    throw new Error('organizationIdColumn es obligatorio en modo multiempresa.')
  }

  async function readMemberships(organizationId?: string) {
    const user = await getCurrentUser(client)
    if (!user) return []
    const select = config.organizationSelect ? `*, ${config.organizationSelect}` : '*'
    let query = client
      .from(config.table)
      .select(select)
      .eq(config.userIdColumn, user.id)
      .eq(config.statusColumn, 'active')
    if (organizationId && config.organizationIdColumn) {
      query = query.eq(config.organizationIdColumn, organizationId)
    }
    const { data, error } = await query
    if (error) throw error
    return (data ?? []).map((row) =>
      normalizeMembership(
        row as unknown as Record<string, unknown>,
        config,
        mapRole,
        mapPermission,
      ),
    )
  }

  const singleOrganizationId = config.mode === 'single' ? config.organizationId : undefined
  const listMemberships = () => readMemberships(singleOrganizationId)

  const getMembership = async (organizationId = config.organizationId) => {
    if (!organizationId && config.mode === 'multi') {
      throw new Error(
        'organizationId es obligatorio al consultar una membresía en modo multiempresa.',
      )
    }
    if (singleOrganizationId && organizationId !== singleOrganizationId) return null
    const memberships = await readMemberships(organizationId)
    if (!organizationId) {
      if (memberships.length > 1)
        throw new Error(
          'Hay varias membresías; configura organizationId para seleccionar una empresa.',
        )
      return memberships[0] ?? null
    }
    const matching = memberships.filter(
      (membership) => membership.organizationId === organizationId,
    )
    if (matching.length > 1) throw new Error('Hay varias membresías activas para la misma empresa.')
    return matching[0] ?? null
  }

  return {
    mode: config.mode,
    listMemberships,
    getMembership,
    async getContext(
      organizationId = config.organizationId,
    ): Promise<AccessContext<TRole, TPermission> | null> {
      const membership = await getMembership(organizationId)
      return membership
        ? {
            role: membership.role,
            permissions: membership.permissions,
            organizationId: membership.organizationId,
          }
        : null
    },
  }
}

function normalizeMembership<TRole extends string, TPermission extends string>(
  row: Record<string, unknown>,
  config: {
    userIdColumn: string
    organizationIdColumn?: string
    organizationId?: string
    roleColumn: string
    permissionsColumn: string
    statusColumn: string
  },
  mapRole: (value: unknown) => TRole,
  mapPermission: (value: unknown) => TPermission,
): OrganizationMembership<TRole, TPermission> {
  const organization = row.organization as
    | { id?: string; name?: string; slug?: string | null }
    | null
    | undefined
  const rawPermissions = row[config.permissionsColumn]
  const permissions = Array.isArray(rawPermissions)
    ? rawPermissions.map((permission) => mapPermission(permission))
    : []
  const organizationId = config.organizationIdColumn
    ? row[config.organizationIdColumn]
    : (config.organizationId ?? 'default')
  if (
    (typeof organizationId !== 'string' && typeof organizationId !== 'number') ||
    String(organizationId).trim() === ''
  ) {
    throw new Error('La membresía no contiene un identificador de empresa válido.')
  }
  return {
    id: String(row.id),
    organizationId: String(organizationId),
    userId: String(row[config.userIdColumn]),
    role: mapRole(row[config.roleColumn]),
    permissions,
    status:
      (row[config.statusColumn] as OrganizationMembership<TRole, TPermission>['status']) ??
      'active',
    organization:
      organization?.id && organization.name
        ? { id: organization.id, name: organization.name, slug: organization.slug }
        : null,
  }
}

async function getCurrentUser(client: SupabaseClient): Promise<User | null> {
  try {
    const { data, error } = await client.auth.getUser()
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

export type {
  AuthAssurance,
  AuthAssuranceLevel,
  AuthChallengeOptions,
  AuthErrorCode,
  AuthFactorStatus,
  AuthFactorType,
  AuthMfaChallenge,
  AuthMfaEnrollInput,
  AuthMfaEnrollFactorType,
  AuthMfaEnrollment,
  AuthMfaFactor,
  AuthMfaProvider,
  AuthOtpSignInInput,
  AuthOtpVerificationInput,
  AuthOtpVerificationType,
  AuthProvider,
  AuthSession,
  AuthUser,
  Credentials,
  OAuthOptions,
} from '@doscientos/auth-core'
export { AuthError } from '@doscientos/auth-core'
