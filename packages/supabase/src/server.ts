import type {
  AccessContext,
  AuthUser,
  OrganizationAccessProvider,
} from '@doscientos/auth-core'
import { AuthError } from '@doscientos/auth-core'
import type { SupabaseClient } from '@supabase/supabase-js'

import { createSupabaseAuth, getCurrentUser, mapSupabaseUser, type SupabaseAuthOptions } from './auth.js'
import {
  assertNoAuthError,
  requireAuthData,
  runAuthOperation,
} from './errors.js'

export type InvitationOptions = { redirectTo: string; data?: Record<string, unknown> }

/** Options for destructive admin operations. Deletion only runs with an explicit confirmation. */
export type DeleteUserOptions = { confirm: true }

/** Server auth: the base provider plus helpers that verify identity with Supabase Auth. */
export type SupabaseServerAuth = ReturnType<typeof createSupabaseServerAuth>

/**
 * Accepts a framework-specific SSR client (Next, TanStack server, API route or Edge Function).
 * The returned auth verifies identity with `getUser()` — never with `getSession()` or a
 * token read from storage. `getSession()` and `getAccessToken()` are still available for
 * non-authorization uses (for example, forwarding a token), but they must not by
 * themselves establish who is making a server request.
 */
export function createSupabaseServerAuth(
  client: SupabaseClient,
  options: SupabaseAuthOptions = {},
) {
  const base = createSupabaseAuth(client, options)

  /**
   * Returns the verified user, or throws `AuthError('unauthenticated')`.
   * With no argument it verifies the session's access token with Supabase Auth.
   * With an access token (clients that send `Authorization: Bearer <token>`,
   * such as SACMA's server functions) it verifies that exact token.
   */
  const requireUser = async (accessToken?: string): Promise<AuthUser> => {
    const raw = await getCurrentUser(client, accessToken)
    if (!raw) throw new AuthError('unauthenticated', 'require_user')
    return mapSupabaseUser(raw, options)
  }

  return {
    ...base,
    requireUser,
    /**
     * Returns the verified user at assurance level AAL2, or throws
     * `AuthError('unauthenticated')` (no verified user) or
     * `AuthError('forbidden')` (verified, but not AAL2). Use it for sensitive
     * operations such as billing changes, role changes or user deletion.
     */
    async requireAal2(accessToken?: string): Promise<AuthUser> {
      const user = await requireUser(accessToken)
      const assurance = await base.mfa.getAssurance()
      if (assurance.currentLevel !== 'aal2') {
        throw new AuthError('forbidden', 'require_aal2')
      }
      return user
    },
  }
}

/**
 * Verifies the user and then their membership in one step, for server functions
 * and route handlers. Returns the verified user together with the access context
 * for the requested organization. Throws `AuthError('unauthenticated')` when
 * there is no verified user and `AuthError('forbidden')` when the user has no
 * active membership in that organization (or the membership belongs to someone
 * else). Only works with request-scoped cookie SSR clients: token-header
 * clients verify identity with `requireUser(token)` and load membership through
 * their own user-scoped (RLS) client, as SACMA does today.
 */
export async function requireContext<
  TRole extends string = string,
  TPermission extends string = string,
>(
  auth: Pick<SupabaseServerAuth, 'requireUser'>,
  orgAccess: OrganizationAccessProvider<TRole, TPermission>,
  organizationId?: string,
): Promise<{ user: AuthUser; context: AccessContext<TRole, TPermission> }> {
  const user = await auth.requireUser()
  const membership = await orgAccess.getMembership(organizationId)
  if (!membership || membership.status !== 'active' || membership.userId !== user.id) {
    throw new AuthError('forbidden', 'require_context')
  }
  return {
    user,
    context: {
      role: membership.role,
      permissions: membership.permissions,
      organizationId: membership.organizationId,
    },
  }
}

/** Import only from a server route, Edge Function or worker. Never expose this client in a browser bundle. */
export function createSupabaseAdminAuth(adminClient: SupabaseClient) {
  return {
    async inviteUser(email: string, options: InvitationOptions) {
      return runAuthOperation('admin_invite_user', async () => {
        const { data, error } = await adminClient.auth.admin.inviteUserByEmail(email, options)
        assertNoAuthError(error, 'admin_invite_user')
        return requireAuthData(data.user ?? null, 'admin_invite_user')
      })
    },
    async getUserById(userId: string) {
      return runAuthOperation('admin_get_user', async () => {
        const { data, error } = await adminClient.auth.admin.getUserById(userId)
        assertNoAuthError(error, 'admin_get_user')
        return requireAuthData(data.user ?? null, 'admin_get_user')
      })
    },
    /**
     * Deletes a user. Only runs with an explicit confirmation:
     * `deleteUser(userId, { confirm: true })`. Without it, throws
     * `AuthError('invalid_input')` and deletes nothing. This is deliberately
     * not a bare boolean: a stray `true` in a rollback is easy to write by
     * accident, while `{ confirm: true }` reads as a decision.
     */
    async deleteUser(userId: string, options: DeleteUserOptions) {
      if (options?.confirm !== true) {
        throw new AuthError('invalid_input', 'admin_delete_user', {
          cause: new Error('deleteUser requires explicit confirmation: pass { confirm: true }.'),
        })
      }
      return runAuthOperation('admin_delete_user', async () => {
        const { error } = await adminClient.auth.admin.deleteUser(userId)
        assertNoAuthError(error, 'admin_delete_user')
      })
    },
  }
}

export function safeNextPath(raw: string | null | undefined, fallback = '/'): string {
  const isSafe = (path: string | null | undefined): path is string => {
    if (
      !path ||
      !path.startsWith('/') ||
      path.startsWith('//') ||
      /[\u0000-\u001f\u007f\\]/.test(path)
    )
      return false
    return new URL(path, 'https://auth.invalid').origin === 'https://auth.invalid'
  }
  return isSafe(raw) ? raw : isSafe(fallback) ? fallback : '/'
}
