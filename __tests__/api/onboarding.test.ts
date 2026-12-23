import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ── Supabase auth mock ────────────────────────────────────────────────────────

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))

// ── Prisma mock ───────────────────────────────────────────────────────────────
// vi.mock is hoisted before variable declarations, so fns must be created inside
// the factory. Retrieve them via the imported prisma after the mock is set up.
//
// POST uses prisma.$transaction(async (tx) => { ... }) — the transaction mock
// executes the callback with a mock tx object (txOps) that exposes the same
// vi.fn() references we can assert on below.
//
// GET uses prisma.profile.findUnique directly (outside any transaction).

vi.mock('@/lib/prisma', () => {
  const txOps = {
    profile:          { upsert: vi.fn(), updateMany: vi.fn() },
    goal:             { create: vi.fn() },
    weeklyTarget:     { upsert: vi.fn() },
    equipmentProfile: { create: vi.fn() },
  }
  return {
    prisma: {
      // Expose txOps via a non-standard key so tests can reach the inner mocks.
      _txOps:       txOps,
      $transaction: vi.fn(async (fn: (tx: typeof txOps) => Promise<void>) => fn(txOps)),
      profile:      { findUnique: vi.fn() },
    },
  }
})

import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { POST, GET } from '@/app/api/onboarding/route'

const mockCreateClient = createClient as ReturnType<typeof vi.fn>
const mockTransaction   = prisma.$transaction as ReturnType<typeof vi.fn>

// Inner tx operation mocks — retrieved from the factory-exposed _txOps key.
const txOps             = (prisma as unknown as { _txOps: {
  profile:          { upsert: ReturnType<typeof vi.fn>; updateMany: ReturnType<typeof vi.fn> }
  goal:             { create: ReturnType<typeof vi.fn> }
  weeklyTarget:     { upsert: ReturnType<typeof vi.fn> }
  equipmentProfile: { create: ReturnType<typeof vi.fn> }
} })._txOps

const mockProfileUpsert      = txOps.profile.upsert
const mockGoalCreate         = txOps.goal.create
const mockWeeklyTargetUpsert = txOps.weeklyTarget.upsert
const mockEquipmentCreate    = txOps.equipmentProfile.create
const mockProfileFindUnique  = prisma.profile.findUnique as ReturnType<typeof vi.fn>

function mockAuth(userId: string | null) {
  mockCreateClient.mockResolvedValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: userId ? { id: userId } : null },
      }),
    },
  } as never)
}

