import type { AuthErrorCode } from '@doscientos/auth-core'
import { AuthError } from '@doscientos/auth-core'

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

export function asAuthError(error: unknown, operation: string): AuthError {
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

export async function runAuthOperation<T>(
  operation: string,
  action: () => Promise<T>,
): Promise<T> {
  try {
    return await action()
  } catch (error) {
    throw asAuthError(error, operation)
  }
}

export function assertNoAuthError(error: unknown, operation: string): void {
  if (error) throw asAuthError(error, operation)
}

export function requireAuthData<T>(data: T | null, operation: string): T {
  if (data === null) throw new AuthError('unexpected_response', operation)
  return data
}
