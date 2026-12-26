import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  isVerifiedAdmin: vi.fn(),
  findPromo: vi.fn(),
  findClaim: vi.fn(),
  findClaims: vi.fn(),
  transaction: vi.fn(),
  updateClaims: vi.fn(),
  verifyPurchase: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({ getUser: mocks.getUser }))
vi.mock('@/lib/admin/auth', () => ({ isVerifiedAdmin: mocks.isVerifiedAdmin }))
vi.mock('@/lib/prisma', () => ({ prisma: {
  shirtPromotion: { findUnique: mocks.findPromo },
  shirtClaim: { findUnique: mocks.findClaim, findMany: mocks.findClaims, updateMany: mocks.updateClaims },
  $transaction: mocks.transaction,
} }))
vi.mock('@/lib/shirt-promo/server', () => ({
  PROMOTION_ID: 'launch-shirt', verifyPurchase: mocks.verifyPurchase,
  privateJson: (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } }),
}))

import { GET as publicGet } from '@/app/api/shirt-promo/route'
import { GET as claimGet, POST as claimPost } from '@/app/api/shirt-promo/claim/route'
import { GET as adminGet, PATCH as adminPatch } from '@/app/api/admin/shirt-promo/route'

const user = { id: 'aaaaaaaa-0000-0000-0000-000000000001', email: 'test@example.invalid' }
const promo = { enabled: true, openedAt: new Date(), closedAt: null, capacity: 15, claimedCount: 0 }
const req = (method: string, body: unknown) => new Request('https://example.invalid', {
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})
const shipping = { fullName: 'Test Recipient', shirtSize: 'M', addressLine1: 'Test Street', city: 'Test City', state: 'UT', zip: '84041' }

beforeEach(() => {
  vi.resetAllMocks()
  mocks.getUser.mockResolvedValue(user)
  mocks.isVerifiedAdmin.mockResolvedValue(false)
  mocks.findPromo.mockResolvedValue(promo)
  mocks.findClaim.mockResolvedValue(null)
  mocks.findClaims.mockResolvedValue([])
  mocks.verifyPurchase.mockResolvedValue(null)
})

describe('Shirt promotion authorization and data minimization', () => {
  it('public status exposes only offer availability; no inventory or shipping details', async () => {
    const response = await publicGet()
    expect(await response.json()).toEqual({ available: true })
    expect(mocks.findClaims).not.toHaveBeenCalled()
  })
  it('hides the public banner when disabled or out of stock', async () => {
    mocks.findPromo.mockResolvedValueOnce({ ...promo, enabled: false })
    expect(await (await publicGet()).json()).toEqual({ available: false })
    mocks.findPromo.mockResolvedValueOnce({ ...promo, claimedCount: 15 })
    expect(await (await publicGet()).json()).toEqual({ available: false })
  })
  it('requires an authenticated user to accept shipping data', async () => {
    mocks.getUser.mockResolvedValue(null)
    expect((await claimPost(req('POST', shipping))).status).toBe(401)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })
  it('denies claims without verified purchases', async () => {
    expect((await claimPost(req('POST', shipping))).status).toBe(403)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })
  it('does not allow a client to choose the eligible account or status', async () => {
    expect((await claimPost(req('POST', { ...shipping, userId: 'other-user', status: 'shipped' }))).status).toBe(400)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })
  it('checks existing claims without exposing shipping addresses', async () => {
    mocks.findClaim.mockResolvedValue({ status: 'claimed', createdAt: new Date('2026-12-26T12:00:00Z') })
    const response = await claimGet()
    expect(await response.json()).toEqual({ state: 'claimed', claim: { status: 'claimed', createdAt: '2026-12-26T12:00:00.000Z' } })
    expect(mocks.findClaim).toHaveBeenCalledWith({ where: { userId: user.id }, select: { status: true, createdAt: true } })
  })
  it('rejects sold-out claims before purchase verification', async () => {
    mocks.findPromo.mockResolvedValue({ ...promo, claimedCount: 15 })
    expect((await claimPost(req('POST', shipping))).status).toBe(409)
    expect(mocks.verifyPurchase).not.toHaveBeenCalled()
  })
  it('checks stock again under the promotion row lock before inserting a claim', async () => {
    mocks.verifyPurchase.mockResolvedValue({ store: 'APP_STORE', transactionId: 'receipt-1', purchasedAt: new Date(), productId: 'test' })
    const create = vi.fn()
    const lock = vi.fn()
    mocks.transaction.mockImplementation(async callback => callback({
      $queryRaw: lock,
      shirtPromotion: { findUnique: vi.fn().mockResolvedValue({ ...promo, claimedCount: 15 }) },
      shirtClaim: { findUnique: vi.fn().mockResolvedValue(null), create },
    }))
    expect((await claimPost(req('POST', shipping))).status).toBe(409)
    expect(lock).toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })
  it('reserves stock and inserts the authenticated account claim in one transaction', async () => {
    const activePromo = { ...promo, openedAt: new Date(Date.now() - 1000) }
    const paid = { store: 'APP_STORE', transactionId: 'receipt-1', purchasedAt: new Date(), productId: 'test' }
    mocks.findPromo.mockResolvedValue(activePromo)
    mocks.verifyPurchase.mockResolvedValue(paid)
    const create = vi.fn().mockResolvedValue({ status: 'claimed', createdAt: new Date() })
    const update = vi.fn()
    mocks.transaction.mockImplementation(async callback => callback({
      $queryRaw: vi.fn(),
      shirtPromotion: { findUnique: vi.fn().mockResolvedValue(activePromo), update },
      shirtClaim: { findUnique: vi.fn().mockResolvedValue(null), create },
    }))
    expect((await claimPost(req('POST', shipping))).status).toBe(200)
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      userId: user.id, purchaseKey: 'APP_STORE:receipt-1', email: user.email,
    }) }))
    expect(update).toHaveBeenCalledWith({ where: { id: 'launch-shirt' }, data: { claimedCount: { increment: 1 } } })
  })
  it('protects admin reads and writes with existing MFA verification', async () => {
    expect((await adminGet()).status).toBe(403)
    expect((await adminPatch(req('PATCH', { action: 'promotion', enabled: true, capacity: 15 }))).status).toBe(403)
    expect(mocks.findClaims).not.toHaveBeenCalled()
    expect(mocks.transaction).not.toHaveBeenCalled()
  })
  it('allows administrator read access with verified MFA', async () => {
    mocks.isVerifiedAdmin.mockResolvedValue(true)
    expect((await adminGet()).status).toBe(200)
    expect(mocks.findClaims).toHaveBeenCalled()
  })
})

it('limits the temporary shirt grant to one account while active', async () => {
  try {
    for (const [grant, expected] of [
      ['other|' + (Date.now()+60000), 'not_eligible'],
      [user.id + '|1', 'not_eligible'],
      [user.id + '|' + (Date.now()+60000), 'eligible'],
    ]) {
      vi.stubEnv('SHIRT_TEST_GRANT', grant)
      expect((await (await claimGet()).json()).state).toBe(expected)
    }
    mocks.findPromo.mockResolvedValue({ ...promo, enabled: false })
    expect((await (await claimGet()).json()).state).toBe('not_eligible')
  } finally { vi.unstubAllEnvs() }
})