function makePost(body: unknown) {
  return new NextRequest('http://localhost/api/onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const VALID_BODY = {
  displayName:    'Test User',
  fitnessLevel:   'beginner',
  goalType:       'strength',
  goalTitle:      'Get stronger',
  equipment:      [],
  weeklyWorkouts: 3,
}

beforeEach(() => {
  vi.clearAllMocks()

  // Restore default: transaction executes its callback with txOps.
  mockTransaction.mockImplementation(async (fn: (tx: typeof txOps) => Promise<void>) => fn(txOps))

  mockProfileUpsert.mockResolvedValue({ id: 'user-1' })
  mockGoalCreate.mockResolvedValue({ id: 'goal-1' })
  mockWeeklyTargetUpsert.mockResolvedValue({ id: 'wt-1' })
  mockEquipmentCreate.mockResolvedValue({ id: 'eq-1' })
  mockProfileFindUnique.mockResolvedValue(null)
})

// ── Auth guard ────────────────────────────────────────────────────────────────

describe('POST /api/onboarding — auth', () => {
  it('returns 401 when user is not authenticated', async () => {
    mockAuth(null)
    const res = await POST(makePost(VALID_BODY))
    expect(res.status).toBe(401)
  })
})

// ── Input validation ──────────────────────────────────────────────────────────

describe('POST /api/onboarding — validation', () => {
  beforeEach(() => mockAuth('user-1'))

  it('returns 400 when displayName is missing', async () => {
    const res = await POST(makePost({ ...VALID_BODY, displayName: '' }))
    expect(res.status).toBe(400)
  })

  it('returns 400 when fitnessLevel is invalid', async () => {
    const res = await POST(makePost({ ...VALID_BODY, fitnessLevel: 'elite' }))
    expect(res.status).toBe(400)
  })

  it('returns 400 when goalTitle is missing', async () => {
    const res = await POST(makePost({ ...VALID_BODY, goalTitle: '' }))
    expect(res.status).toBe(400)
  })
})

// ── Core regression: sequential write order ───────────────────────────────────
//
// Root cause of the P2003 loop: profile.upsert and goal.create were inside the
// same Promise.all. When no profiles row existed, goal.create's FK check ran
// against a separate DB connection before profile.upsert committed → P2003.
//
// Fix: profile.upsert is now awaited sequentially before the Promise.all that
// writes goal and weekly_target — and all three writes are wrapped in a single
// $transaction so any failure rolls back the profile commit.

describe('POST /api/onboarding — write ordering (P2003 regression)', () => {
  it('calls profile.upsert before goal.create when user has no profile', async () => {
    mockAuth('user-new')
    const callOrder: string[] = []

    mockProfileUpsert.mockImplementation(async () => {
      callOrder.push('profile.upsert')
      return { id: 'user-new' }
    })
    mockGoalCreate.mockImplementation(async () => {
      callOrder.push('goal.create')
      return { id: 'goal-new' }
    })
    mockWeeklyTargetUpsert.mockImplementation(async () => {
      callOrder.push('weeklyTarget.upsert')
      return { id: 'wt-new' }
    })

    const res = await POST(makePost(VALID_BODY))
    expect(res.status).toBe(200)

    // profile.upsert must be first — its commit must precede FK-dependent writes
    expect(callOrder[0]).toBe('profile.upsert')
    expect(callOrder.indexOf('profile.upsert')).toBeLessThan(callOrder.indexOf('goal.create'))
    expect(callOrder.indexOf('profile.upsert')).toBeLessThan(callOrder.indexOf('weeklyTarget.upsert'))
  })

  it('still creates profile and goal when profile already exists (update path)', async () => {
    mockAuth('user-existing')
    const res = await POST(makePost(VALID_BODY))
    expect(res.status).toBe(200)
    expect(mockProfileUpsert).toHaveBeenCalledOnce()
    expect(mockGoalCreate).toHaveBeenCalledOnce()
    expect(mockWeeklyTargetUpsert).toHaveBeenCalledOnce()
  })

  it('upserts profile with correct data from request body', async () => {
    mockAuth('user-abc')
    const body = { ...VALID_BODY, displayName: 'Alice', fitnessLevel: 'advanced', weightKg: 65, heightCm: 170 }
    const res = await POST(makePost(body))
    expect(res.status).toBe(200)
    expect(mockProfileUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where:  { id: 'user-abc' },
        create: expect.objectContaining({ id: 'user-abc', displayName: 'Alice', fitnessLevel: 'advanced', weightKg: 65, heightCm: 170 }),
      })
    )
  })

  it('creates goal with userId, type, title, and active status', async () => {
    mockAuth('user-abc')
    const body = { ...VALID_BODY, goalType: 'endurance', goalTitle: 'Run a marathon' }
    const res = await POST(makePost(body))
    expect(res.status).toBe(200)
    expect(mockGoalCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: 'user-abc', type: 'endurance', title: 'Run a marathon', status: 'active' }),
      })
    )
  })

  it('upserts weekly target with clamped weeklyWorkouts (10 → 7)', async () => {
    mockAuth('user-abc')
    const res = await POST(makePost({ ...VALID_BODY, weeklyWorkouts: 10 }))
    expect(res.status).toBe(200)
    expect(mockWeeklyTargetUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ targetValue: 7 }),
        update: expect.objectContaining({ targetValue: 7 }),
      })
    )
  })

  it('falls back to custom goalType for unknown values', async () => {
    mockAuth('user-abc')
    const res = await POST(makePost({ ...VALID_BODY, goalType: 'unknown_type' }))
    expect(res.status).toBe(200)
    expect(mockGoalCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: 'custom' }) })
    )
  })

  it('skips equipment profile creation when equipment array is empty', async () => {
    mockAuth('user-abc')
    await POST(makePost({ ...VALID_BODY, equipment: [] }))
    expect(mockEquipmentCreate).not.toHaveBeenCalled()
  })

  it('creates equipment profile when equipment is provided', async () => {
    mockAuth('user-abc')
    const res = await POST(makePost({ ...VALID_BODY, equipment: ['barbell', 'dumbbell'] }))
    expect(res.status).toBe(200)
    expect(mockEquipmentCreate).toHaveBeenCalledOnce()
  })

  it('does not include sortOrder in equipment items create data', async () => {
    mockAuth('user-abc')
    await POST(makePost({ ...VALID_BODY, equipment: ['barbell'] }))
    const createCall = mockEquipmentCreate.mock.calls[0][0] as {
      data: { items: { create: Array<Record<string, unknown>> } }
    }
    const item = createCall.data.items.create[0]
    expect(item).not.toHaveProperty('sortOrder')
    expect(item).toHaveProperty('equipment', 'barbell')
  })
})

