# Supabase Auth with Next.js App Router

Install `@doscientos/auth-supabase`, `@supabase/supabase-js` and `@supabase/ssr` in the application. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Set the server variable `APP_ORIGIN` to the app's canonical HTTPS origin (or localhost for development). Add the app's callback URL to the Supabase Auth redirect allowlist and configure the Google provider in Supabase.

## Browser client: login and recovery

```ts
// lib/auth/browser.ts
'use client'

import { createSupabaseAuth } from '@doscientos/auth-supabase'
import { createBrowserClient } from '@supabase/ssr'

function browserAuth() {
  return createSupabaseAuth(createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  ))
}

function callbackFor(path: string) {
  const callback = new URL('/auth/callback', window.location.origin)
  callback.searchParams.set('next', path)
  return callback.toString()
}

export function signInWithGoogle() {
  return browserAuth().signInWithOAuth({ provider: 'google', redirectTo: callbackFor('/inicio') })
}

export function sendPasswordReset(email: string) {
  return browserAuth().requestPasswordReset(email, callbackFor('/nueva-contrasena'))
}

export function changePassword(password: string) {
  return browserAuth().updatePassword(password)
}
```

Call `changePassword()` when the recovery page's signed-in user submits a new password. In PKCE, open the recovery link in the same browser that requested it so the code verifier is available. For apps requiring cross-device email confirmation/recovery, implement Supabase's [token-hash flow](https://supabase.com/docs/guides/auth/auth-email-templates) instead; don't loosen session or callback checks.

## Server client: use incoming cookies and write to the actual response

```ts
// lib/auth/request.ts
import { createSupabaseServerAuth } from '@doscientos/auth-supabase/server'
import { createServerClient } from '@supabase/ssr'
import type { NextRequest, NextResponse } from 'next/server'

export function createRequestAuth(request: NextRequest, response: NextResponse) {
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookies, headers) {
          for (const { name, value, options } of cookies) response.cookies.set(name, value, options)
          for (const [name, value] of Object.entries(headers ?? {})) response.headers.set(name, value)
        },
      },
    },
  )

  return { supabase, auth: createSupabaseServerAuth(supabase) }
}
```

## OAuth and recovery callback: exchange the code before redirecting

```ts
// app/auth/callback/route.ts
import { safeNextPath } from '@doscientos/auth-supabase/server'
import { NextResponse, type NextRequest } from 'next/server'
import { createRequestAuth } from '@/lib/auth/request'

export async function GET(request: NextRequest) {
  const origin = new URL(process.env.APP_ORIGIN!).origin
  const code = request.nextUrl.searchParams.get('code')
  const path = safeNextPath(request.nextUrl.searchParams.get('next'), '/inicio')
  // Limit callback targets further to the pages involved in these flows.
  const allowedPaths = new Set(['/inicio', '/nueva-contrasena'])
  const next = allowedPaths.has(path) ? path : '/inicio'
  const response = NextResponse.redirect(new URL(next, origin))
  response.headers.set('Cache-Control', 'private, no-store')
  const { supabase } = createRequestAuth(request, response)

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) return response
  }

  // Reuse the response so cookie changes from the exchange aren't lost.
  response.headers.set('Location', new URL('/entrar?error=auth_callback', origin).href)
  return response
}
```

## Protected route and session renewal

```ts
// app/api/my-account/route.ts
import { NextResponse, type NextRequest } from 'next/server'
import { createRequestAuth } from '@/lib/auth/request'

export async function GET(request: NextRequest) {
  const response = NextResponse.json({ signedIn: true }, {
    headers: { 'Cache-Control': 'private, no-store' },
  })
  const { auth } = createRequestAuth(request, response)
  const user = await auth.getUser()
  if (!user) {
    // Preserve cache instructions and any refreshed or cleared session cookies.
    const headers = new Headers(response.headers)
    headers.delete('Set-Cookie')
    const denied = NextResponse.json({ signedIn: false }, { status: 401, headers })
    for (const cookie of response.cookies.getAll()) denied.cookies.set(cookie)
    return denied
  }
  // For organization data, check access for the requested company and use RLS.
  return response
}
```

For protected Server Components, set up the [Supabase Next.js Proxy](https://supabase.com/docs/guides/auth/server-side/creating-a-client) to validate and refresh tokens, update both the request and response cookies, and forward the Supabase cache headers. Create a client per request; don't cache or share auth responses. The Proxy is not a substitute for checks in protected handlers/actions and database RLS. An explicit browser action that must renew the session can call `auth.refreshSession()`; normal expiry is handled by the Supabase clients and Proxy, not a separate timer.
