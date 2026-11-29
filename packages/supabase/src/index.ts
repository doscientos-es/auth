import type {
  AuthProvider,
  AuthSession,
  AuthUser,
  Credentials,
  OAuthOptions,
  Unsubscribe,
  OrganizationAccessProvider,
  OrganizationMembership,
  OrganizationMode,
  AccessContext,
} from '@doscientos/auth-core'
import {
  isAuthError,
  type AuthChangeEvent,
  type Provider,
  type Session,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js'

export type SupabaseAuthOptions = {
  displayNameMetadataKeys?: string[]
  avatarMetadataKeys?: string[]
}

export type SupabaseMembershipOptions<
  TRole extends string = string,
  TPermission extends string = string,
> = {
  mode?: OrganizationMode
  organizationId?: string
  table?: string
  userIdColumn?: string
  organizationIdColumn?: string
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
  const mapUser = (user: User): AuthUser => ({
    id: user.id,
    email: user.email ?? null,
    name: firstMetadataString(
      user.user_metadata,
      options.displayNameMetadataKeys ?? ['full_name', 'name', 'display_name'],
    ),
    avatarUrl: firstMetadataString(
      user.user_metadata,
      options.avatarMetadataKeys ?? ['avatar_url', 'picture'],
    ),
    metadata: user.user_metadata ?? {},
  })
  const mapSession = (session: Session): AuthSession => ({
    user: mapUser(session.user),
    accessToken: session.access_token ?? null,
    expiresAt: session.expires_at ? new Date(session.expires_at * 1000) : null,
  })

  const getSession = async () => {
    const { data, error } = await client.auth.getSession()
    if (error) throw error
    return data.session ? mapSession(data.session) : null
  }

  return {
    async getSession() {
      return getSession()
    },
    async getUser() {
      const user = await getCurrentUser(client)
      return user ? mapUser(user) : null
    },
    async getAccessToken() {
      return (await getSession())?.accessToken ?? null
    },
    async refreshSession() {
      const { data, error } = await client.auth.refreshSession()
      if (error) throw error
      return data.session ? mapSession(data.session) : null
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

export function createSupabaseOrganizationAccess<
  TRole extends string = string,
  TPermission extends string = string,
>(
  client: SupabaseClient,
  options: SupabaseMembershipOptions<TRole, TPermission> = {},
): OrganizationAccessProvider<TRole, TPermission> {
  const config = {
    mode: 'single' as OrganizationMode,
    table: 'organization_memberships',
    userIdColumn: 'user_id',
    roleColumn: 'role',
    permissionsColumn: 'permissions',
    statusColumn: 'status',
    ...options,
  }
  const mapRole =
    options.mapRole ??
    ((value: unknown) => {
      if (value == null || String(value).trim() === '') {
        throw new Error('La membresía no contiene un rol válido.')
      }
      return String(value) as TRole
    })
  const mapPermission = options.mapPermission ?? ((value: unknown) => String(value) as TPermission)

  if (config.mode === 'multi' && !config.organizationIdColumn) {
    throw new Error('organizationIdColumn es obligatorio en modo multiempresa.')
  }

  async function listMemberships() {
    const user = await getCurrentUser(client)
    if (!user) return []
    const select = config.organizationSelect ? `*, ${config.organizationSelect}` : '*'
    let query = client
      .from(config.table)
      .select(select)
      .eq(config.userIdColumn, user.id)
      .eq(config.statusColumn, 'active')
    if (config.mode === 'single' && config.organizationId && config.organizationIdColumn) {
      query = query.eq(config.organizationIdColumn, config.organizationId)
    }
    const { data, error } = await query
    if (error) throw error
    return (data ?? []).map((row) =>
      normalizeMembership(
        row as unknown as Record<string, unknown>,
        config,
        mapRole,
        mapPermission,
      ),
    )
  }

  const getMembership = async (organizationId = config.organizationId) => {
    if (!organizationId && config.mode === 'multi') {
      throw new Error(
        'organizationId es obligatorio al consultar una membresía en modo multiempresa.',
      )
    }
    const memberships = await listMemberships()
    if (!organizationId) {
      if (memberships.length > 1)
        throw new Error(
          'Hay varias membresías; configura organizationId para seleccionar una empresa.',
        )
      return memberships[0] ?? null
    }
    const matching = memberships.filter(
      (membership) => membership.organizationId === organizationId,
    )
    if (matching.length > 1) throw new Error('Hay varias membresías activas para la misma empresa.')
    return matching[0] ?? null
  }

  return {
    mode: config.mode,
    listMemberships,
    getMembership,
    async getContext(
      organizationId = config.organizationId,
    ): Promise<AccessContext<TRole, TPermission> | null> {
      const membership = await getMembership(organizationId)
      return membership
        ? {
            role: membership.role,
            permissions: membership.permissions,
            organizationId: membership.organizationId,
          }
        : null
    },
  }
}

function normalizeMembership<TRole extends string, TPermission extends string>(
  row: Record<string, unknown>,
  config: {
    userIdColumn: string
    organizationIdColumn?: string
    organizationId?: string
    roleColumn: string
    permissionsColumn: string
    statusColumn: string
  },
  mapRole: (value: unknown) => TRole,
  mapPermission: (value: unknown) => TPermission,
): OrganizationMembership<TRole, TPermission> {
  const organization = row.organization as
    | { id?: string; name?: string; slug?: string | null }
    | null
    | undefined
  const rawPermissions = row[config.permissionsColumn]
  const permissions = Array.isArray(rawPermissions)
    ? rawPermissions.map((permission) => mapPermission(permission))
    : []
  const organizationId = config.organizationIdColumn
    ? row[config.organizationIdColumn]
    : (config.organizationId ?? 'default')
  if (
    (typeof organizationId !== 'string' && typeof organizationId !== 'number') ||
    String(organizationId).trim() === ''
  ) {
    throw new Error('La membresía no contiene un identificador de empresa válido.')
  }
  return {
    id: String(row.id),
    organizationId: String(organizationId),
    userId: String(row[config.userIdColumn]),
    role: mapRole(row[config.roleColumn]),
    permissions,
    status:
      (row[config.statusColumn] as OrganizationMembership<TRole, TPermission>['status']) ??
      'active',
    organization:
      organization?.id && organization.name
        ? { id: organization.id, name: organization.name, slug: organization.slug }
        : null,
  }
}

async function getCurrentUser(client: SupabaseClient): Promise<User | null> {
  try {
    const { data, error } = await client.auth.getUser()
    if (error) throw error
    return data.user ?? null
  } catch (error) {
    if (isAuthError(error) && error.name === 'AuthSessionMissingError') return null
    throw error
  }
}

function firstMetadataString(metadata: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys)
    if (typeof metadata[key] === 'string' && metadata[key]) return metadata[key]
  return null
}

export type {
  AuthProvider,
  AuthSession,
  AuthUser,
  Credentials,
  OAuthOptions,
} from '@doscientos/auth-core'