// ── Atomicity: transaction roll-back regression ────────────────────────────────
//
// Root cause of the broken-state bug: profile.upsert committed before subsequent
// writes ran, leaving fitnessLevel set even when goal/equipment writes failed.
// On next app load, today/page.tsx saw fitnessLevel and routed to Today instead
// of back to onboarding.
//
// Fix: all writes now run inside prisma.$transaction. If any write throws, the
// entire transaction rolls back — the profile is never committed in isolation.

describe('POST /api/onboarding — atomicity (broken-state regression)', () => {
  it('returns 500 JSON when goal.create throws', async () => {
    mockAuth('user-1')
    mockGoalCreate.mockRejectedValue(new Error('DB constraint'))
    // The transaction mock re-throws when the callback throws.
    mockTransaction.mockImplementation(async (fn: (tx: typeof txOps) => Promise<void>) => fn(txOps))

    const res = await POST(makePost(VALID_BODY))
    expect(res.status).toBe(500)
    const body = await res.json() as { error: string }
    expect(body.error).toBeTruthy()
  })

  it('returns 500 JSON when weeklyTarget.upsert throws', async () => {
    mockAuth('user-1')
    mockWeeklyTargetUpsert.mockRejectedValue(new Error('unique violation'))

    const res = await POST(makePost(VALID_BODY))
    expect(res.status).toBe(500)
    const body = await res.json() as { error: string }
    expect(body.error).toBeTruthy()
  })

  it('returns 500 JSON when equipmentProfile.create throws', async () => {
    mockAuth('user-1')
    mockEquipmentCreate.mockRejectedValue(new Error('DB error'))

    const res = await POST(makePost({ ...VALID_BODY, equipment: ['barbell'] }))
    expect(res.status).toBe(500)
    const body = await res.json() as { error: string }
    expect(body.error).toBeTruthy()
  })

  it('wraps all writes in a single $transaction call', async () => {
    mockAuth('user-abc')
    await POST(makePost(VALID_BODY))
    expect(mockTransaction).toHaveBeenCalledOnce()
  })
})

// ── GET /api/onboarding ───────────────────────────────────────────────────────

describe('GET /api/onboarding', () => {
  it('returns 401 when unauthenticated', async () => {
    mockAuth(null)
    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('returns complete:true when profile has fitnessLevel', async () => {
    mockAuth('user-1')
    mockProfileFindUnique.mockResolvedValue({ fitnessLevel: 'beginner', displayName: 'Alice' })
    const res = await GET()
    const body = await res.json() as { complete: boolean }
    expect(body.complete).toBe(true)
  })

  it('returns complete:false when profile has no fitnessLevel', async () => {
    mockAuth('user-1')
    mockProfileFindUnique.mockResolvedValue({ fitnessLevel: null, displayName: null })
    const res = await GET()
    const body = await res.json() as { complete: boolean }
    expect(body.complete).toBe(false)
  })

  it('returns complete:false when profile does not exist', async () => {
    mockAuth('user-1')
    mockProfileFindUnique.mockResolvedValue(null)
    const res = await GET()
    const body = await res.json() as { complete: boolean }
    expect(body.complete).toBe(false)
  })
})

describe('Apple onboarding', () => {
  function signIn(app_metadata: object, user_metadata: object = {}) {
    const user = { id: 'apple-user', email: 'opaque@privaterelay.appleid.com', app_metadata, user_metadata }
    mockCreateClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user } }) } })
  }

  it('allows a missing name and never derives one from a relay email', async () => {
    signIn({ provider: 'apple' })
    expect((await POST(makePost({ ...VALID_BODY, displayName: undefined }))).status).toBe(200)
    const write = mockProfileUpsert.mock.calls[0][0]
    expect(write.create.displayName).toBeNull()
    expect(write.update).not.toHaveProperty('displayName')
    expect(txOps.profile.updateMany).not.toHaveBeenCalled()
  })

  it('fills only blank names and preserves existing custom names for linked accounts', async () => {
    signIn({ provider: 'email', providers: ['email', 'apple'] }, { full_name: ' Alex ' })
    expect((await POST(makePost({ ...VALID_BODY, displayName: '' }))).status).toBe(200)
    const write = mockProfileUpsert.mock.calls[0][0]
    expect(write.create.displayName).toBe('Alex')
    expect(write.update).not.toHaveProperty('displayName')
    expect(txOps.profile.updateMany).toHaveBeenCalledWith({
      where: { id: 'apple-user', OR: [{ displayName: null }, { displayName: '' }] },
      data: { displayName: 'Alex' },
    })
  })

  it.each(['google', 'email'])('retains %s validation regardless of user metadata', async provider => {
    signIn({ provider }, { provider: 'apple' })
    expect((await POST(makePost({ ...VALID_BODY, displayName: '' }))).status).toBe(400)
  })
})
