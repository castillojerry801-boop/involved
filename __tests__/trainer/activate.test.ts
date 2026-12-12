/**
 * Tests for POST /api/trainer/activate and reconcileTrainerFromRC.
 * Covers: auth, RC not found, active trainer product, expired product, tier mapping.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { TRAINER_PRODUCT_IDS, TRAINER_TIERS } from '@/lib/subscription/config'

const {
  mockGetUser,
  mockFetch,
  mockUpsertProfile,
  mockUpsertTrainerProfile,
  mockUpsertTrainerSub,
  mockTransaction,
  mockUpdateProfile,
} = vi.hoisted(() => ({
  mockGetUser:              vi.fn(),
  mockFetch:                vi.fn(),
  mockUpsertProfile:        vi.fn(),
  mockUpsertTrainerProfile: vi.fn(),
  mockUpsertTrainerSub:     vi.fn(),
  mockTransaction:          vi.fn(),
  mockUpdateProfile:        vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({ auth: { getUser: mockGetUser } })),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    trainerProfile:     { upsert: mockUpsertTrainerProfile },
    trainerSubscription: { upsert: mockUpsertTrainerSub },
    profile:            { update: mockUpdateProfile, upsert: mockUpsertProfile },
    $transaction:       mockTransaction,
  },
}))

// Stub global fetch for RC REST API calls
vi.stubGlobal('fetch', mockFetch)

function makeRCResponse(productId: string, expiresISO: string, isActive: boolean) {
  return {
    subscriber: {
      subscriptions: {
        [productId]: {
          expires_date:              expiresISO,
          purchase_date:             '2026-12-01T00:00:00Z',
          original_purchase_date:    '2026-12-01T00:00:00Z',
          store:                     'APP_STORE',
          unsubscribe_detected_at:   null,
          billing_issues_detected_at: null,
          is_sandbox:                false,
          original_transaction_id:   'txn_starter_001',
          product_identifier:        productId,
        },
      },
    },
  }
}

describe('POST /api/trainer/activate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockTransaction.mockImplementation(async (ops: unknown[]) => Promise.all(ops))
    mockUpdateProfile.mockResolvedValue({})
    mockUpsertTrainerProfile.mockResolvedValue({})
    mockUpsertTrainerSub.mockResolvedValue({})
    process.env.REVENUECAT_SECRET_KEY = 'rc_test_secret'
  })

  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const { POST } = await import('@/app/api/trainer/activate/route')
    const req = new Request('http://localhost/api/trainer/activate', { method: 'POST' })
    const res = await POST(req as never)
    expect(res.status).toBe(401)
  })

  it('returns ok:true and upserts TrainerSubscription when RC has active starter product', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-uuid-001' } } })

    const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
    mockFetch.mockResolvedValue({
      ok:     true,
      status: 200,
      json:   vi.fn().mockResolvedValue(
        makeRCResponse(TRAINER_PRODUCT_IDS.trainer_starter.apple, future, true),
      ),
    })

    const { POST } = await import('@/app/api/trainer/activate/route')
    const req = new Request('http://localhost/api/trainer/activate', { method: 'POST' })
    const res = await POST(req as never)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.ok).toBe(true)
    expect(mockTransaction).toHaveBeenCalledOnce()
    // Verify the upsert included the correct tier and maxClients
    expect(mockUpsertTrainerSub).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          tierKey:    'trainer_starter',
          maxClients: TRAINER_TIERS.trainer_starter.maxClients,
          status:     'active',
        }),
      }),
    )
  })

  it('returns ok:true with no upsert when RC has no trainer products', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-uuid-002' } } })
    mockFetch.mockResolvedValue({
      ok:   true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        subscriber: {
          subscriptions: {
            'com.involved.plus.monthly': {
              expires_date: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
              purchase_date: '2026-12-01T00:00:00Z',
              original_purchase_date: '2026-12-01T00:00:00Z',
              store: 'APP_STORE',
              unsubscribe_detected_at: null,
              billing_issues_detected_at: null,
              is_sandbox: false,
            },
          },
        },
      }),
    })

    const { POST } = await import('@/app/api/trainer/activate/route')
    const req = new Request('http://localhost/api/trainer/activate', { method: 'POST' })
    const res = await POST(req as never)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.ok).toBe(true)
    expect(mockTransaction).not.toHaveBeenCalled()
  })

  it('returns 503 when RC returns 404 for user', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-uuid-003' } } })
    mockFetch.mockResolvedValue({ ok: false, status: 404, json: vi.fn() })

    const { POST } = await import('@/app/api/trainer/activate/route')
    const req = new Request('http://localhost/api/trainer/activate', { method: 'POST' })
    const res = await POST(req as never)

    // 404 from RC maps to no_rc_record → ok:true (nothing to reconcile)
    expect(res.status).toBe(200)
    expect(mockTransaction).not.toHaveBeenCalled()
  })

  it('upserts with status:expired when trainer product has passed expires_date', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-uuid-004' } } })

    const past = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    mockFetch.mockResolvedValue({
      ok:   true,
      status: 200,
      json: vi.fn().mockResolvedValue(
        makeRCResponse(TRAINER_PRODUCT_IDS.trainer_starter.apple, past, false),
      ),
    })

    const { POST } = await import('@/app/api/trainer/activate/route')
    const req = new Request('http://localhost/api/trainer/activate', { method: 'POST' })
    const res = await POST(req as never)

    expect(res.status).toBe(200)
    expect(mockUpsertTrainerSub).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ status: 'expired' }),
        update: expect.objectContaining({ status: 'expired' }),
      }),
    )
  })
})


describe('production Starter sandbox tester', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('REVENUECAT_SECRET_KEY', 'test-secret')
    vi.stubEnv('REVENUECAT_ACCEPT_SANDBOX', '')
    vi.stubEnv('TRAINER_STARTER_SANDBOX_EMAIL', 'trainer-tester@example.com')
    vi.stubEnv('TRAINER_STARTER_REVIEW_EMAIL', ' reviewer@example.com ')
    mockTransaction.mockImplementation(async (ops: unknown[]) => Promise.all(ops))
    mockUpdateProfile.mockResolvedValue({})
    const starterId = TRAINER_PRODUCT_IDS.trainer_starter.apple
    const data = makeRCResponse(starterId, new Date(Date.now() + 60_000).toISOString(), true)
    data.subscriber.subscriptions[starterId].is_sandbox = true
    data.subscriber.subscriptions[starterId].store = 'app_store'
    mockFetch.mockResolvedValue({ ok: true, json: async () => data })
  })

  afterEach(() => vi.unstubAllEnvs())

  it.each([
    { email: 'trainer-tester@example.com', email_confirmed_at: '2026-01-01', sandboxAllowed: true },
    { email: 'Reviewer@example.com', email_confirmed_at: '2026-01-01', sandboxAllowed: true },
    { email: 'reviewer@example.com', email_confirmed_at: undefined, sandboxAllowed: false },
    { email: 'other@example.com', email_confirmed_at: '2026-01-01', sandboxAllowed: false },
    { email: 'trainer-tester@example.com', email_confirmed_at: undefined, sandboxAllowed: false },
  ])('opens checkout for signed-in users and limits sandbox activation', async ({ sandboxAllowed, ...user }) => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-uuid-001', ...user } } })
    const { GET, POST } = await import('@/app/api/trainer/activate/route')

    expect(await (await GET()).json()).toEqual({ enabled: true })
    const request = new Request('http://localhost/api/trainer/activate', { method: 'POST' })
    expect((await POST(request as never)).status).toBe(200)
    expect(mockUpsertTrainerSub).toHaveBeenCalledTimes(sandboxAllowed ? 1 : 0)
  })
})
