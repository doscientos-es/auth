import { isAuthError, type AuthChangeEvent, type Provider, type Session, type SupabaseClient, type User } from '@supabase/supabase-js'
import type { AuthProvider, AuthSession, AuthUser, Credentials, OAuthOptions, Unsubscribe, OrganizationAccessProvider, OrganizationMembership, AccessContext } from '@doscientos/auth-core'

export type SupabaseAuthOptions = {
  displayNameMetadataKeys?: string[]
  avatarMetadataKeys?: string[]
}

type OrganizationScope =
  | { mode: 'multi'; organizationIdColumn: string; organizationId?: never }
  | { mode?: 'single'; organizationId?: never; organizationIdColumn?: string }
  | { mode?: 'single'; organizationId: string; organizationIdColumn: string }

export type SupabaseMembershipOptions<TRole extends string = string, TPermission extends string = string> = OrganizationScope & {
  table?: string
  userIdColumn?: string
  roleColumn?: string
  permissionsColumn?: string
  statusColumn?: string
  organizationSelect?: string
  mapRole?: (value: unknown) => TRole
  mapPermission?: (value: unknown) => TPermission
}

export function createSupabaseAuth(
  client: SupabaseClient,
  options: SupabaseAuthOptions = {},
): AuthProvider {
  const mapUser = (user: User): AuthUser => {
    const metadata = user.user_metadata ?? {}
    return {
      id: user.id,
      email: user.email ?? null,
      name: firstMetadataString(metadata, options.displayNameMetadataKeys ?? ['full_name', 'name', 'display_name']),
      avatarUrl: firstMetadataString(metadata, options.avatarMetadataKeys ?? ['avatar_url', 'picture']),
      metadata,
    }
  }
  const mapSession = (session: Session): AuthSession => ({
    user: mapUser(session.user),
    accessToken: session.access_token ?? null,
    expiresAt: session.expires_at ? new Date(session.expires_at * 1000) : null,
  })

  const getSession = async () => mapOptionalSession(await client.auth.getSession())

  function mapOptionalSession(result: { data: { session: Session | null }; error: unknown }) {
    if (isAuthSessionMissingError(result.error)) return null
    if (result.error) throw result.error
    return result.data.session ? mapSession(result.data.session) : null
  }

  return {
    async getSession() {
      return getSession()
    },
    async getUser() {
      const user = await readSupabaseUser(client)
      return user ? mapUser(user) : null
    },
    async getAccessToken() { return (await getSession())?.accessToken ?? null },
    async refreshSession() {
      return mapOptionalSession(await client.auth.refreshSession())
    },
    async signIn(credentials: Credentials) {
      const { data, error } = await client.auth.signInWithPassword(credentials)
      if (error) throw error
      if (!data.session) throw new Error('Supabase no devolvió una sesión después del login.')
      return mapSession(data.session)
    },
    async signInWithOAuth(options: OAuthOptions) {
      const { error } = await client.auth.signInWithOAuth({
        provider: (options.provider ?? 'google') as Provider,
        options: { redirectTo: options.redirectTo, queryParams: options.queryParams },
      })
      if (error) throw error
    },
    async signOut() {
      const { error } = await client.auth.signOut()
      if (error) throw error
    },
    async requestPasswordReset(email: string, redirectTo: string) {
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo })
      if (error) throw error
    },
    async updatePassword(password: string) {
      const { error } = await client.auth.updateUser({ password })
      if (error) throw error
    },
    onAuthStateChange(callback) {
      let active = true
      const { data } = client.auth.onAuthStateChange((_event: AuthChangeEvent, session) => {
        if (active) callback(session ? mapSession(session) : null)
      })
      const unsubscribe: Unsubscribe = () => {
        active = false
        data.subscription.unsubscribe()
      }
      return unsubscribe
    },
  }
}

