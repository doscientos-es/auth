import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseAuth, type SupabaseAuthOptions } from './index.js'

export type InvitationOptions = { redirectTo: string; data?: Record<string, unknown> }

/** Accepts a framework-specific SSR client (Next, TanStack server, API route or Edge Function). */
export function createSupabaseServerAuth(client: SupabaseClient, options: SupabaseAuthOptions = {}) {
  return createSupabaseAuth(client, options)
}

/** Import only from a server route, Edge Function or worker. Never expose this client in a browser bundle. */
export function createSupabaseAdminAuth(adminClient: SupabaseClient) {
  return {
    async inviteUser(email: string, options: InvitationOptions) {
      const { data, error } = await adminClient.auth.admin.inviteUserByEmail(email, options)
      if (error) throw error
      return data.user
    },
    async getUserById(userId: string) {
      const { data, error } = await adminClient.auth.admin.getUserById(userId)
      if (error) throw error
      return data.user
    },
    async deleteUser(userId: string) {
      const { error } = await adminClient.auth.admin.deleteUser(userId)
      if (error) throw error
    },
  }
}

export function safeNextPath(raw: string | null | undefined, fallback = '/'): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : fallback
}
