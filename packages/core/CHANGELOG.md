# Changelog

## Unreleased

## 2026-12-08 — v0.2.0

### Mejoras

- Actualización de versión compartida.

- **Breaking:** removed the deprecated standalone `can` and `requirePermission` helpers. They only checked explicit permissions, while `defineAccessControl(...).can()` also applies role permissions. Use `hasExplicitPermission()` for explicit permissions only, or `access.can()` / `access.require()` from `defineAccessControl()`. No repository in the organization imported them from this library.
- Added `unauthenticated` and `forbidden` to `AuthErrorCode`, for server-side helpers that verify identity (`requireUser`) and membership / assurance (`requireContext`, `requireAal2`).

## 0.1.0

- Contratos de autenticación y control de acceso independientes del proveedor.