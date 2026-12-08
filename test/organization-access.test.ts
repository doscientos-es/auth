import { createSupabaseOrganizationAccess } from '@doscientos/auth-supabase'
import { describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>

function mockClient(rows: Row[], userId = 'user-1') {
  const filters: Array<[string, unknown]> = []
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn((column: string, value: unknown) => {
      filters.push([column, value])
      return query
    }),
    then: (resolve: (value: { data: Row[]; error: null }) => unknown) =>
      Promise.resolve({
        data: rows.filter((row) => filters.every(([column, value]) => row[column] === value)),
        error: null,
      }).then(resolve),
  }
  return {
    client: {
      auth: { getUser: vi.fn(async () => ({ data: { user: { id: userId } }, error: null })) },
      from: vi.fn(() => {
        filters.length = 0
        return query
      }),
    },
    query,
  }
}

const member = (organizationId: string, role = 'member'): Row => ({
  id: `membership-${organizationId}`,
  user_id: 'user-1',
  company_id: organizationId,
  role,
  permissions: [],
  status: 'active',
})

describe('organization access', () => {
  it('does not attribute membership in another organization to the configured single organization', async () => {
    const { client, query } = mockClient([member('company-b', 'admin')])
    const access = createSupabaseOrganizationAccess(client as never, {
      mode: 'single',
      organizationId: 'company-a',
      organizationIdColumn: 'company_id',
    })

    await expect(access.getContext()).resolves.toBeNull()
    expect(query.eq).toHaveBeenCalledWith('company_id', 'company-a')
  })

  it('retains actual organization IDs in multi mode, even with a default organization', async () => {
    const { client, query } = mockClient([member('company-b', 'admin')])
    const access = createSupabaseOrganizationAccess(client as never, {
      mode: 'multi',
      organizationId: 'company-a',
      organizationIdColumn: 'company_id',
    })

    await expect(access.getContext()).resolves.toBeNull()
    await expect(access.getContext('company-b')).resolves.toMatchObject({
      organizationId: 'company-b',
      role: 'admin',
    })
    expect(query.eq).toHaveBeenLastCalledWith('company_id', 'company-b')
    await expect(access.listMemberships()).resolves.toMatchObject([{ organizationId: 'company-b' }])
  })

  it('requires an organization column and an explicit selection in multi mode', async () => {
    const { client } = mockClient([member('company-a')])
    expect(() => createSupabaseOrganizationAccess(client as never, { mode: 'multi' })).toThrow(
      'organizationIdColumn',
    )
    const access = createSupabaseOrganizationAccess(client as never, {
      mode: 'multi',
      organizationIdColumn: 'company_id',
    })
    await expect(access.getMembership()).rejects.toThrow('organizationId')
  })

  it('rejects ambiguous single-mode memberships without a selected organization', async () => {
    const { client } = mockClient([member('company-a'), member('company-b')])
    const access = createSupabaseOrganizationAccess(client as never, {
      organizationIdColumn: 'company_id',
    })
    await expect(access.getMembership()).rejects.toThrow('varias membresías')
  })

  it('allows a synthetic identifier only when there is no organization column', async () => {
    const { client } = mockClient([member('unused')])
    const access = createSupabaseOrganizationAccess(client as never, {
      organizationId: 'single-company',
    })
    await expect(access.getMembership()).resolves.toMatchObject({
      organizationId: 'single-company',
    })
  })

  it('rejects memberships with a missing organization identifier', async () => {
    const { client } = mockClient([{ ...member('company-a'), company_id: null }])
    const access = createSupabaseOrganizationAccess(client as never, {
      mode: 'multi',
      organizationIdColumn: 'company_id',
    })
    await expect(access.listMemberships()).rejects.toThrow('identificador de empresa válido')
  })

  it('rejects ambiguous memberships for the same organization', async () => {
    const { client } = mockClient([member('company-a'), member('company-a', 'admin')])
    const access = createSupabaseOrganizationAccess(client as never, {
      mode: 'multi',
      organizationIdColumn: 'company_id',
    })
    await expect(access.getContext('company-a')).rejects.toThrow('varias membresías activas')
  })

  it('does not grant the member role when the stored role is missing', async () => {
    const { client } = mockClient([{ ...member('company-a'), role: null }])
    const access = createSupabaseOrganizationAccess(client as never, {
      mode: 'multi',
      organizationIdColumn: 'company_id',
    })
    await expect(access.listMemberships()).rejects.toThrow('rol válido')
  })

  it('only returns active memberships belonging to the current user', async () => {
    const { client } = mockClient([
      member('company-a'),
      { ...member('company-b'), status: 'suspended' },
      { ...member('company-c'), user_id: 'another-user' },
    ])
    const access = createSupabaseOrganizationAccess(client as never, {
      mode: 'multi',
      organizationIdColumn: 'company_id',
    })
    await expect(access.listMemberships()).resolves.toMatchObject([{ organizationId: 'company-a' }])
  })
})

/**
 * Mock that ignores the query's `status = 'active'` filter: it returns every row
 * for the current user, as a read that bypassed the filter would (custom status
 * column, RLS change). Normalization must still refuse non-active rows instead
 * of treating them as access.
 */
function mockClientWithoutStatusFilter(rows: Row[], userId = 'user-1') {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    then: (resolve: (value: { data: Row[]; error: null }) => unknown) =>
      Promise.resolve({
        data: rows.filter((row) => row['user_id'] === userId),
        error: null,
      }).then(resolve),
  }
  return {
    client: {
      auth: { getUser: vi.fn(async () => ({ data: { user: { id: userId } }, error: null })) },
      from: vi.fn(() => query),
    },
  }
}

describe('organization access without a status filter', () => {
  const accessFor = (client: unknown) =>
    createSupabaseOrganizationAccess(client as never, {
      mode: 'multi',
      organizationIdColumn: 'company_id',
    })

  it('rejects memberships with a missing status instead of assuming active', async () => {
    const { client } = mockClientWithoutStatusFilter([
      { ...member('company-a'), status: null },
    ])
    await expect(accessFor(client).listMemberships()).rejects.toThrow('estado válido')
  })

  it('rejects memberships with an unknown status', async () => {
    const { client } = mockClientWithoutStatusFilter([
      { ...member('company-a'), status: 'bogus' },
    ])
    await expect(accessFor(client).listMemberships()).rejects.toThrow('estado válido')
  })

  it('rejects suspended memberships that reach normalization', async () => {
    const { client } = mockClientWithoutStatusFilter([
      { ...member('company-a'), status: 'suspended' },
    ])
    await expect(accessFor(client).listMemberships()).rejects.toThrow('no está activa')
  })

  it('rejects invited memberships that reach normalization', async () => {
    const { client } = mockClientWithoutStatusFilter([
      { ...member('company-a'), status: 'invited' },
    ])
    await expect(accessFor(client).listMemberships()).rejects.toThrow('no está activa')
  })

  it('surfaces membership query errors as AuthError', async () => {
    const queryError = { message: 'boom' }
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      then: (resolve: (value: { data: null; error: unknown }) => unknown) =>
        Promise.resolve({ data: null, error: queryError }).then(resolve),
    }
    const client = {
      auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } }, error: null })) },
      from: vi.fn(() => query),
    }
    await expect(accessFor(client).listMemberships()).rejects.toMatchObject({
      name: 'AuthError',
      code: 'provider_error',
      operation: 'read_memberships',
      cause: queryError,
    })
  })
})
