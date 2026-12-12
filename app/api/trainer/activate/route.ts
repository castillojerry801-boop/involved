import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { reconcileTrainerFromRC } from '@/lib/revenuecat/reconcile-trainer'

function isStarterSandboxTester(user: { email?: string; email_confirmed_at?: string }) {
  const email = user.email?.toLowerCase()
  if (!email || !user.email_confirmed_at) return false
  return [
    process.env.TRAINER_STARTER_SANDBOX_EMAIL,
    process.env.TRAINER_STARTER_REVIEW_EMAIL,
  ].some(allowedEmail => allowedEmail?.trim().toLowerCase() === email)
}

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  // Older app sessions still call this endpoint before loading the App Store product.
  return Response.json({ enabled: true }, { headers: { 'Cache-Control': 'private, no-store' } })
}

/**
 * POST /api/trainer/activate
 *
 * Called by the client immediately after a successful RevenueCat trainer-plan
 * purchase. Fetches authoritative subscription state from the RC REST API and
 * upserts TrainerSubscription + TrainerProfile for the authenticated user.
 *
 * This is a self-service endpoint (no internal provisioning key required) —
 * authorization is via the user's Supabase session. The RC REST API is the
 * source of truth; we never trust client-supplied purchase tokens.
 *
 * Also called after restorePurchases() so returning trainers regain access
 * without needing to repurchase.
 */
export async function POST(_req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const rcSecretKey = process.env.REVENUECAT_SECRET_KEY
  if (!rcSecretKey) {
    console.error('[trainer/activate] REVENUECAT_SECRET_KEY not configured')
    return Response.json({ error: 'billing_not_configured' }, { status: 503 })
  }

  const result = await reconcileTrainerFromRC({
    userId:          user.id,
    allowStarterSandbox: isStarterSandboxTester(user),
    rcSecretKey,
    isProduction:    process.env.NODE_ENV === 'production',
    acceptSandbox:   process.env.REVENUECAT_ACCEPT_SANDBOX    === 'true',
    acceptTestStore: process.env.REVENUECAT_ACCEPT_TEST_STORE === 'true' &&
                     process.env.VERCEL_ENV !== 'production',
  })

  if (result.status === 'rc_error') {
    return Response.json({ error: 'rc_unavailable' }, { status: 503 })
  }

  return Response.json({ ok: true })
}
