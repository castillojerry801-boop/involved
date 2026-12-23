import type { User } from '@supabase/supabase-js'

// A linked Apple identity also covers accounts originally created with another provider.
export function hasAppleIdentity(user: User) {
  const providers = user.app_metadata?.providers
  return user.app_metadata?.provider === 'apple' ||
    (Array.isArray(providers) && providers.includes('apple')) ||
    user.identities?.some(identity => identity.provider === 'apple') === true
}

export function appleDisplayName(user: User): string | null {
  const metadata = user.user_metadata
  for (const candidate of [metadata?.full_name, metadata?.name, metadata?.display_name]) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
  }
  return null
}
