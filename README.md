# Doscientos Auth

Provider-neutral authentication contracts with a Supabase adapter.

```text
@doscientos/auth-core       contracts, typed roles and permissions
@doscientos/auth-supabase   browser, server and Edge Supabase adapter
@doscientos/ui              login and password UI (separate repository)
```

The application depends on the core contract, not directly on Supabase. Replacing Supabase with Clerk or a future Doscientos OAuth server means replacing the adapter, not the app's auth calls.

## Browser-only apps: Vite or a client-side TanStack app

```ts
import { createSupabaseBrowserAuth } from '@doscientos/auth-supabase/browser'

export const { client: supabase, auth } = createSupabaseBrowserAuth({
  url: import.meta.env.VITE_SUPABASE_URL,
  publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
})
```

Defaults enable persistent sessions, automatic refresh, PKCE and Supabase's cross-tab session synchronisation. Keep this client as a singleton per browser app. A login, logout or refresh in one tab is observed by the other tabs using the same origin and storage key.

This factory stores sessions in browser storage. Do not combine it with a cookie-based SSR client: the server cannot read that session.

## Server: Next, TanStack server functions or Edge Functions

For SSR, use `@supabase/ssr` on **both** sides so the browser and server share the session through cookies. The application owns cookie handling and refresh; see the [Supabase SSR setup](https://supabase.com/docs/guides/auth/server-side/creating-a-client) for the framework-specific server client and refresh middleware/proxy. Create a server client per request, never a global user-specific server client.

See the [Next.js App Router example](./examples/next-app-router.md) for a complete login, recovery, and protected route flow. In a Next client component, wrap the browser client rather than using `createSupabaseBrowserAuth`:

```ts
import { createBrowserClient } from '@supabase/ssr'
import { createSupabaseAuth } from '@doscientos/auth-supabase'

const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
)
export const auth = createSupabaseAuth(supabase)
```

On the server, wrap the request-scoped SSR client:

```ts
import { createSupabaseServerAuth } from '@doscientos/auth-supabase/server'

const auth = createSupabaseServerAuth(serverSupabaseClient)
const user = await auth.getUser()
const token = await auth.getAccessToken()
```

Use `getUser()` for server-side authorization: it verifies the user with Supabase. `getSession()` and `getAccessToken()` read session storage and must not by themselves establish the identity of a server request. Enforce authorization and tenant isolation in the server and database RLS, not just with `can()`.

### SSR callback: OAuth and password recovery

With PKCE, the callback must exchange the code and persist the resulting cookies. For example, a Next App Router route handler can use the following request-scoped client with `@supabase/ssr` 0.10 or later. Set `APP_ORIGIN` to the trusted public origin of the application, not a value supplied by the request.

```ts
// app/auth/callback/route.ts
import { createServerClient } from '@supabase/ssr'
import { safeNextPath } from '@doscientos/auth-supabase/server'
import { NextResponse, type NextRequest } from 'next/server'

export async function GET(request: NextRequest) {
  const origin = process.env.APP_ORIGIN!
  const response = NextResponse.redirect(new URL('/login?error=auth_callback', origin))
  response.headers.set('Cache-Control', 'private, no-store')
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (items, headers) => {
          items.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
          Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value))
        },
      },
    },
  )
  const code = request.nextUrl.searchParams.get('code')
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      const next = safeNextPath(request.nextUrl.searchParams.get('next'))
      response.headers.set('Location', new URL(next, origin).toString())
    }
  }
  return response
}
```

Use this callback as the OAuth redirect and as the recovery redirect, with an internal `next` path to the appropriate screen. PKCE requires the callback to run on the same browser and device that started the flow. Configure allowed redirect URLs in Supabase. Cookie refresh middleware/proxy is still required; consult the SSR setup above for its implementation and cache-header requirements.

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
`access.can()` includes role permissions and explicit permissions. The standalone `hasExplicitPermission()` checks only explicit permissions; the old standalone `can()` name remains available but is deprecated. Neither check replaces server-side authorization or RLS.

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

Menoslios uses `mode: 'multi'` and calls `listMemberships()` / `getMembership(companyId)`. Normal applications use one organization and never need an organization switcher.

In multi mode, `organizationIdColumn` is required and `getMembership()` / `getContext()` require an organization ID (or a configured default). With an organization column, IDs always come from the actual row; in single mode a configured `organizationId` also filters the query. For a genuinely single-organization table without an organization column, `organizationId` is a synthetic identifier. Ambiguous or duplicate matches and missing roles are rejected instead of selecting or granting a role arbitrarily. The database should also enforce a unique active membership per user and organization.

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
