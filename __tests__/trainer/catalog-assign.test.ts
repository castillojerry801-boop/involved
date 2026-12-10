/**
 * Trainer catalog assignment tests.
 *
 * Covers POST /api/trainer/programs/catalog/assign:
 * - 401 when unauthenticated
 * - 403 when user is not a trainer
 * - 400 when slug or clientId is missing
 * - 404 when slug does not exist in catalog
 * - 403 when no active trainer-client relationship
 * - 201 with deep-copied Program on success
 *
 * Also covers catalog helpers:
 * - getCatalogSummary returns the correct program
 * - getCatalogSummary returns undefined for unknown slug
 * - INVOLVED_CATALOG has the required programs (Dumbbell Foundations, etc.)
 * - catalogToProgramCreateDays resolves exercises for Dumbbell Foundations
 *
 * Acceptance scenario (mocked):
 * - Trainer assigns Dumbbell Foundations to clientA → Program created for clientA
 * - Trainer assigns Dumbbell Foundations to clientB → separate Program, independent userId
 * - sourceTrainerProgramId is absent for catalog assignments (no DB template needed)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const { mockGetUser, mockFindRelationship, mockCreateProgram } = vi.hoisted(() => ({
  mockGetUser:          vi.fn(),
  mockFindRelationship: vi.fn(),
  mockCreateProgram:    vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({
    auth: { getUser: mockGetUser },
  })),
}))

vi.mock('@/lib/subscription/entitlements', () => ({
  getUserEntitlement: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    trainerClientRelationship: { findUnique: mockFindRelationship },
    program:                   { create: mockCreateProgram },
  },
}))

import { POST } from '@/app/api/trainer/programs/catalog/assign/route'
import { getUserEntitlement } from '@/lib/subscription/entitlements'
import {
  INVOLVED_CATALOG,
  getCatalogSummary,
  catalogToProgramCreateDays,
} from '@/lib/trainer/involved-catalog'

const TRAINER_ID = 'trainer-uuid'
const CLIENT_A   = 'client-a-uuid'
const CLIENT_B   = 'client-b-uuid'

function makeRequest(body: unknown) {
  return new Request('http://localhost/api/trainer/programs/catalog/assign', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

// ─── Catalog helpers ──────────────────────────────────────────────────────────

describe('INVOLVED_CATALOG', () => {
  it('contains Dumbbell Foundations', () => {
    const p = INVOLVED_CATALOG.find(x => x.slug === 'dumbbell-foundations')
    expect(p).toBeDefined()
    expect(p!.name).toBe('Dumbbell Foundations')
  })

  it('contains Home Strength', () => {
    const p = INVOLVED_CATALOG.find(x => x.slug === 'home-strength')
    expect(p).toBeDefined()
  })

  it('contains Gym Strength & Muscle', () => {
    const p = INVOLVED_CATALOG.find(x => x.slug === 'gym-strength-and-muscle')
    expect(p).toBeDefined()
  })

  it('has at least 4 programs', () => {
    expect(INVOLVED_CATALOG.length).toBeGreaterThanOrEqual(4)
  })
})

describe('getCatalogSummary', () => {
  it('returns the program for a known slug', () => {
    const p = getCatalogSummary('dumbbell-foundations')
    expect(p).toBeDefined()
    expect(p!.slug).toBe('dumbbell-foundations')
    expect(p!.name).toBe('Dumbbell Foundations')
    expect(p!.sessionsPerWeek).toBeGreaterThan(0)
  })

  it('returns undefined for an unknown slug', () => {
    expect(getCatalogSummary('does-not-exist')).toBeUndefined()
  })

  it('summary has all required fields', () => {
    const p = getCatalogSummary('dumbbell-foundations')!
    expect(typeof p.name).toBe('string')
    expect(typeof p.summary).toBe('string')
    expect(typeof p.category).toBe('string')
    expect(typeof p.sessionsPerWeek).toBe('number')
  })
})

describe('catalogToProgramCreateDays', () => {
  it('returns null for unknown slug', () => {
    expect(catalogToProgramCreateDays('does-not-exist')).toBeNull()
  })

  it('Dumbbell Foundations resolves to 3 days', () => {
    const days = catalogToProgramCreateDays('dumbbell-foundations')
    expect(days).not.toBeNull()
    expect(days!.length).toBe(3)
  })

  it('every day has exercises with sets', () => {
    const days = catalogToProgramCreateDays('dumbbell-foundations')!
    for (const day of days) {
      expect(day.exercises.create.length).toBeGreaterThan(0)
      for (const ex of day.exercises.create) {
        expect(ex.sets.create.length).toBeGreaterThan(0)
      }
    }
  })
})

// ─── POST /api/trainer/programs/catalog/assign ────────────────────────────────

describe('POST /api/trainer/programs/catalog/assign', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_A }) as unknown as import('next/server').NextRequest)
    expect(res.status).toBe(401)
  })

  it('returns 403 when not a trainer', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: false } as never)
    const res = await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_A }) as unknown as import('next/server').NextRequest)
    expect(res.status).toBe(403)
  })

  it('returns 400 when slug is missing', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    const res = await POST(makeRequest({ clientId: CLIENT_A }) as unknown as import('next/server').NextRequest)
    expect(res.status).toBe(400)
  })

  it('returns 400 when clientId is missing', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    const res = await POST(makeRequest({ slug: 'dumbbell-foundations' }) as unknown as import('next/server').NextRequest)
    expect(res.status).toBe(400)
  })

  it('returns 404 when catalog slug does not exist', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    const res = await POST(makeRequest({ slug: 'nonexistent-slug', clientId: CLIENT_A }) as unknown as import('next/server').NextRequest)
    expect(res.status).toBe(404)
  })

  it('returns 403 when trainer-client relationship is inactive', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRelationship.mockResolvedValue({ status: 'revoked', revokedAt: new Date() })
    const res = await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_A }) as unknown as import('next/server').NextRequest)
    expect(res.status).toBe(403)
  })

  it('returns 403 when trainer-client relationship does not exist', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRelationship.mockResolvedValue(null)
    const res = await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_A }) as unknown as import('next/server').NextRequest)
    expect(res.status).toBe(403)
  })

  it('creates Program with correct structure on success', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRelationship.mockResolvedValue({ status: 'active', revokedAt: null })
    const mockProgram = { id: 'new-program-id', name: 'Dumbbell Foundations', userId: CLIENT_A }
    mockCreateProgram.mockResolvedValue(mockProgram)

    const res = await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_A }) as unknown as import('next/server').NextRequest)
    expect(res.status).toBe(201)
    const body = await res.json() as { program: typeof mockProgram }
    expect(body.program.id).toBe('new-program-id')
  })

  it('passes trainerCreatedById when creating program', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRelationship.mockResolvedValue({ status: 'active', revokedAt: null })
    mockCreateProgram.mockResolvedValue({ id: 'p', name: 'Dumbbell Foundations' })

    await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_A }) as unknown as import('next/server').NextRequest)

    const createCall = mockCreateProgram.mock.calls[0]?.[0] as { data: { trainerCreatedById: string; userId: string } }
    expect(createCall.data.trainerCreatedById).toBe(TRAINER_ID)
    expect(createCall.data.userId).toBe(CLIENT_A)
  })

  it('respects custom name override', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRelationship.mockResolvedValue({ status: 'active', revokedAt: null })
    mockCreateProgram.mockResolvedValue({ id: 'p', name: 'My Custom Name' })

    await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_A, name: 'My Custom Name' }) as unknown as import('next/server').NextRequest)

    const createCall = mockCreateProgram.mock.calls[0]?.[0] as { data: { name: string } }
    expect(createCall.data.name).toBe('My Custom Name')
  })
})

// ─── Independence acceptance scenario ─────────────────────────────────────────

describe('client plan independence (acceptance scenario)', () => {
  it('Dumbbell Foundations → clientA and clientB get independent programs', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRelationship.mockResolvedValue({ status: 'active', revokedAt: null })

    let callCount = 0
    mockCreateProgram.mockImplementation(async () => {
      callCount++
      return { id: `program-${callCount}`, name: 'Dumbbell Foundations' }
    })

    // Assign to clientA then clientB
    await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_A }) as unknown as import('next/server').NextRequest)
    await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_B }) as unknown as import('next/server').NextRequest)

    expect(mockCreateProgram).toHaveBeenCalledTimes(2)
    const calls = mockCreateProgram.mock.calls as Array<[{ data: { userId: string } }]>
    expect(calls[0]?.[0].data.userId).toBe(CLIENT_A)
    expect(calls[1]?.[0].data.userId).toBe(CLIENT_B)
  })

  it('catalog source is not stored in DB (sourceTrainerProgramId absent)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRelationship.mockResolvedValue({ status: 'active', revokedAt: null })
    mockCreateProgram.mockResolvedValue({ id: 'p', name: 'Dumbbell Foundations' })

    await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_A }) as unknown as import('next/server').NextRequest)

    const createCall = mockCreateProgram.mock.calls[0]?.[0] as { data: { sourceTrainerProgramId?: string } }
    expect(createCall.data.sourceTrainerProgramId).toBeUndefined()
  })

  it('prisma.create is called with nested days (deep copy)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRelationship.mockResolvedValue({ status: 'active', revokedAt: null })
    mockCreateProgram.mockResolvedValue({ id: 'p', name: 'Dumbbell Foundations' })

    await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_A }) as unknown as import('next/server').NextRequest)

    const createCall = mockCreateProgram.mock.calls[0]?.[0] as {
      data: { days: { create: Array<{ exercises: { create: unknown[] } }> } }
    }
    // Dumbbell Foundations has 3 schedule days → 3 day rows
    expect(createCall.data.days.create.length).toBe(3)
    // Each day has exercises
    for (const day of createCall.data.days.create) {
      expect(day.exercises.create.length).toBeGreaterThan(0)
    }
  })
})
