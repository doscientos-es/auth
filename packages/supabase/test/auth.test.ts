import { AuthSessionMissingError, type SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { createSupabaseAuth, createSupabaseOrganizationAccess, type SupabaseMembershipOptions } from '@doscientos/auth-supabase'
import { createSupabaseServerAuth, safeNextPath } from '@doscientos/auth-supabase/server'

const user = {
  id: 'staff-user',
  email: 'staff@example.test',
  user_metadata: { name: 'Test User', picture: 'https://app.example.test/avatar.png' },
}

function fixture(rows: Record<string, unknown>[] = []) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    then: vi.fn().mockImplementation((resolve) => Promise.resolve({ data: rows, error: null }).then(resolve)),
  }
  const client = {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user }, error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      refreshSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    },
    from: vi.fn(() => query),
  }
  return { client, query, supabase: client as unknown as SupabaseClient }
}

describe('session reads', () => {
  it('treats the SDK no-session state as anonymous without querying memberships', async () => {
    const { client, supabase } = fixture()
    const missing = { data: { user: null, session: null }, error: new AuthSessionMissingError() }
    client.auth.getUser.mockResolvedValue(missing)
    client.auth.getSession.mockResolvedValue(missing)
    client.auth.refreshSession.mockResolvedValue(missing)
    const auth = createSupabaseAuth(supabase)
    const access = createSupabaseOrganizationAccess(supabase)
    await expect(auth.getUser()).resolves.toBeNull()
    await expect(auth.getSession()).resolves.toBeNull()
    await expect(auth.getAccessToken()).resolves.toBeNull()
    await expect(auth.refreshSession()).resolves.toBeNull()
    await expect(access.listMemberships()).resolves.toEqual([])
    await expect(access.getContext()).resolves.toBeNull()
    expect(client.from).not.toHaveBeenCalled()
  })

  it('propagates real errors from both Auth and membership reads', async () => {
    const { client, query, supabase } = fixture()
    const access = createSupabaseOrganizationAccess(supabase)
    const auth = createSupabaseAuth(supabase)
    const databaseError = { message: 'Membership query failed' }
    query.then.mockImplementation((resolve) => Promise.resolve({ data: null, error: databaseError }).then(resolve))
    await expect(access.listMemberships()).rejects.toBe(databaseError)
    const authError = Object.assign(new Error('Auth unavailable'), { status: 503 })
    client.auth.getUser.mockResolvedValue({ data: { user: null }, error: authError })
    client.auth.getSession.mockResolvedValue({ data: { session: null }, error: authError })
    client.auth.refreshSession.mockResolvedValue({ data: { session: null }, error: authError })
    await expect(auth.getUser()).rejects.toBe(authError)
    await expect(auth.getSession()).rejects.toBe(authError)
    await expect(auth.refreshSession()).rejects.toBe(authError)
    await expect(access.listMemberships()).rejects.toBe(authError)
  })

  it('maps a session through the injected client and verifies identity through getUser()', async () => {
    const { client, supabase } = fixture()
    client.auth.refreshSession.mockResolvedValue({
      data: { session: { user, access_token: 'example-token', expires_at: 1_800_000_000 } },
      error: null,
    })
    const auth = createSupabaseServerAuth(supabase)
    await expect(auth.getUser()).resolves.toMatchObject({ id: user.id, name: 'Test User' })
    expect(client.auth.getUser).toHaveBeenCalledOnce()
    expect(client.auth.getSession).not.toHaveBeenCalled()
    await expect(auth.refreshSession()).resolves.toMatchObject({
      user: { id: user.id }, accessToken: 'example-token', expiresAt: new Date(1_800_000_000_000),
    })
  })
})

const north = {
  id: 'membership-1', staff_id: user.id, company_id: 'north', position: 'staff', grants: ['jobs.read'],
  state: 'active', organization: { id: 'north', name: 'North' },
}
const south = {
  id: 'membership-2', staff_id: user.id, company_id: 'south', position: 'owner', grants: ['billing.manage'],
  state: 'active', organization: { id: 'south', name: 'South' },
}
const settings = {
  table: 'staff', organizationIdColumn: 'company_id', userIdColumn: 'staff_id', statusColumn: 'state',
  roleColumn: 'position', permissionsColumn: 'grants', organizationSelect: 'organization:companies(id,name,slug)',
} as const