export function createSupabaseOrganizationAccess<TRole extends string = string, TPermission extends string = string>(
  client: SupabaseClient,
  options: SupabaseMembershipOptions<TRole, TPermission> = {},
): OrganizationAccessProvider<TRole, TPermission> {
  const {
    mode = 'single',
    table = 'organization_memberships',
    userIdColumn = 'user_id',
    organizationId,
    organizationIdColumn,
    roleColumn = 'role',
    permissionsColumn = 'permissions',
    statusColumn = 'status',
    organizationSelect,
    mapRole,
    mapPermission,
  } = options
  if (mode !== 'single' && mode !== 'multi') throw new Error('Modo de organizaciones de Supabase no válido.')
  if ((mode === 'multi' || organizationId !== undefined || organizationIdColumn !== undefined)
    && (typeof organizationIdColumn !== 'string' || !organizationIdColumn.trim())) {
    throw new Error('Configura organizationIdColumn para identificar la empresa real de cada membresía.')
  }
  if (mode === 'multi' && organizationId !== undefined) {
    throw new Error('En modo multi selecciona una empresa al consultar el acceso, no al crear el adaptador.')
  }
  if (organizationId !== undefined && (typeof organizationId !== 'string' || !organizationId.trim())) {
    throw new Error('organizationId no puede estar vacío.')
  }

  async function readMemberships(targetId?: string): Promise<OrganizationMembership<TRole, TPermission>[]> {
    const user = await readSupabaseUser(client)
    if (!user) return []

    const select = organizationSelect ? `*, ${organizationSelect}` : '*'
    let query = client.from(table).select(select).eq(userIdColumn, user.id).eq(statusColumn, 'active')
    if (organizationIdColumn && targetId !== undefined) query = query.eq(organizationIdColumn, targetId)
    const { data, error } = await query
    if (error) throw error

    const memberships: OrganizationMembership<TRole, TPermission>[] = []
    for (const value of data ?? []) {
      const row = value as unknown as Record<string, unknown>
      const rowOrganizationId = organizationIdColumn ? identifier(row[organizationIdColumn]) : 'default'
      const id = identifier(row.id)
      if (!id || !rowOrganizationId || row[userIdColumn] !== user.id || row[statusColumn] !== 'active') continue
      if (targetId !== undefined && rowOrganizationId !== targetId) continue

      const role = mapRole ? mapRole(row[roleColumn]) : (row[roleColumn] as TRole)
      if (typeof role !== 'string' || !role.trim()) continue

      const rawPermissions = row[permissionsColumn]
      const permissions: TPermission[] = []
      if (Array.isArray(rawPermissions)) {
        for (const value of rawPermissions) {
          const permission = mapPermission ? mapPermission(value) : (value as TPermission)
          if (typeof permission === 'string' && permission.trim()) permissions.push(permission)
        }
      }

      const organization = row.organization as Record<string, unknown> | null | undefined
      memberships.push({
        id,
        organizationId: rowOrganizationId,
        userId: user.id,
        role,
        permissions,
        status: 'active',
        organization: organization && identifier(organization.id) === rowOrganizationId && typeof organization.name === 'string' && organization.name.trim()
          ? { id: rowOrganizationId, name: organization.name, slug: typeof organization.slug === 'string' ? organization.slug : null }
          : null,
      })
    }
    return memberships
  }

  const getMembership = async (targetId?: string) => {
    if (targetId !== undefined && (typeof targetId !== 'string' || !targetId.trim())) return null
    if (mode === 'multi' && targetId === undefined) return null
    if (organizationId !== undefined && targetId !== undefined && targetId !== organizationId) return null
    const memberships = await readMemberships(targetId ?? organizationId)
    // Do not resolve ambiguous data by choosing the first row.
    return memberships.length === 1 ? memberships[0] ?? null : null
  }

  return {
    mode,
    listMemberships: () => readMemberships(organizationId),
    getMembership,
    async getContext(targetId?: string): Promise<AccessContext<TRole, TPermission> | null> {
      const membership = await getMembership(targetId)
      return membership ? { role: membership.role, permissions: membership.permissions, organizationId: membership.organizationId } : null
    },
  }
}

function isAuthSessionMissingError(error: unknown): boolean {
  // The dedicated SDK predicate was introduced after our minimum supported peer.
  return isAuthError(error) && error.name === 'AuthSessionMissingError'
}

async function readSupabaseUser(client: SupabaseClient): Promise<User | null> {
  const { data, error } = await client.auth.getUser()
  if (isAuthSessionMissingError(error)) return null
  if (error) throw error
  return data.user ?? null
}

function identifier(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

function firstMetadataString(metadata: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) if (typeof metadata[key] === 'string' && metadata[key]) return metadata[key]
  return null
}

export type { AuthProvider, AuthSession, AuthUser, Credentials, OAuthOptions } from '@doscientos/auth-core'
