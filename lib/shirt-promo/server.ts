import 'server-only'
import { prisma } from '@/lib/prisma'
import { PRICING } from '@/lib/subscription/config'
import { currentPaidPurchase, paidInitialPurchase, type PurchaseWindow, type PaidPurchase } from './eligibility'
import { isReviewAccount } from '@/lib/revenuecat/apple-sandbox'

export const PROMOTION_ID = 'launch-shirt'
export const ALLOWED_PRODUCTS = {
  APP_STORE: [PRICING.monthly.productIds.apple, PRICING.annual.productIds.apple],
  PLAY_STORE: [PRICING.monthly.productIds.google, PRICING.annual.productIds.google],
} as const

export async function verifyPurchase(userId: string, window: PurchaseWindow): Promise<PaidPurchase | null> {
  if (!window.openedAt || isReviewAccount(userId)) return null

  const events = await prisma.webhookEvent.findMany({
    where: { appUserId: userId, status: 'completed', eventType: 'INITIAL_PURCHASE' },
    select: { rawPayload: true },
    orderBy: { createdAt: 'desc' },
    take: 100,
  })
  const now = new Date()
  const candidates = events.flatMap(({ rawPayload }) => {
    const purchase = paidInitialPurchase(rawPayload, userId, ALLOWED_PRODUCTS, window, now)
    return purchase ? [purchase] : []
  })
  if (!candidates.length) return null
  const key = process.env.REVENUECAT_SECRET_KEY
  if (!key) throw new Error('subscription_verification_unavailable')
  const response = await fetch('https://api.revenuecat.com/v1/subscribers/' + encodeURIComponent(userId), {
    headers: { Authorization: 'Bearer ' + key },
    signal: AbortSignal.timeout(6000),
    cache: 'no-store',
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error('subscription_verification_unavailable')
  const snapshot: unknown = await response.json()
  return candidates.find(p => currentPaidPurchase(snapshot, p, new Date())) ?? null
}

export function privateJson(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } })
}
