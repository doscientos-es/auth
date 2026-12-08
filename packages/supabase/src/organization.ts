import type {
  AccessContext,
  OrganizationAccessProvider,
  OrganizationMembership,
  OrganizationMode,
} from '@doscientos/auth-core'
import type { SupabaseClient } from '@supabase/supabase-js'

import { getCurrentUser } from './auth.js'
import { asAuthError } from './errors.js'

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

const MEMBERSHIP_STATUSES = ['active', 'invited', 'suspended', 'removed'] as const
type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number]

/**
 * Access decisions only ever see active memberships. `listMemberships()` and
 * `getMembership()` filter `status = 'active'` in the query, and a row that
 * reaches normalization with any other status is rejected instead of being
 * treated as access: an invited, suspended or removed member must never
 * receive an access context. Listing pending invites is an admin operation
 * (service-role client), not a job for this provider.
 */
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

  async function readMemberships(organizationId?: string) {
    const user = await getCurrentUser(client)
    if (!user) return []
    const select = config.organizationSelect ? `*, ${config.organizationSelect}` : '*'
    let query = client
      .from(config.table)
      .select(select)
      .eq(config.userIdColumn, user.id)
      .eq(config.statusColumn, 'active')
    if (organizationId && config.organizationIdColumn) {
      query = query.eq(config.organizationIdColumn, organizationId)
    }
    const { data, error } = await query
    if (error) throw asAuthError(error, 'read_memberships')
    return (data ?? []).map((row) =>
      normalizeMembership(
        row as unknown as Record<string, unknown>,
        config,
        mapRole,
        mapPermission,
      ),
    )
  }

  const singleOrganizationId = config.mode === 'single' ? config.organizationId : undefined
  const listMemberships = () => readMemberships(singleOrganizationId)

  const getMembership = async (organizationId = config.organizationId) => {
    if (!organizationId && config.mode === 'multi') {
      throw new Error(
        'organizationId es obligatorio al consultar una membresía en modo multiempresa.',
      )
    }
    if (singleOrganizationId && organizationId !== singleOrganizationId) return null
    const memberships = await readMemberships(organizationId)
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

function parseMembershipStatus(value: unknown): MembershipStatus {
  if (
    typeof value === 'string' &&
    (MEMBERSHIP_STATUSES as readonly string[]).includes(value)
  ) {
    return value as MembershipStatus
  }
  throw new Error('La membresía no contiene un estado válido.')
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
  // A missing or unknown status is never treated as active: the membership
  // table must carry a valid status, and only active memberships grant access.
  // The query already filters `status = 'active'`; this is defence in depth
  // for rows that reach here through another path (custom column, RLS change).
  const status = parseMembershipStatus(row[config.statusColumn])
  if (status !== 'active') {
    throw new Error('La membresía no está activa.')
  }
  return {
    id: String(row.id),
    organizationId: String(organizationId),
    userId: String(row[config.userIdColumn]),
    role: mapRole(row[config.roleColumn]),
    permissions,
    status,
    organization:
      organization?.id && organization.name
        ? { id: organization.id, name: organization.name, slug: organization.slug }
        : null,
  }
}
