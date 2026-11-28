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

The application still creates the browser/server Supabase client because cookies and SSR are framework-specific. The adapter owns the repeated auth calls and maps Supabase users/sessions to the shared types.

`@doscientos/auth-supabase/server` contains service-role helpers and must never be imported into browser code.