describe('organization access', () => {
  it('limits the configured single organization and preserves identity, role and organization name', async () => {
    const { query, supabase } = fixture([south, north])
    const access = createSupabaseOrganizationAccess(supabase, { ...settings, organizationId: 'north' })
    await expect(access.listMemberships()).resolves.toEqual([
      { id: north.id, userId: user.id, organizationId: 'north', role: 'staff', permissions: ['jobs.read'], status: 'active', organization: { id: 'north', name: 'North', slug: null } },
    ])
    expect(query.eq.mock.calls).toEqual([['staff_id', user.id], ['state', 'active'], ['company_id', 'north']])
    await expect(access.getContext('south')).resolves.toBeNull()
    await expect(access.getContext()).resolves.toEqual({ organizationId: 'north', role: 'staff', permissions: ['jobs.read'] })
  })

  it('lists organizations but does not infer a selected organization in multi mode', async () => {
    const { client, query, supabase } = fixture([north, south])
    const access = createSupabaseOrganizationAccess(supabase, { ...settings, mode: 'multi' })
    await expect(access.getMembership()).resolves.toBeNull()
    await expect(access.getContext()).resolves.toBeNull()
    expect(client.from).not.toHaveBeenCalled()
    await expect(access.listMemberships()).resolves.toMatchObject([{ organizationId: 'north' }, { organizationId: 'south' }])
    await expect(access.getMembership('south')).resolves.toMatchObject({ id: south.id, organizationId: 'south' })
    expect(query.eq).toHaveBeenLastCalledWith('company_id', 'south')
  })

  it('does not infer authorization from ambiguous, incomplete, inactive or unrelated membership data', async () => {
    const rows = [
      { ...north, id: 'duplicate' }, north,
      { ...south, staff_id: 'another-staff-user' }, { ...south, state: 'suspended' },
      { ...south, company_id: null }, { ...south, position: null },
    ]
    const { supabase } = fixture(rows)
    const access = createSupabaseOrganizationAccess(supabase, { ...settings, mode: 'multi' })
    await expect(access.getContext('north')).resolves.toBeNull()
    await expect(access.getContext('south')).resolves.toBeNull()
    await expect(access.listMemberships()).resolves.toHaveLength(2)
  })

  it('keeps the legacy single mode for rows from a dedicated single-organization table', async () => {
    const { supabase } = fixture([{ id: 'membership-1', user_id: user.id, status: 'active', role: 'staff' }])
    const access = createSupabaseOrganizationAccess(supabase)
    await expect(access.getContext()).resolves.toEqual({ organizationId: 'default', role: 'staff', permissions: [] })
  })

  it('enforces scope configuration for JavaScript callers too', () => {
    const { supabase } = fixture()
    for (const options of [{ mode: 'multi' }, { organizationId: 'north' }]) {
      expect(() => createSupabaseOrganizationAccess(supabase, options as SupabaseMembershipOptions)).toThrow('organizationIdColumn')
    }
    const options = { ...settings, mode: 'multi', organizationId: 'north' } as unknown as SupabaseMembershipOptions
    expect(() => createSupabaseOrganizationAccess(supabase, options)).toThrow('En modo multi')
  })
})

describe('safeNextPath', () => {
  it('returns a normalized app-local path and preserves query and fragment', () => {
    expect(safeNextPath('/auth/../inicio?tab=agenda#today')).toBe('/inicio?tab=agenda#today')
  })

  it('uses only internal fallbacks, including when no next path is supplied', () => {
    expect(safeNextPath(null, '/inicio')).toBe('/inicio')
    expect(safeNextPath('inicio')).toBe('/')
    expect(safeNextPath('https://example.test/inicio', '/inicio')).toBe('/inicio')
    expect(safeNextPath(undefined, 'https://example.test/inicio')).toBe('/')
  })
})
