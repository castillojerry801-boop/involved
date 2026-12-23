import 'server-only'
import { PRICING } from '@/lib/subscription/config'
import type { RCSubscriberResponse } from './reconcile'

// Server-only opt-in. Only the account configured for App Review can use an
// Apple sandbox subscription. Never persist that access as a paid purchase.
export function isReviewAccount(userId: string) {
  return !!userId && userId === process.env.REVENUECAT_APPLE_REVIEW_USER_ID?.trim()
}

export function verifiedSandboxExpiry(data: RCSubscriberResponse): Date | null {
  const entitlement = data.subscriber?.entitlements?.involved_pro
  const product = entitlement?.product_identifier
  if (!entitlement || !product ||
      (product !== PRICING.monthly.productIds.apple && product !== PRICING.annual.productIds.apple)) return null
  const sub = data.subscriber.subscriptions?.[product]
  if (sub?.is_sandbox !== true || sub.store?.toUpperCase() !== 'APP_STORE' ||
      sub.refunded_at || !sub.expires_date || !entitlement.expires_date) return null
  const end = Math.min(Date.parse(sub.expires_date), Date.parse(entitlement.expires_date))
  return end > Date.now() ? new Date(end) : null
}

export async function reviewExpiry(userId: string, snapshot?: RCSubscriberResponse) {
  const key = process.env.REVENUECAT_SECRET_KEY
  if (!isReviewAccount(userId) || !key) return null
  if (snapshot) return verifiedSandboxExpiry(snapshot)
  try {
    const response = await fetch('https://api.revenuecat.com/v1/subscribers/' + encodeURIComponent(userId), {
      headers: { Authorization: 'Bearer ' + key },
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    })
    return response.ok ? verifiedSandboxExpiry(await response.json()) : null
  } catch {
    return null
  }
}
