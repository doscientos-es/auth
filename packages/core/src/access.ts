import type {
  AccessContext,
  AccessDefinition,
  PermissionMap,
  PermissionOf,
  RoleOf,
} from './types.js'

export class AuthorizationError<TPermission extends string = string> extends Error {
  readonly code = 'FORBIDDEN'
  constructor(
    readonly permission: TPermission,
    message = 'No tienes permisos para realizar esta acción.',
  ) {
    super(message)
    this.name = 'AuthorizationError'
  }
}

export function defineAccessControl<const T extends AccessDefinition>(roles: T) {
  type TRole = RoleOf<T>
  type TPermission = PermissionOf<T>

  const permissionsByRole = roles as PermissionMap<TRole, TPermission>
  const permissionsFor = (role: TRole): readonly TPermission[] => permissionsByRole[role] ?? []
  const can = (context: AccessContext<TRole, TPermission>, permission: TPermission): boolean =>
    context.permissions.includes(permission) || permissionsFor(context.role).includes(permission)
  const hasRole = (context: AccessContext<TRole, TPermission>, role: TRole): boolean =>
    context.role === role

  return {
    roles,
    permissionsFor,
    can,
    hasRole,
    require: (context: AccessContext<TRole, TPermission>, permission: TPermission) => {
      if (!can(context, permission)) throw new AuthorizationError(permission)
    },
  }
}

export type AccessControl<T extends AccessDefinition> = ReturnType<typeof defineAccessControl<T>>

/** Checks explicit permissions only; it does not apply permissions granted by a role. */
export function hasExplicitPermission<TRole extends string, TPermission extends string>(
  context: AccessContext<TRole, TPermission> | null | undefined,
  permission: TPermission,
): boolean {
  return Boolean(context?.permissions.includes(permission))
}

/** @deprecated Use hasExplicitPermission, or defineAccessControl(...).can to include role permissions. */
export const can = hasExplicitPermission

/** Requires an explicit permission; it does not apply permissions granted by a role. */
export function requirePermission<TRole extends string, TPermission extends string>(
  context: AccessContext<TRole, TPermission> | null | undefined,
  permission: TPermission,
): void {
  if (!hasExplicitPermission(context, permission)) throw new AuthorizationError(permission)
}
