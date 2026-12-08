# Supabase Auth with TanStack Start

Install `@doscientos/auth-core`, `@doscientos/auth-supabase` and `@supabase/supabase-js`.
Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. The browser and the
server never share a client: the browser keeps a singleton with the session in
local storage, the server builds one client per request. Never cache a
user-specific server client across requests.

This example follows the pattern SACMA uses in production
(`doscientos-es/sacma-plataforma`): the browser sends its access token in an
`Authorization: Bearer` header and the server verifies that token with Supabase
Auth — it never trusts a decoded JWT alone, and RLS is the authorization floor
for every query made with the user client.

## Browser client: singleton with PKCE

```ts
// src/shared/supabase/browser.ts
import { createSupabaseBrowserAuth } from '@doscientos/auth-supabase/browser'
import { readSupabasePublicEnv } from '@doscientos/auth-supabase/env'

export function readPublicSupabaseConfig() {
  return readSupabasePublicEnv(import.meta.env as Record<string, unknown>, {
    url: 'VITE_SUPABASE_URL',
    key: 'VITE_SUPABASE_PUBLISHABLE_KEY',
  })
}

type BrowserAuth = ReturnType<typeof createSupabaseBrowserAuth>
let instance: BrowserAuth | undefined

/** Browser singleton (session in localStorage, PKCE, cross-tab sync). */
export function getBrowserAuth(): BrowserAuth {
  instance ??= createSupabaseBrowserAuth({
    ...readPublicSupabaseConfig(),
    storageKey: 'app-auth',
  })
  return instance
}

export const getAuth = () => getBrowserAuth().auth
```

## Server: verify the token, then load membership with the user client

```ts
// src/shared/server/supabase.ts
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

import { readPublicSupabaseConfig } from '../supabase/browser'

const stateless = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }

/** Request-scoped client acting as the user: RLS applies. Never cache it across requests. */
export function createUserClient(accessToken: string): SupabaseClient {
  const { url, publishableKey } = readPublicSupabaseConfig()
  return createClient(url, publishableKey, {
    auth: stateless,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  })
}
```

```ts
// src/shared/auth/authed-middleware.ts
import { createSupabaseServerAuth } from '@doscientos/auth-supabase/server'
import { createMiddleware } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { getAuth } from '../supabase/browser'
import { createUserClient } from '../server/supabase'

/**
 * Function middleware for private server functions. The browser sends its
 * Supabase access token in the Authorization header; the server verifies it
 * with Supabase Auth (`requireUser(token)`), then exposes a user-scoped
 * client (RLS applies) in `context.session`.
 */
export const authedMiddleware = createMiddleware({ type: 'function' })
  .client(async ({ next }) => {
    const token = await getAuth().getAccessToken()
    return next({ headers: token ? { authorization: `Bearer ${token}` } : {} })
  })
  .server(async ({ next }) => {
    const token = getRequest().headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? null
    if (!token) throw new Error('UNAUTHENTICATED')
    const db = createUserClient(token)
    const auth = createSupabaseServerAuth(db)
    const user = await auth.requireUser(token)
    return next({ context: { session: { user, db } } })
  })
```

`requireUser(token)` verifies that exact token with Supabase Auth and throws
`AuthError('unauthenticated')` when it is missing or invalid. It does not read
session storage: a stateless token-header client has no session to read. Do not
replace it with `getSession()` or with decoding the JWT in the app.

Load the caller's membership with the user client, so RLS applies to that
query too — exactly as SACMA's `loadMemberAccess` does. `requireContext()` is
the equivalent one-step helper for the cookie-SSR pattern below, not for
token-header clients: it resolves membership through the same client, which
has no session in this pattern.

```ts
// src/features/jobs/api/list-jobs.ts
import { createServerFn } from '@tanstack/react-start'

import { authedMiddleware } from '@/shared/auth/authed-middleware'

export const listJobs = createServerFn({ method: 'GET' })
  .middleware([authedMiddleware])
  .handler(async ({ context: { session } }) => {
    const { data, error } = await session.db.from('jobs').select('*')
    if (error) throw error
    return data
  })
```

## Sensitive operations: require AAL2

```ts
import { createSupabaseServerAuth } from '@doscientos/auth-supabase/server'

// Inside a server function, after the middleware verified the user:
const auth = createSupabaseServerAuth(db)
await auth.requireAal2(token)
```

`requireAal2()` throws `AuthError('forbidden')` unless the verified user is at
assurance level AAL2. Use it for billing changes, role changes and user
deletion — not for every read.

## Alternative: cookie-SSR clients and `requireContext()`

If the app shares the session through cookies instead of a Bearer token (see
the [Supabase SSR setup](https://supabase.com/docs/guides/auth/server-side/creating-a-client)
and the [Next.js example](./next-app-router.md) for the cookie adapter), build
one request-scoped client with `@supabase/ssr` and verify user + membership in
one step:

```ts
import { createSupabaseOrganizationAccess } from '@doscientos/auth-supabase'
import { createSupabaseServerAuth, requireContext } from '@doscientos/auth-supabase/server'

const auth = createSupabaseServerAuth(requestSupabaseClient)
const orgAccess = createSupabaseOrganizationAccess(requestSupabaseClient, {
  mode: 'multi',
  organizationIdColumn: 'company_id',
})
const { user, context } = await requireContext(auth, orgAccess, companyId)
```

`requireContext()` throws `AuthError('unauthenticated')` without a verified
user and `AuthError('forbidden')` when the user has no active membership in
that organization. Do not use it with token-header clients: use
`requireUser(token)` plus the user-scoped membership query above.
