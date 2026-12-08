import {
  AuthorizationError,
  defineAccessControl,
  hasExplicitPermission,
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

  it('distinguishes explicit permissions from role permissions', () => {
    expect(access.can(context, 'members.read')).toBe(true)
    expect(hasExplicitPermission(context, 'members.read')).toBe(false)
    expect(() => access.require(context, 'members.read')).not.toThrow()
    expect(
      hasExplicitPermission({ ...context, permissions: ['clients.read'] }, 'clients.read'),
    ).toBe(true)
  })
})
