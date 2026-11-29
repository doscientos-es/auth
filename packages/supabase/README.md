# @doscientos/auth-supabase

Supabase implementation of the provider-neutral `@doscientos/auth-core` contract.

```ts
import { createClient } from '@supabase/supabase-js'
import { createSupabaseAuth } from '@doscientos/auth-supabase'

const supabase = createClient(url, publishableKey)
export const auth = createSupabaseAuth(supabase)

const session = await auth.getSession()
const token = await auth.getAccessToken()
```

For SSR, use `createBrowserClient` and `createServerClient` from `@supabase/ssr` with matching cookie settings, then inject each client into the adapter. The browser-only convenience factory uses local storage and is not the browser half of cookie-based SSR. See the [Next.js integration guide](https://github.com/doscientos-es/auth/blob/main/examples/next-app-router.md) for cookies, OAuth/PKCE, password recovery, renewal and server-side protection.

Use `getUser()` for verified identity; `getSession()` reads the stored session and is not an authorization check. Missing sessions yield `null` and an empty membership list; other Auth and PostgREST errors propagate.

Multi-company configurations require `organizationIdColumn` and an explicit organization ID for `getMembership(id)` and `getContext(id)`. Single-company configurations that set an ID require the column too. Always enforce access with server-side authorization and Supabase RLS.

`@doscientos/auth-supabase/server` contains service-role helpers and must never be imported into browser code.
