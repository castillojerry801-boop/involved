import 'server-only'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

/**
 * POST /api/auth/init
 *
 * Defensive guard called by OAuthDeepLinkHandler after a successful native OAuth
 * session exchange. Production has an on_auth_user_created trigger that inserts the
 * profile row automatically, so this call is usually a no-op. It exists as a
 * belt-and-suspenders fallback for edge cases where the trigger may not have fired
 * (e.g. trigger disabled during maintenance, constraint race on first insert).
 *
 * Client callers must not block navigation on a failed response — the trigger
 * almost certainly already created the profile.
 */
export async function POST() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const name: string | undefined =
    user.user_metadata?.full_name ??
    user.user_metadata?.name ??
    user.user_metadata?.display_name ??
    undefined

  try {
    await prisma.profile.upsert({
      where:  { id: user.id },
      create: { id: user.id, displayName: name ?? null },
      update: {},
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return NextResponse.json(
      { error: 'Profile init failed', details: message },
      { status: 500 },
    )
  }

  return NextResponse.json({ ok: true })
}
