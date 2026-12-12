import 'server-only'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

/**
 * POST /api/auth/init
 *
 * Called by OAuthDeepLinkHandler after a successful native OAuth session exchange.
 * The web callback route (app/api/auth/callback) handles profile upsert for web flows,
 * but native flows exchange the code client-side and never hit that route.
 * This endpoint fills that gap: ensures a profile row exists for the authenticated user.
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

  await prisma.profile.upsert({
    where:  { id: user.id },
    create: { id: user.id, displayName: name ?? null },
    update: {},
  }).catch(() => {
    // Non-fatal: profile may already exist via DB trigger or prior web login
  })

  return NextResponse.json({ ok: true })
}
