import type {
  AuthAssurance,
  AuthAssuranceLevel,
  AuthFactorStatus,
  AuthFactorType,
  AuthMfaChallenge,
  AuthMfaEnrollInput,
  AuthMfaEnrollFactorType,
  AuthMfaEnrollment,
  AuthMfaFactor,
  AuthMfaProvider,
} from '@doscientos/auth-core'
import { AuthError } from '@doscientos/auth-core'
import type { SupabaseClient } from '@supabase/supabase-js'

import { assertNoAuthError, requireAuthData, runAuthOperation } from './errors.js'

function mapAssuranceLevel(level: string | null): AuthAssuranceLevel | null {
  return level === 'aal1' || level === 'aal2' ? level : null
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
