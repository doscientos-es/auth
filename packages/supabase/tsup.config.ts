import { defineConfig } from 'tsup'

export default defineConfig({
  entry: { index: 'src/index.ts', browser: 'src/browser.ts', server: 'src/server.ts', env: 'src/env.ts' },
  format: ['esm', 'cjs'], dts: true, clean: true, sourcemap: true,
  external: ['@supabase/supabase-js', '@doscientos/auth-core'],
})
