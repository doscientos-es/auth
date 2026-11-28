# Doscientos Auth

Provider-neutral authentication contracts with a Supabase adapter.

```text
@doscientos/auth-core       contracts, typed roles and permissions
@doscientos/auth-supabase   browser, server and Edge Supabase adapter
@doscientos/ui              login and password UI (separate repository)
```

The application depends on the core contract, not directly on Supabase. Replacing Supabase with Clerk or a future Doscientos OAuth server means replacing the adapter, not the app's auth calls.

## Browser: Vite, TanStack or a client component

```ts
import { createSupabaseBrowserAuth } from '@doscientos/auth-supabase/browser'

export const { client: supabase, auth } = createSupabaseBrowserAuth({
  url: import.meta.env.VITE_SUPABASE_URL,
  publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
})
```

Defaults enable persistent sessions, automatic refresh, PKCE and Supabase's cross-tab session synchronisation. Keep this client as a singleton per browser app. A login, logout or refresh in one tab is observed by the other tabs using the same origin and storage key.

For Next, replace the `import.meta.env` names with `process.env.NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.

## Server: Next, TanStack server functions or Edge Functions

The application creates its framework-specific SSR client (usually with `@supabase/ssr`) and passes it to the adapter:

```ts
import { createSupabaseServerAuth } from '@doscientos/auth-supabase/server'

const auth = createSupabaseServerAuth(serverSupabaseClient)
const user = await auth.getUser()
const token = await auth.getAccessToken()
```

The package does not create cookies because cookie handling belongs to the framework adapter. The public API remains the same.

## Common auth API

```ts
await auth.signIn({ email, password })
await auth.signInWithOAuth({
  provider: 'google',
  redirectTo: `${origin}/auth/callback?next=/inicio`,
})
const session = await auth.getSession()
const user = await auth.getUser()
const accessToken = await auth.getAccessToken()
await auth.refreshSession()
await auth.requestPasswordReset(email, resetUrl)
await auth.updatePassword(password)
await auth.signOut()
```

### Google OAuth

There is no Google client secret in the frontend. Configure Google in the Supabase dashboard and add the callback URL there. The application only passes the provider and redirect URL. Secrets stay in Supabase/server configuration.

### Environment variables

Browser/public:

```env
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
```

Next:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
```

Server-only admin operations additionally require `SUPABASE_SERVICE_ROLE_KEY`; never prefix it with `VITE_` or `NEXT_PUBLIC_`.

## Typed roles and permissions

```ts
import { defineAccessControl } from '@doscientos/auth-core'

export const access = defineAccessControl({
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

Invalid roles and permissions fail at compile time and autocomplete works throughout the application.

## Single company and Menoslios multi-company

The same membership contract supports both:

```ts
const access = createSupabaseOrganizationAccess< Role, Permission >(supabase, {
  mode: 'single',
  organizationId: 'doscientos',
  table: 'team_members',
  organizationIdColumn: 'company_id',
})
```

Menoslios uses `mode: 'multi'` and calls `listMemberships()` / `getMembership(companyId)`. Normal applications use one organization and never need an organization switcher.

## Server-only invitations

```ts
import { createSupabaseAdminAuth } from '@doscientos/auth-supabase/server'

const admin = createSupabaseAdminAuth(serviceRoleClient)
await admin.inviteUser(email, { redirectTo: `${appUrl}/auth/callback?next=/accept-invite` })
```

## Development

```sh
pnpm install
pnpm quality
```

## Release

Create a tag such as `v0.1.0` after updating both package versions. GitHub Actions runs the quality checks, packs both workspaces, and publishes them to npm with OIDC Trusted Publishing. No npm token is stored in GitHub.
