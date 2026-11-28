import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseAuth, type SupabaseAuthOptions } from './index.js'

export type SupabaseBrowserConfig = {
  url: string
  publishableKey: string
  storageKey?: string
  persistSession?: boolean
  autoRefreshToken?: boolean
  detectSessionInUrl?: boolean
  flowType?: 'implicit' | 'pkce'
}

/**
 * Browser convenience factory. Supabase Auth uses localStorage/BroadcastChannel
 * by default, so login, logout and refresh propagate between tabs sharing the
 * same origin and storageKey. Keep one client singleton per browser app.
 */
export function createSupabaseBrowserAuth(
  config: SupabaseBrowserConfig,
  options: SupabaseAuthOptions = {},
): { client: SupabaseClient; auth: ReturnType<typeof createSupabaseAuth> } {
  const client = createClient(config.url, config.publishableKey, {
    auth: {
      persistSession: config.persistSession ?? true,
      autoRefreshToken: config.autoRefreshToken ?? true,
      detectSessionInUrl: config.detectSessionInUrl ?? true,
      flowType: config.flowType ?? 'pkce',
      ...(config.storageKey ? { storageKey: config.storageKey } : {}),
    },
  })
  return { client, auth: createSupabaseAuth(client, options) }
}
