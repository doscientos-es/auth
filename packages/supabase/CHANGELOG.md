# Changelog

## Unreleased

## 2026-12-08 — v0.2.0

### Mejoras

- Actualización de versión compartida.

- Added `requireUser()` and `requireAal2()` to server auth (`createSupabaseServerAuth`): they verify identity with `client.auth.getUser()` and throw `AuthError('unauthenticated')` / `AuthError('forbidden')`. `requireUser` accepts an explicit access token for token-header clients. Added standalone `requireContext()` to verify user + active membership in one step (cookie SSR clients only).
- **Breaking:** `deleteUser` in `createSupabaseAdminAuth` only runs with `{ confirm: true }`. Without it, it throws `AuthError('invalid_input')` and deletes nothing. The only known caller, `sacma-plataforma/src/features/members/api/invite-member.ts`, must change to `deleteUser(invited.id, { confirm: true })` when it upgrades to 0.2.0.
- Admin operations (`inviteUser`, `getUserById`, `deleteUser`) now surface errors as `AuthError` with their operation instead of raw Supabase errors.
- Membership status is now validated strictly: rows without a valid `status` are rejected instead of being treated as active, and non-active memberships never grant access. `listMemberships()` keeps returning only active memberships; listing pending invites is an admin operation.
- Membership query errors now surface as `AuthError('provider_error', 'read_memberships')`.
- Split `packages/supabase/src/index.ts` into `auth.ts`, `mfa.ts`, `organization.ts` and `errors.ts`; `index.ts` only re-exports the public API. No public API change.
- Added a TanStack Start example (`examples/tanstack-start.md`) based on SACMA's production pattern.

## 0.1.0

- Adaptadores de autenticación y organizaciones para Supabase.