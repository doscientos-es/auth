import { createSupabaseOrganizationAccess } from '@doscientos/auth-supabase'
import {
  createSupabaseAdminAuth,
  createSupabaseServerAuth,
  requireContext,
} from '@doscientos/auth-supabase/server'
import { describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>

const verifiedUser = {
  id: 'user-1',
  email: 'user@example.test',
  user_metadata: { full_name: 'User' },
}

function mockServerClient(options: {
  user?: typeof verifiedUser | null
  assurance?: 'aal1' | 'aal2' | null
  membershipRows?: Row[]
  applyStatusFilter?: boolean
  applyUserFilter?: boolean
} = {}) {
  const user = options.user === undefined ? verifiedUser : options.user
  const rows = options.membershipRows ?? []
  const applyStatusFilter = options.applyStatusFilter ?? true
  const applyUserFilter = options.applyUserFilter ?? true
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn((column: string, value: unknown) => {
      if (column === 'status' && applyStatusFilter) {
        // eslint-disable-next-line no-param-reassign
        rows.splice(0, rows.length, ...rows.filter((row) => row['status'] === value))
      }
      return query
    }),
    then: (resolve: (value: { data: Row[]; error: null }) => unknown) =>
      Promise.resolve({
        data: rows.filter((row) => !applyUserFilter || row['user_id'] === (user?.id ?? '')),
        error: null,
      }).then(resolve),
  }
  const client = {
    auth: {
      getUser: vi.fn(async () => ({ data: { user }, error: null })),
      getSession: vi.fn(async () => {
        throw new Error('getSession must not be used for server authorization')
      }),
      mfa: {
        getAuthenticatorAssuranceLevel: vi.fn(async () => ({
          data: { currentLevel: options.assurance ?? 'aal1', nextLevel: 'aal2' },
          error: null,
        })),
      },
    },
    from: vi.fn(() => query),
  }
  return { client, query }
}

const member = (organizationId: string, overrides: Row = {}): Row => ({
  id: `membership-${organizationId}`,
  user_id: 'user-1',
  company_id: organizationId,
  role: 'admin',
  permissions: ['members.read'],
  status: 'active',
  ...overrides,
})

describe('server requireUser', () => {
  it('returns the verified user without reading the stored session', async () => {
    const { client } = mockServerClient()
    const auth = createSupabaseServerAuth(client as never)
    await expect(auth.requireUser()).resolves.toMatchObject({ id: 'user-1', name: 'User' })
    expect(client.auth.getSession).not.toHaveBeenCalled()
    expect(client.auth.getUser).toHaveBeenCalledWith()
  })

  it('verifies an explicit access token instead of the session', async () => {
    const { client } = mockServerClient()
    const auth = createSupabaseServerAuth(client as never)
    await expect(auth.requireUser('token-123')).resolves.toMatchObject({ id: 'user-1' })
    expect(client.auth.getUser).toHaveBeenCalledWith('token-123')
  })

  it('throws unauthenticated when there is no verified user', async () => {
    const { client } = mockServerClient({ user: null })
    const auth = createSupabaseServerAuth(client as never)
    await expect(auth.requireUser()).rejects.toMatchObject({
      name: 'AuthError',
      code: 'unauthenticated',
      operation: 'require_user',
    })
  })
})

describe('server requireAal2', () => {
  it('returns the user at AAL2', async () => {
    const { client } = mockServerClient({ assurance: 'aal2' })
    const auth = createSupabaseServerAuth(client as never)
    await expect(auth.requireAal2()).resolves.toMatchObject({ id: 'user-1' })
  })

  it('throws forbidden at AAL1', async () => {
    const { client } = mockServerClient({ assurance: 'aal1' })
    const auth = createSupabaseServerAuth(client as never)
    await expect(auth.requireAal2()).rejects.toMatchObject({
      name: 'AuthError',
      code: 'forbidden',
      operation: 'require_aal2',
    })
  })

  it('throws forbidden when there is no assurance level', async () => {
    const { client } = mockServerClient({ assurance: null })
    const auth = createSupabaseServerAuth(client as never)
    await expect(auth.requireAal2()).rejects.toMatchObject({
      name: 'AuthError',
      code: 'forbidden',
      operation: 'require_aal2',
    })
  })
})

