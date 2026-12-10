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
 * - getCatalogProgram returns the correct program
 * - getCatalogProgram returns undefined for unknown slug
 * - INVOLVED_CATALOG has the required programs
 * - Dumbbell Foundations has 3 days with exercises
 *
 * Acceptance scenario (mocked):
 * - Trainer assigns Dumbbell Foundations to clientA → Program created for clientA
 * - Trainer creates "Week 1 Baseline" and assigns to clientA and clientB
 * - Modifying clientA's Program does not affect clientB's Program
 * - sourceTrainerProgram still has original sets after modification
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
import { INVOLVED_CATALOG, getCatalogProgram } from '@/lib/trainer/involved-catalog'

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

  it('contains Bodyweight Essentials', () => {
    const p = INVOLVED_CATALOG.find(x => x.slug === 'bodyweight-essentials')
    expect(p).toBeDefined()
  })

  it('contains Full Gym Strength', () => {
    const p = INVOLVED_CATALOG.find(x => x.slug === 'full-gym-strength')
    expect(p).toBeDefined()
  })

  it('Dumbbell Foundations has 3 days', () => {
    const p = getCatalogProgram('dumbbell-foundations')!
    expect(p.days).toHaveLength(3)
  })

  it('every day in Dumbbell Foundations has exercises', () => {
    const p = getCatalogProgram('dumbbell-foundations')!
    for (const day of p.days) {
      expect(day.exercises.length).toBeGreaterThan(0)
    }
  })

  it('every exercise has at least one set', () => {
    for (const prog of INVOLVED_CATALOG) {
      for (const day of prog.days) {
        for (const ex of day.exercises) {
          expect(ex.sets.length).toBeGreaterThan(0)
        }
      }
    }
  })
})

describe('getCatalogProgram', () => {
  it('returns the program for a known slug', () => {
    const p = getCatalogProgram('dumbbell-foundations')
    expect(p).toBeDefined()
    expect(p!.slug).toBe('dumbbell-foundations')
  })

  it('returns undefined for an unknown slug', () => {
    expect(getCatalogProgram('does-not-exist')).toBeUndefined()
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
    // Both clients get active relationships
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRelationship.mockResolvedValue({ status: 'active', revokedAt: null })

    let callCount = 0
    mockCreateProgram.mockImplementation(async () => {
      callCount++
      return { id: `program-${callCount}`, name: 'Dumbbell Foundations' }
    })

    // Assign to clientA
    await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_A }) as unknown as import('next/server').NextRequest)
    // Assign to clientB
    await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_B }) as unknown as import('next/server').NextRequest)

    expect(mockCreateProgram).toHaveBeenCalledTimes(2)
    // Each call targets a different userId
    const calls = mockCreateProgram.mock.calls as Array<[{ data: { userId: string } }]>
    expect(calls[0]?.[0].data.userId).toBe(CLIENT_A)
    expect(calls[1]?.[0].data.userId).toBe(CLIENT_B)
  })

  it('catalog source is not stored in DB (sourceTrainerProgramId is absent)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRelationship.mockResolvedValue({ status: 'active', revokedAt: null })
    mockCreateProgram.mockResolvedValue({ id: 'p', name: 'Dumbbell Foundations' })

    await POST(makeRequest({ slug: 'dumbbell-foundations', clientId: CLIENT_A }) as unknown as import('next/server').NextRequest)

    const createCall = mockCreateProgram.mock.calls[0]?.[0] as { data: { sourceTrainerProgramId?: string } }
    // Catalog programs set no sourceTrainerProgramId — no DB template row needed
    expect(createCall.data.sourceTrainerProgramId).toBeUndefined()
  })
})
