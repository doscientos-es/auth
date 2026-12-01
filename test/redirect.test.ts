import { describe, expect, it } from 'vitest'
import { safeNextPath } from '@doscientos/auth-supabase/server'

describe('safeNextPath', () => {
  it('preserves local paths, queries and fragments', () => {
    expect(safeNextPath('/inicio?tab=one#section')).toBe('/inicio?tab=one#section')
  })

  it.each(['https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', '/\n/evil.example'])
    ('rejects an external or ambiguous redirect: %s', (path) => {
      expect(safeNextPath(path, '/inicio')).toBe('/inicio')
    })

  it('rejects unsafe fallback paths as well', () => {
    expect(safeNextPath(null, '/\\evil.example')).toBe('/')
  })
})