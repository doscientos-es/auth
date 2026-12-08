# Agent guide

Use this repository for authentication and workspace access in React + Supabase products.

## Choose the entrypoint

- Provider-neutral contracts and typed access control: `@doscientos/auth-core`.
- Browser-only Supabase client: `@doscientos/auth-supabase/browser`.
- Server-safe Supabase operations: `@doscientos/auth-supabase` or `/server`.
- Environment parsing: `@doscientos/auth-supabase/env`.

## Do not do this

- Do not import `server` from a client component.
- Do not expose a service-role key.
- Do not treat `access.can()` or a role check as a replacement for RLS.
- Do not use `getSession()` or `getAccessToken()` to establish who is making a server request. On the server use `requireUser()` (or `requireAal2()` for sensitive operations, `requireContext()` for user + membership).
- Do not put Next.js, Vite, React Router or TanStack Query in this package.
- Do not put visual components here; use `@doscientos/ui`.

## Server authorization

- `createSupabaseServerAuth(client)` returns the base provider plus `requireUser(accessToken?)` and `requireAal2(accessToken?)`. Both verify with `client.auth.getUser()`; with an explicit token they verify that token (token-header clients, as in SACMA).
- `requireContext(auth, orgAccess, organizationId?)` verifies the user and then an active membership, and throws `AuthError('unauthenticated' | 'forbidden')`. It only works with request-scoped cookie SSR clients.
- `createSupabaseAdminAuth` errors are `AuthError`; `deleteUser` only runs with `{ confirm: true }`.
- Only active memberships grant access. A membership row without a valid `status` is rejected, never assumed active.

## Application adapters

Each app owns its Supabase client creation, SSR cookie adapter, callback route, router and query cache. In SSR use matching cookie-based browser/server clients and inject them into the adapters; see the [Next.js example](./examples/next-app-router.md) and the [TanStack Start example](./examples/tanstack-start.md). The adapters own Supabase-specific calls and data normalization; `auth-core` owns the stable contracts and pure authorization helpers.
