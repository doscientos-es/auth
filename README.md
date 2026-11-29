# Doscientos Auth

Provider-neutral authentication contracts with a Supabase adapter.

```text
@doscientos/auth-core       contracts, typed roles and permissions
@doscientos/auth-supabase   browser, server and Edge Supabase adapter
@doscientos/ui              login and password UI (separate repository)
```

The application depends on the core contract, not directly on Supabase. Replacing Supabase with Clerk or a future Doscientos OAuth server means replacing the adapter, not the app's auth calls.

## Browser-only apps: Vite or TanStack Router without SSR

```ts
import { createSupabaseBrowserAuth } from '@doscientos/auth-supabase/browser'

export const { client: supabase, auth } = createSupabaseBrowserAuth({
  url: import.meta.env.VITE_SUPABASE_URL,
  publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
})
```

Defaults enable persistent sessions, automatic refresh, PKCE and Supabase's cross-tab session synchronisation. Keep this client as a singleton per browser app. A login, logout or refresh in one tab is observed by the other tabs using the same origin and storage key.

This convenience factory stores the session in the browser. Do not pair it with a cookie-based SSR server client.

## SSR: Next.js, TanStack Start or another framework

Use `createBrowserClient` and `createServerClient` from `@supabase/ssr` with the same Supabase project and cookie settings. Pass the browser client to `createSupabaseAuth(client)` and the request-scoped server client to `createSupabaseServerAuth(client)`. The app owns cookie reads, cookie writes and cache headers. See the [Next.js App Router example](./examples/next-app-router.md) for OAuth/PKCE, recovery, renewal and authenticated server routes.

Use `auth.getUser()` to verify identity on the server, not the session or access token returned by local storage/cookies. A known missing-session state returns `null` for identity, session or refresh and an empty membership list; other provider and database errors still propagate. RLS and server-side authorization remain required.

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

Server-only admin operations need a Supabase secret key (or a legacy `service_role` key). Never prefix an admin credential with `VITE_` or `NEXT_PUBLIC_`. Use the publishable key and the user’s session for normal application requests.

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

Invalid roles and permissions fail at compile time and autocomplete works throughout the application. `access.can()` checks role defaults plus explicit grants. The standalone `hasExplicitPermission()` (formerly called `can()`) and `requirePermission()` check only explicit grants. The old standalone name remains as a deprecated alias with unchanged behavior.

## Single company and Menoslios multi-company

The same membership contract supports both:

```ts
const access = createSupabaseOrganizationAccess<Role, Permission>(supabase, {
  mode: 'single',
  organizationId: 'doscientos',
  table: 'team_members',
  organizationIdColumn: 'company_id',
})
```

In single mode, passing `organizationId` requires `organizationIdColumn` so the adapter can filter by the real company ID in the database. Omitting the column is reserved for genuinely single-company tables without an organization column; those use the synthetic ID `default`.

Menos Líos uses `mode: 'multi'` and must specify `organizationIdColumn`. Use `listMemberships()` to populate the switcher, then pass the selected ID to `getMembership(companyId)` or `getContext(companyId)`. Without a selection, or if the matching rows are ambiguous, the adapter returns `null` rather than inferring access. Do not pass a fixed `organizationId` when constructing a multi-company adapter.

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
