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

The adapter owns the repeated auth calls and maps Supabase users/sessions to the shared types. `getUser()` returns `null` when there is no session and verifies an existing user with Supabase.

For a browser-only app, `createSupabaseBrowserAuth` creates a client with browser storage. For SSR, use `@supabase/ssr`'s `createBrowserClient` and request-scoped `createServerClient` on the respective sides, then pass each to this adapter. Do not mix browser storage with cookie-based SSR. Implement the PKCE callback, cookie refresh and server-side authorization in the application. See the [integration guide](https://github.com/doscientos-es/auth#server-next-tanstack-server-functions-or-edge-functions).

`@doscientos/auth-supabase/server` contains service-role helpers and must never be imported into browser code.

## Captcha, passwordless OTP and MFA

Pass a captcha token only after the application has verified one:

```ts
await auth.signIn({ email, password, captchaToken })
await auth.signInWithOtp?.({ email, redirectTo, captchaToken })
const session = await auth.verifyOtp?.({ email, token, type: 'email' })
```

The adapter exposes TOTP and phone MFA through `auth.mfa`: enroll a factor, verify its challenge, then check `getAssurance()` when the application needs to enforce AAL2. Keep enrollment policy, recovery UX and authorization requirements in the application. Errors use `AuthError`; inspect `code` and `operation`, and keep `cause` out of user-facing messages.

## License

[Proprietary software](./LICENSE). To use the package, request prior written permission at [dev@doscientos.es](mailto:dev@doscientos.es).