describe('server requireContext', () => {
  const orgAccessFor = (client: unknown) =>
    createSupabaseOrganizationAccess(client as never, {
      mode: 'multi',
      organizationIdColumn: 'company_id',
    })

  it('returns the verified user and their access context', async () => {
    const { client } = mockServerClient({ membershipRows: [member('company-a')] })
    const auth = createSupabaseServerAuth(client as never)
    await expect(requireContext(auth, orgAccessFor(client), 'company-a')).resolves.toEqual({
      user: expect.objectContaining({ id: 'user-1' }),
      context: { role: 'admin', permissions: ['members.read'], organizationId: 'company-a' },
    })
  })

  it('throws forbidden when the user has no membership in the organization', async () => {
    const { client } = mockServerClient({ membershipRows: [] })
    const auth = createSupabaseServerAuth(client as never)
    await expect(requireContext(auth, orgAccessFor(client), 'company-a')).rejects.toMatchObject({
      name: 'AuthError',
      code: 'forbidden',
      operation: 'require_context',
    })
  })

  it('throws unauthenticated when there is no verified user', async () => {
    const { client } = mockServerClient({ user: null, membershipRows: [member('company-a')] })
    const auth = createSupabaseServerAuth(client as never)
    await expect(requireContext(auth, orgAccessFor(client), 'company-a')).rejects.toMatchObject({
      name: 'AuthError',
      code: 'unauthenticated',
      operation: 'require_user',
    })
  })

  it('throws forbidden when the membership belongs to someone else', async () => {
    const { client } = mockServerClient({
      membershipRows: [member('company-a', { user_id: 'user-2' })],
      applyStatusFilter: false,
      applyUserFilter: false,
    })
    const auth = createSupabaseServerAuth(client as never)
    await expect(requireContext(auth, orgAccessFor(client), 'company-a')).rejects.toMatchObject({
      name: 'AuthError',
      code: 'forbidden',
      operation: 'require_context',
    })
  })

  it('refuses a suspended membership that reaches normalization', async () => {
    const { client } = mockServerClient({
      membershipRows: [member('company-a', { status: 'suspended' })],
      applyStatusFilter: false,
    })
    const auth = createSupabaseServerAuth(client as never)
    await expect(requireContext(auth, orgAccessFor(client), 'company-a')).rejects.toThrow(
      'no está activa',
    )
  })
})

describe('server admin auth', () => {
  const mockAdminClient = (overrides: {
    invite?: unknown
    getById?: unknown
    deleteUser?: unknown
  } = {}) => ({
    auth: {
      admin: {
        inviteUserByEmail: vi.fn(
          async () =>
            (overrides.invite as { data: unknown; error: unknown } | undefined) ?? {
              data: { user: { id: 'invited-1' } },
              error: null,
            },
        ),
        getUserById: vi.fn(
          async () =>
            (overrides.getById as { data: unknown; error: unknown } | undefined) ?? {
              data: { user: { id: 'user-1' } },
              error: null,
            },
        ),
        deleteUser: vi.fn(
          async () =>
            (overrides.deleteUser as { error: unknown } | undefined) ?? { error: null },
        ),
      },
    },
  })

  it('invites a user and wraps provider errors as AuthError', async () => {
    const client = mockAdminClient()
    const admin = createSupabaseAdminAuth(client as never)
    await expect(
      admin.inviteUser('new@example.test', { redirectTo: 'https://example.test/callback' }),
    ).resolves.toMatchObject({ id: 'invited-1' })

    const failing = mockAdminClient({
      invite: { data: { user: null }, error: { code: 'user_already_exists' } },
    })
    await expect(
      createSupabaseAdminAuth(failing as never).inviteUser('new@example.test', {
        redirectTo: 'https://example.test/callback',
      }),
    ).rejects.toMatchObject({
      name: 'AuthError',
      code: 'user_already_exists',
      operation: 'admin_invite_user',
    })
  })

  it('refuses to delete a user without explicit confirmation', async () => {
    const client = mockAdminClient()
    const admin = createSupabaseAdminAuth(client as never)
    await expect(
      admin.deleteUser('user-1', undefined as never),
    ).rejects.toMatchObject({
      name: 'AuthError',
      code: 'invalid_input',
      operation: 'admin_delete_user',
    })
    await expect(
      admin.deleteUser('user-1', { confirm: false } as never),
    ).rejects.toMatchObject({
      name: 'AuthError',
      code: 'invalid_input',
      operation: 'admin_delete_user',
    })
    expect(client.auth.admin.deleteUser).not.toHaveBeenCalled()
  })

  it('deletes a user only with explicit confirmation', async () => {
    const client = mockAdminClient()
    const admin = createSupabaseAdminAuth(client as never)
    await expect(admin.deleteUser('user-1', { confirm: true })).resolves.toBeUndefined()
    expect(client.auth.admin.deleteUser).toHaveBeenCalledWith('user-1')
  })

  it('wraps getUserById errors as AuthError', async () => {
    const client = mockAdminClient({ getById: { data: { user: null }, error: { status: 404 } } })
    await expect(
      createSupabaseAdminAuth(client as never).getUserById('missing'),
    ).rejects.toMatchObject({
      name: 'AuthError',
      code: 'provider_error',
      operation: 'admin_get_user',
    })
  })
})
