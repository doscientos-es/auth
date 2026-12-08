export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'invalid_input'
  | 'user_already_exists'
  | 'weak_password'
  | 'captcha_failed'
  | 'rate_limited'
  | 'invalid_otp'
  | 'factor_not_found'
  | 'session_expired'
  | 'network_error'
  | 'unexpected_response'
  | 'provider_error'
  | 'unauthenticated'
  | 'forbidden'

/** Stable, provider-neutral error shape. Keep provider details in `cause`, not user-facing messages. */
export class AuthError extends Error {
  readonly name = 'AuthError'

  constructor(
    readonly code: AuthErrorCode,
    readonly operation: string,
    options?: ErrorOptions,
  ) {
    super(`Authentication ${operation.replaceAll('_', ' ')} failed.`, options)
  }
}
