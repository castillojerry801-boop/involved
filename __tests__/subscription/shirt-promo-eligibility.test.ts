import { describe, expect, it } from 'vitest'
import { currentPaidPurchase, paidInitialPurchase, withinPurchaseWindow } from '@/lib/shirt-promo/eligibility'

const user = 'aaaaaaaa-0000-0000-0000-000000000001'
const now = new Date('2026-12-27T12:00:00Z')
const purchased = new Date('2026-12-26T18:00:00Z')
const window = { openedAt: new Date('2026-12-26T17:00:00Z'), closedAt: null }
const products = { APP_STORE: ['apple-monthly','apple-annual'], PLAY_STORE: ['google-monthly','google-annual'] }
const event = { type: 'INITIAL_PURCHASE', app_user_id: user, environment: 'PRODUCTION',
  store: 'APP_STORE', product_id: 'apple-monthly', original_transaction_id: 'paid-tx-1',
  purchased_at_ms: purchased.getTime(), price: 6.99, period_type: 'NORMAL' }
const payload = (overrides: Record<string, unknown> = {}) => ({ event: { ...event, ...overrides } })
const eligible = (overrides: Record<string, unknown> = {}) => paidInitialPurchase(payload(overrides), user, products, window, now)
const sub = { store: 'APP_STORE', is_sandbox: false, original_transaction_id: 'paid-tx-1',
  original_purchase_date: purchased.toISOString(), expires_date: '2027-01-26T18:00:00Z' }
const snapshot = (overrides: Record<string, unknown> = {}) => ({ subscriber: {
  entitlements: { involved_pro: { product_identifier: 'apple-monthly', expires_date: sub.expires_date } },
  subscriptions: { 'apple-monthly': { ...sub, ...overrides } },
} })

describe('Shirt promotion paid purchase eligibility', () => {
  it('accepts a new paid Apple monthly purchase', () => expect(eligible()?.transactionId).toBe('paid-tx-1'))
  it('accepts paid annual and Android Plus products', () => {
    expect(eligible({ product_id: 'apple-annual' })).not.toBeNull()
    expect(eligible({ store: 'PLAY_STORE', product_id: 'google-monthly' })).not.toBeNull()
    expect(eligible({ store: 'PLAY_STORE', product_id: 'google-annual' })).not.toBeNull()
  })
  it.each([
    { environment: 'SANDBOX' }, { store: 'TEST' }, { store: 'PROMOTIONAL' },
    { type: 'RENEWAL' }, { type: 'TRANSFER' }, { period_type: 'TRIAL' }, { price: 0 },
    { price_in_purchased_currency: 0 }, { price: -1 }, { price: NaN }, { product_id: 'trainer' },
    { app_user_id: 'wrong-account' }, { original_transaction_id: null },
    { purchased_at_ms: window.openedAt.getTime() - 1 },
    { purchased_at_ms: now.getTime() + 1 },
  ])('rejects an ineligible purchase: %j', overrides => expect(eligible(overrides)).toBeNull())
  it('honors a previously opened offer after closing, but not purchases after cutoff', () => {
    const closed = { ...window, closedAt: new Date('2026-12-26T19:00:00Z') }
    expect(withinPurchaseWindow(purchased, closed, now)).toBe(true)
    expect(withinPurchaseWindow(new Date('2026-12-26T20:00:00Z'), closed, now)).toBe(false)
    expect(withinPurchaseWindow(purchased, { openedAt: null, closedAt: null }, now)).toBe(false)
  })
  it('requires a live matching, paid subscription for the same original transaction', () => {
    const purchase = eligible()!
    expect(currentPaidPurchase(snapshot(), purchase, now)).toBe(true)
    expect(currentPaidPurchase(snapshot({ is_sandbox: true }), purchase, now)).toBe(false)
    expect(currentPaidPurchase(snapshot({ refunded_at: now.toISOString() }), purchase, now)).toBe(false)
    expect(currentPaidPurchase(snapshot({ billing_issues_detected_at: now.toISOString() }), purchase, now)).toBe(false)
    expect(currentPaidPurchase(snapshot({ expires_date: purchased.toISOString() }), purchase, now)).toBe(false)
    expect(currentPaidPurchase(snapshot({ original_transaction_id: 'other' }), purchase, now)).toBe(false)
    expect(currentPaidPurchase(snapshot({ original_purchase_date: '2026-12-01T12:00:00Z' }), purchase, now)).toBe(false)
    expect(currentPaidPurchase({}, purchase, now)).toBe(false)
  })
})
