// Never expose the storage URL. Legacy rows contain the original public URL.
export function avatarKey(owner: string, stored: string | null): string | null {
  if (!stored) return null
  if (stored === owner + '/avatar.webp') return stored
  try {
    const url = new URL(stored)
    if (url.origin !== new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin) return null
    const prefix = '/storage/v1/object/public/avatars/' + owner + '/'
    if (!url.pathname.startsWith(prefix)) return null
    const file = url.pathname.slice(prefix.length)
    return /^avatar\.[a-z0-9]+$/i.test(file) ? owner + '/' + file : null
  } catch {
    return null
  }
}

export function avatarUrl(owner: string, stored: string | null) {
  if (!avatarKey(owner, stored)) return null
  return '/api/profile/avatar?owner=' + encodeURIComponent(owner)
}
