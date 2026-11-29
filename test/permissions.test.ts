import {
  AuthorizationError,
  can,
  defineAccessControl,
  hasExplicitPermission,
  requirePermission,
} from '@doscientos/auth-core'
import { describe, expect, it } from 'vitest'

const access = defineAccessControl({
  admin: ['members.read', 'members.invite'],
  member: ['clients.read'],
} as const)
type Role = keyof typeof access.roles
type Permission = (typeof access.roles)[Role][number]
const context = { role: 'admin' as Role, permissions: [] as Permission[] }

describe('permissions', () => {
  it('checks any and all permissions', () => {
    expect(access.can(context, 'members.read')).toBe(true)
    expect(access.can(context, 'members.invite')).toBe(true)
    expect(access.can(context, 'clients.read')).toBe(false)
  })

  it('throws a typed error for protected operations', () => {
    expect(() => access.require(context, 'clients.read')).toThrow(AuthorizationError)
  })

  it('distinguishes explicit permissions from role permissions without breaking the old helper', () => {
    expect(access.can(context, 'members.read')).toBe(true)
    expect(hasExplicitPermission(context, 'members.read')).toBe(false)
    expect(can(context, 'members.read')).toBe(false)
    expect(() => requirePermission(context, 'members.read')).toThrow(AuthorizationError)
    expect(
      hasExplicitPermission({ ...context, permissions: ['clients.read'] }, 'clients.read'),
    ).toBe(true)
  })
})
