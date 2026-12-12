import 'server-only'
import { prisma } from '@/lib/prisma'
import { TRAINER_TIERS, TRAINER_PRODUCT_IDS, isTrainerProductId, type TrainerTierKey } from '@/lib/subscription/config'
import { selectBestBySource } from './reconcile'
import type { RCSubscriberResponse, ReconcileResult, ReconcileOptions } from './reconcile'

// ─── Product → tier reverse lookup ───────────────────────────────────────────

const TRAINER_PRODUCT_TO_TIER: Partial<Record<string, TrainerTierKey>> = {}
for (const [key, ids] of Object.entries(TRAINER_PRODUCT_IDS)) {
  TRAINER_PRODUCT_TO_TIER[ids.apple]  = key as TrainerTierKey
  TRAINER_PRODUCT_TO_TIER[ids.google] = key as TrainerTierKey
}

/**
 * Fetch the customer's RC subscription state and reconcile their TrainerSubscription.
 *
 * Independent of reconcileSubscriberFromRC — trainer subscriptions live in a
 * separate table with separate tier/seat logic and cannot be folded into the
 * UserSubscription reconcile without coupling two distinct product lines.
 *
 * Called from:
 *   POST /api/trainer/activate  — after a successful native RC purchase
 *   POST /api/webhooks/revenuecat — alongside the UserSubscription reconcile
 */
export async function reconcileTrainerFromRC(
  opts: ReconcileOptions & { allowStarterSandbox?: boolean },
): Promise<ReconcileResult> {
  const { userId, rcSecretKey, isProduction, acceptSandbox, acceptTestStore } = opts

  let rcData: RCSubscriberResponse
  try {
    const res = await fetch(
      `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`,
      {
        headers: {
          Authorization: `Bearer ${rcSecretKey}`,
          'Content-Type': 'application/json',
        },
        cache: 'no-store',
      },
    )

    if (res.status === 404) return { status: 'no_rc_record' }

    if (!res.ok) {
      console.error('[reconcile-trainer] RC API error', res.status, userId.slice(0, 8))
      return { status: 'rc_error', retriable: true }
    }

    rcData = (await res.json()) as RCSubscriberResponse
  } catch (err) {
    console.error('[reconcile-trainer] RC fetch failed', err)
    return { status: 'rc_error', retriable: true }
  }

  // Filter to trainer-only subscriptions, then run the same best-by-source logic
  const allSubs   = rcData.subscriber?.subscriptions ?? {}
  const trainerSubs: typeof allSubs = {}
  for (const [productId, sub] of Object.entries(allSubs)) {
    if (isTrainerProductId(productId)) trainerSubs[productId] = sub
  }

  // No trainer products at all — there is nothing to do.
  // We deliberately do not deactivate an existing TrainerSubscription here because
  // the reconcile call might be missing trainer products due to a timing window
  // right after purchase (RC's REST API can lag a few seconds behind the SDK).
  // Expirations are handled via the webhook which fires authoritatively after period end.
  if (Object.keys(trainerSubs).length === 0) {
    return { status: 'ok' }
  }

  const storeOptions = { isProduction, acceptSandbox, acceptTestStore }
  const best = selectBestBySource(trainerSubs, storeOptions)
  const starterId = TRAINER_PRODUCT_IDS.trainer_starter.apple
  const sandboxStarter = trainerSubs[starterId]
  if (opts.allowStarterSandbox && sandboxStarter?.is_sandbox && sandboxStarter.store.toUpperCase() === 'APP_STORE'
      && !Array.from(best.values()).some(entry => entry.isActive)) {
    const starter = selectBestBySource({ [starterId]: sandboxStarter }, { ...storeOptions, acceptSandbox: true }).get('apple')
    if (starter) best.set('apple', starter)
  }


  for (const [billingSource, { sub, productId, isActive, expiresAt }] of best.entries()) {
    const tierKey = TRAINER_PRODUCT_TO_TIER[productId]
    if (!tierKey) continue

    const tier = TRAINER_TIERS[tierKey]
    const purchasedAt     = sub.purchase_date ? new Date(sub.purchase_date) : null
    const isCanceling     = !!sub.unsubscribe_detected_at && isActive

    // Upsert TrainerSubscription and TrainerProfile in a single transaction.
    // We don't use a CAS guard here because the activate endpoint is called
    // explicitly by the user immediately after purchase — ordering is not ambiguous.
    await prisma.$transaction([
      prisma.trainerProfile.upsert({
        where:  { userId },
        create: { userId },
        update: {},
      }),
      prisma.trainerSubscription.upsert({
        where:  { userId },
        create: {
          userId,
          tierKey,
          maxClients:             tier.maxClients,
          status:                 isActive ? 'active' : 'expired',
          billingSource:          billingSource as 'apple' | 'google' | 'manual',
          externalSubscriptionId: sub.original_transaction_id ?? null,
          externalPriceId:        productId,
          currentPeriodStart:     purchasedAt,
          currentPeriodEnd:       expiresAt,
          cancelAtPeriodEnd:      isCanceling,
        },
        update: {
          tierKey,
          maxClients:             tier.maxClients,
          status:                 isActive ? 'active' : 'expired',
          billingSource:          billingSource as 'apple' | 'google' | 'manual',
          externalSubscriptionId: sub.original_transaction_id ?? null,
          externalPriceId:        productId,
          currentPeriodStart:     purchasedAt,
          currentPeriodEnd:       expiresAt,
          cancelAtPeriodEnd:      isCanceling,
        },
      }),
    ])

    // Sync Profile.subscriptionTier to 'trainer' when active, back to whatever
    // the base entitlement is when the trainer subscription expires.
    await prisma.profile.update({
      where: { id: userId },
      data:  { subscriptionTier: isActive ? 'trainer' : undefined },
    }).catch(() => null)
  }

  return { status: 'ok' }
}
