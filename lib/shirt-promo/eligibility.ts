// Pure eligibility checks shared by the server and regression tests.
export type PurchaseWindow = { openedAt: Date | null; closedAt: Date | null }
export type Store = 'APP_STORE' | 'PLAY_STORE'
export type PaidPurchase = { store: Store; productId: string; transactionId: string; purchasedAt: Date }
export type AllowedProducts = Record<Store, readonly string[]>

export function withinPurchaseWindow(date: Date, window: PurchaseWindow, now = new Date()) {
  const time = date.getTime()
  return !!window.openedAt && Number.isFinite(time) && time >= window.openedAt.getTime() &&
    time <= now.getTime() && (!window.closedAt || time <= window.closedAt.getTime())
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

// Only authenticated, completed RevenueCat webhook events from the existing
// webhook_events table should be passed here. Renewals and test purchases don't qualify.
export function paidInitialPurchase(payload: unknown, userId: string, products: AllowedProducts, window: PurchaseWindow, now = new Date()): PaidPurchase | null {
  const event = record(record(payload)?.event)
  if (!event || event.type !== 'INITIAL_PURCHASE' || event.app_user_id !== userId ||
      event.environment !== 'PRODUCTION' || event.period_type === 'TRIAL') return null
  const store = event.store
  if (store !== 'APP_STORE' && store !== 'PLAY_STORE') return null
  const productId = event.product_id
  const transactionId = event.original_transaction_id
  const timestamp = event.purchased_at_ms
  const price = event.price_in_purchased_currency ?? event.price
  if (typeof productId !== 'string' || !products[store].includes(productId) ||
      typeof transactionId !== 'string' || !transactionId.trim() || transactionId.length > 220 ||
      typeof timestamp !== 'number' || typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null
  const purchasedAt = new Date(timestamp)
  if (!withinPurchaseWindow(purchasedAt, window, now)) return null
  return { store, productId, transactionId, purchasedAt }
}

// Check the live RevenueCat subscriber record as well; a historical purchase
// alone doesn't establish current ownership or rule out a refund.
export function currentPaidPurchase(snapshot: unknown, purchase: PaidPurchase, now = new Date()): boolean {
  const subscriber = record(record(snapshot)?.subscriber)
  const entitlement = record(record(subscriber?.entitlements)?.involved_pro)
  const sub = record(record(subscriber?.subscriptions)?.[purchase.productId])
  if (!sub || !entitlement || entitlement.product_identifier !== purchase.productId ||
      sub.store !== purchase.store || sub.is_sandbox !== false || sub.refunded_at ||
      sub.billing_issues_detected_at || sub.auto_resume_date) return false
  const end = typeof sub.expires_date === 'string' ? Date.parse(sub.expires_date) : NaN
  const entitlementEnd = typeof entitlement.expires_date === 'string' ? Date.parse(entitlement.expires_date) : NaN
  const original = typeof sub.original_purchase_date === 'string' ? Date.parse(sub.original_purchase_date) : NaN
  if (!(end > now.getTime()) || !(entitlementEnd > now.getTime()) ||
      !Number.isFinite(original) || Math.abs(original - purchase.purchasedAt.getTime()) > 60_000) return false
  // Some stores omit this field in the subscriber API. In that case the
  // signed initial-purchase event plus the matching original date is required.
  return sub.original_transaction_id == null || sub.original_transaction_id === purchase.transactionId
}
