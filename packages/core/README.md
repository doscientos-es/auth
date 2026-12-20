# @doscientos/auth-core

Provider-neutral contracts for authentication and authorization. It has no Supabase, React, Next or router dependency.

## Typed roles and permissions

```ts
import { defineAccessControl } from '@doscientos/auth-core'

const access = defineAccessControl({
  owner: ['members.read', 'members.invite', 'billing.manage'],
  admin: ['members.read', 'members.invite'],
  member: ['clients.read'],
} as const)

type Role = keyof typeof access.roles
type Permission = (typeof access.roles)[Role][number]

const context = { role: 'admin' as Role, permissions: [] as Permission[] }
access.can(context, 'members.invite')
access.require(context, 'billing.manage')
```

TypeScript autocomplete and invalid role/permission errors come from the literal definition.

## Authentication capabilities

`AuthProvider` describes the common session and password-auth flows. Passwordless OTP (`signInWithOtp` and `verifyOtp`) and MFA (`mfa`) are optional capabilities so providers that do not support them remain compatible. Implementations can expose a stable `AuthError` with an operation and provider-neutral code; provider-specific details belong in `cause`.

## License

[Proprietary software](./LICENSE). To use the package, request prior written permission at [dev@doscientos.es](mailto:dev@doscientos.es).
