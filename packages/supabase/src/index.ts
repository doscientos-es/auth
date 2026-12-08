export { createSupabaseAuth, type SupabaseAuthOptions } from './auth.js'
export { createSupabaseMfa } from './mfa.js'
export {
  createSupabaseOrganizationAccess,
  type SupabaseMembershipOptions,
} from './organization.js'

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
