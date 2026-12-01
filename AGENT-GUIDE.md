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
- Do not treat `can()` or a role check as a replacement for RLS.
- Do not put Next.js, Vite, React Router or TanStack Query in this package.
- Do not put visual components here; use `@doscientos/ui`.

## Application adapters

Each app owns its Supabase client creation, SSR cookie adapter, callback route, router and query cache. In SSR use matching cookie-based browser/server clients and inject them into the adapters; see the [Next.js example](./examples/next-app-router.md). The adapters own Supabase-specific calls and data normalization; `auth-core` owns the stable contracts and pure authorization helpers.
