import { describe, expect, it } from 'vitest'
import { readSupabasePublicEnv } from '@doscientos/auth-supabase/env'

describe('readSupabasePublicEnv', () => {
  it('supports custom framework variable names', () => {
    expect(readSupabasePublicEnv({ VITE_SUPABASE_URL: ' https://example.supabase.co ', VITE_SUPABASE_KEY: 'key' }, { url: 'VITE_SUPABASE_URL', key: 'VITE_SUPABASE_KEY' })).toEqual({ url: 'https://example.supabase.co', publishableKey: 'key' })
  })

  it('fails with a useful message when public config is incomplete', () => {
    expect(() => readSupabasePublicEnv({})).toThrow('Faltan las variables públicas de Supabase')
  })
})
