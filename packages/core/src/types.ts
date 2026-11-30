export type AuthMetadata = Record<string, unknown>

export type AuthUser<TMetadata extends AuthMetadata = AuthMetadata> = {
  id: string
  email: string | null
  name: string | null
  avatarUrl: string | null
  metadata: TMetadata
}

export type AuthSession<TUser extends AuthUser = AuthUser> = {
  user: TUser
  accessToken: string | null
  expiresAt: Date | null
}

export type AuthChallengeOptions = { captchaToken?: string }
export type Credentials = { email: string; password: string } & AuthChallengeOptions
export type OAuthOptions = {
  redirectTo: string
  provider?: string
  queryParams?: Record<string, string>
}
export type AuthOtpSignInInput = {
  redirectTo?: string
  shouldCreateUser?: boolean
  metadata?: AuthMetadata
  captchaToken?: string
} & ({ email: string; phone?: never } | { phone: string; email?: never })
export type AuthOtpVerificationType =
  | 'email'
  | 'sms'
  | 'magiclink'
  | 'recovery'
  | 'invite'
  | 'email_change'
  | 'phone_change'
  | 'signup'
export type AuthOtpVerificationInput = {
  token: string
  type: AuthOtpVerificationType
} & ({ email: string; phone?: never } | { phone: string; email?: never })
export type Unsubscribe = () => void
export type AuthStateCallback<TUser extends AuthUser = AuthUser> = (
  session: AuthSession<TUser> | null,
) => void

export type AuthFactorType = 'totp' | 'phone' | 'webauthn' | 'recovery_code'
export type AuthMfaEnrollFactorType = 'totp' | 'phone'
export type AuthFactorStatus = 'verified' | 'unverified'
export type AuthMfaFactor = {
  id: string
  factorType: AuthFactorType
  status: AuthFactorStatus
  friendlyName: string | null
}
export type AuthMfaEnrollment = {
  factor: AuthMfaFactor
  qrCode: string | null
  secret: string | null
  uri: string | null
}
export type AuthMfaEnrollInput = {
  factorType?: AuthMfaEnrollFactorType
  friendlyName?: string
  issuer?: string
  phone?: string
}
export type AuthMfaChallenge = { id: string; expiresAt: Date | null }
export type AuthAssuranceLevel = 'aal1' | 'aal2'
export type AuthAssurance = {
  currentLevel: AuthAssuranceLevel | null
  nextLevel: AuthAssuranceLevel | null
}

export interface AuthMfaProvider {
  listFactors(): Promise<readonly AuthMfaFactor[]>
  enroll(input?: AuthMfaEnrollInput): Promise<AuthMfaEnrollment>
  challenge(factorId: string): Promise<AuthMfaChallenge>
  verify(input: { factorId: string; challengeId: string; code: string }): Promise<void>
  challengeAndVerify(input: { factorId: string; code: string }): Promise<void>
  unenroll(factorId: string): Promise<void>
  getAssurance(): Promise<AuthAssurance>
}

export interface AuthProvider<TUser extends AuthUser = AuthUser> {
  getSession(): Promise<AuthSession<TUser> | null>
  getUser(): Promise<TUser | null>
  getAccessToken(): Promise<string | null>
  refreshSession(): Promise<AuthSession<TUser> | null>
  signIn(credentials: Credentials): Promise<AuthSession<TUser>>
  /** Optional capability for providers that support passwordless sign-in. */
  signInWithOtp?(input: AuthOtpSignInInput): Promise<void>
  /** Optional capability for providers that support passwordless sign-in. */
  verifyOtp?(input: AuthOtpVerificationInput): Promise<AuthSession<TUser> | null>
  signInWithOAuth(options: OAuthOptions): Promise<void>
  signOut(): Promise<void>
  requestPasswordReset(
    email: string,
    redirectTo: string,
    options?: AuthChallengeOptions,
  ): Promise<void>
  updatePassword(password: string): Promise<void>
  onAuthStateChange(callback: AuthStateCallback<TUser>): Unsubscribe
  /** Optional capability: not every provider or tenant supports MFA. */
  mfa?: AuthMfaProvider
}

export type AccessContext<TRole extends string = string, TPermission extends string = string> = {
  role: TRole
  permissions: readonly TPermission[]
  organizationId?: string
}

export type Organization = { id: string; name: string; slug?: string | null }

export type OrganizationMembership<
  TRole extends string = string,
  TPermission extends string = string,
> = {
  id: string
  organizationId: string
  userId: string
  role: TRole
  permissions: readonly TPermission[]
  status: 'active' | 'invited' | 'suspended' | 'removed'
  organization?: Organization | null
}

export type OrganizationMode = 'single' | 'multi'

export interface OrganizationAccessProvider<
  TRole extends string = string,
  TPermission extends string = string,
> {
  mode: OrganizationMode
  listMemberships(): Promise<readonly OrganizationMembership<TRole, TPermission>[]>
  getMembership(organizationId?: string): Promise<OrganizationMembership<TRole, TPermission> | null>
  getContext(organizationId?: string): Promise<AccessContext<TRole, TPermission> | null>
}

export type AccessDefinition = Record<string, readonly string[]>
export type RoleOf<T extends AccessDefinition> = keyof T & string
export type PermissionOf<T extends AccessDefinition> = T[RoleOf<T>][number]

export type PermissionMap<TRole extends string, TPermission extends string> = {
  [role in TRole]: readonly TPermission[]
}
