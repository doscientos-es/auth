export type SupabasePublicConfig = { url: string; publishableKey: string }

export function readSupabasePublicEnv(
  env: Record<string, unknown>,
  names: { url?: string; key?: string } = {},
): SupabasePublicConfig {
  const urlName = names.url ?? 'NEXT_PUBLIC_SUPABASE_URL'
  const keyName = names.key ?? 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'
  const url = value(env[urlName])
  const publishableKey = value(env[keyName])
  if (!url || !publishableKey) throw new Error(`Faltan las variables públicas de Supabase: ${urlName} y ${keyName}.`)
  return { url, publishableKey }
}

function value(input: unknown): string | undefined {
  return typeof input === 'string' && input.trim() ? input.trim() : undefined
}
