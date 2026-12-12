/**
 * Body measurement logging tests
 *
 * GET /api/training/measurements — 401, 200 returns entries + baseline null when no intake
 * POST /api/training/measurements — 401, 400 missing fields, 400 negative, 400 invalid date, 201 creates
 * GET /api/trainer/clients/[clientId]/measurements — 401, 403 sharing disabled, 403 unrelated, 200
 * POST /api/trainer/clients/[clientId]/measurements — 403 trainerCanLog false, 201 creates
 * PATCH /api/training/measurements/sharing — 401, 403 trainer-caller, 200 updates, cascade off, 400 invalid combo
 * GET /api/training/measurements/sharing — 200 defaults false/false when no consent row
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const {
  mockGetUser,
  mockFindFirstRel,
  mockFindUniqueRel,
  mockFindUniqueIntake,
  mockFindManyEntries,
  mockCreateEntry,
  mockFindUniqueTrainerProfile,
  mockAssertTrainerClientAccess,
  mockUpsertConsent,
  mockDeleteManyConsent,
} = vi.hoisted(() => ({
  mockGetUser:                   vi.fn(),
  mockFindFirstRel:              vi.fn(),
  mockFindUniqueRel:             vi.fn(),
  mockFindUniqueIntake:          vi.fn(),
  mockFindManyEntries:           vi.fn(),
  mockCreateEntry:               vi.fn(),
  mockFindUniqueTrainerProfile:  vi.fn(),
  mockAssertTrainerClientAccess: vi.fn(),
  mockUpsertConsent:             vi.fn(),
  mockDeleteManyConsent:         vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({ auth: { getUser: mockGetUser } })),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    trainerClientRelationship: {
      findFirst:  mockFindFirstRel,
      findUnique: mockFindUniqueRel,
    },
    trainerClientIntake: {
      findUnique: mockFindUniqueIntake,
    },
    bodyMeasurementEntry: {
      findMany: mockFindManyEntries,
      create:   mockCreateEntry,
    },
    trainerProfile: {
      findUnique: mockFindUniqueTrainerProfile,
    },
    trainerMeasurementConsent: {
      upsert:     mockUpsertConsent,
      deleteMany: mockDeleteManyConsent,
    },
  },
}))

vi.mock('@/lib/subscription/entitlements', () => ({
  assertTrainerClientAccess: mockAssertTrainerClientAccess,
}))

import { GET as clientGET, POST as clientPOST } from '@/app/api/training/measurements/route'
import { GET as trainerGET, POST as trainerPOST } from '@/app/api/trainer/clients/[clientId]/measurements/route'
import { GET as sharingGET, PATCH as sharingPATCH } from '@/app/api/training/measurements/sharing/route'

// ── Fixtures ──────────────────────────────────────────────────────────────────

const TRAINER_ID = 'trainer-uuid'
const CLIENT_ID  = 'client-uuid'
const REL_ID     = 'rel-uuid'

const ACTIVE_REL = { id: REL_ID, trainerId: TRAINER_ID }
const REL_WITH_CONSENT = {
  id: REL_ID,
  measurementConsent: { measurementSharing: true,  trainerCanLog: true  },
}
const REL_NO_CONSENT = {
  id: REL_ID,
  measurementConsent: { measurementSharing: false, trainerCanLog: false },
}

// For sharing endpoint (includes clientId for trainer-403 check)
const SHARING_REL_CLIENT = {
  id: REL_ID, clientId: CLIENT_ID,
  measurementConsent: { measurementSharing: false, trainerCanLog: false },
}
const SHARING_REL_TRAINER = {
  id: REL_ID, clientId: CLIENT_ID,  // clientId is NOT the caller (TRAINER_ID)
  measurementConsent: null,
}

const SAMPLE_ENTRY = {
  id: 'entry-uuid',
  userId: CLIENT_ID,
  loggedByUserId: CLIENT_ID,
  date: new Date('2026-12-11'),
  weightKg: 90.0,
  chestCm: null,
  waistCm: null,
  hipsCm: null,
  loggedByUser: { id: CLIENT_ID, displayName: 'Carl' },
}

function makeParams(clientId: string) {
  return { params: Promise.resolve({ clientId }) }
}

function makeReq(body?: object, path = 'http://localhost/api') {
  return new NextRequest(path, body ? { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : undefined)
}

function makePatch(body: object) {
  return new NextRequest('http://localhost/api', { method: 'PATCH', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })
}

beforeEach(() => {
  vi.clearAllMocks()
  mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
  mockFindFirstRel.mockResolvedValue(ACTIVE_REL)
  mockFindManyEntries.mockResolvedValue([])
  mockFindUniqueIntake.mockResolvedValue(null)
  mockFindUniqueTrainerProfile.mockResolvedValue(null)
  mockAssertTrainerClientAccess.mockResolvedValue(undefined)
  mockUpsertConsent.mockResolvedValue({})
})

// ── Client GET ────────────────────────────────────────────────────────────────

describe('GET /api/training/measurements', () => {
  it('401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } })
    const res = await clientGET(makeReq())
    expect(res.status).toBe(401)
  })

  it('200 returns empty entries and null baseline when no intake', async () => {
    mockFindUniqueRel.mockResolvedValueOnce({ id: REL_ID, measurementConsent: { measurementSharing: false, trainerCanLog: false } })
    const res = await clientGET(makeReq())
    expect(res.status).toBe(200)
    const body = await res.json() as { entries: unknown[]; baseline: null }
    expect(body.entries).toEqual([])
    expect(body.baseline).toBeNull()
  })

  it('200 returns entries sorted desc', async () => {
    mockFindManyEntries.mockResolvedValueOnce([SAMPLE_ENTRY])
    mockFindUniqueRel.mockResolvedValueOnce({ id: REL_ID, measurementConsent: { measurementSharing: true, trainerCanLog: false } })
    const res = await clientGET(makeReq())
    expect(res.status).toBe(200)
    const body = await res.json() as { entries: unknown[] }
    expect(body.entries).toHaveLength(1)
  })
})

// ── Client POST ───────────────────────────────────────────────────────────────

describe('POST /api/training/measurements', () => {
  it('401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } })
    const res = await clientPOST(makeReq({ date: '2026-12-11', weightKg: 90 }))
    expect(res.status).toBe(401)
  })

  it('400 when all measurement fields missing', async () => {
    const res = await clientPOST(makeReq({ date: '2026-12-11' }))
    expect(res.status).toBe(400)
  })

  it('400 when value is negative', async () => {
    const res = await clientPOST(makeReq({ date: '2026-12-11', weightKg: -5 }))
    expect(res.status).toBe(400)
  })

  it('400 when date is invalid (month 13)', async () => {
    const res = await clientPOST(makeReq({ date: '2026-13-01', weightKg: 90 }))
    expect(res.status).toBe(400)
  })

  it('400 when date is invalid (Feb 30)', async () => {
    const res = await clientPOST(makeReq({ date: '2026-02-30', weightKg: 90 }))
    expect(res.status).toBe(400)
  })

  it('201 creates entry with loggedByUserId = client', async () => {
    mockCreateEntry.mockResolvedValueOnce(SAMPLE_ENTRY)
    const res = await clientPOST(makeReq({ date: '2026-12-11', weightKg: 90 }))
    expect(res.status).toBe(201)
    expect(mockCreateEntry).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ loggedByUserId: CLIENT_ID, userId: CLIENT_ID }),
    }))
  })
})

// ── Trainer GET ───────────────────────────────────────────────────────────────

describe('GET /api/trainer/clients/[clientId]/measurements', () => {
  it('401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } })
    const res = await trainerGET(makeReq(), makeParams(CLIENT_ID))
    expect(res.status).toBe(401)
  })

  it('403 when sharing disabled', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: TRAINER_ID } } })
    mockFindUniqueRel.mockResolvedValueOnce(REL_NO_CONSENT)
    const res = await trainerGET(makeReq(), makeParams(CLIENT_ID))
    expect(res.status).toBe(403)
    const body = await res.json() as { sharingDisabled: boolean }
    expect(body.sharingDisabled).toBe(true)
  })

  it('403 when unrelated trainer (assertTrainerClientAccess throws)', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'other-trainer' } } })
    mockAssertTrainerClientAccess.mockRejectedValueOnce(new Error('Forbidden'))
    const res = await trainerGET(makeReq(), makeParams(CLIENT_ID))
    expect(res.status).toBe(403)
  })

  it('200 returns entries and baseline when sharing enabled', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: TRAINER_ID } } })
    mockFindUniqueRel.mockResolvedValueOnce(REL_WITH_CONSENT)
    mockFindManyEntries.mockResolvedValueOnce([SAMPLE_ENTRY])
    mockFindUniqueIntake.mockResolvedValueOnce(null)
    const res = await trainerGET(makeReq(), makeParams(CLIENT_ID))
    expect(res.status).toBe(200)
    const body = await res.json() as { entries: unknown[] }
    expect(body.entries).toHaveLength(1)
  })
})

// ── Trainer POST ──────────────────────────────────────────────────────────────

describe('POST /api/trainer/clients/[clientId]/measurements', () => {
  it('403 when trainerCanLog is false', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: TRAINER_ID } } })
    mockFindUniqueRel.mockResolvedValueOnce({ id: REL_ID, measurementConsent: { measurementSharing: true, trainerCanLog: false } })
    const res = await trainerPOST(makeReq({ date: '2026-12-11', waistCm: 80 }), makeParams(CLIENT_ID))
    expect(res.status).toBe(403)
  })

  it('201 creates entry with loggedByUserId = trainer', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: TRAINER_ID } } })
    mockFindUniqueRel.mockResolvedValueOnce(REL_WITH_CONSENT)
    mockCreateEntry.mockResolvedValueOnce({ ...SAMPLE_ENTRY, loggedByUserId: TRAINER_ID, waistCm: 80, loggedByUser: { id: TRAINER_ID, displayName: 'Jerry' } })
    const res = await trainerPOST(makeReq({ date: '2026-12-11', waistCm: 80 }), makeParams(CLIENT_ID))
    expect(res.status).toBe(201)
    expect(mockCreateEntry).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ loggedByUserId: TRAINER_ID, userId: CLIENT_ID }),
    }))
  })
})

// ── Sharing PATCH ─────────────────────────────────────────────────────────────

describe('PATCH /api/training/measurements/sharing', () => {
  it('401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } })
    const res = await sharingPATCH(makePatch({ measurementSharing: true }))
    expect(res.status).toBe(401)
  })

  it('403 when caller is the trainer (not the client)', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: TRAINER_ID } } })
    // findFirst returns a rel where clientId = CLIENT_ID, so TRAINER_ID !== clientId
    mockFindFirstRel.mockResolvedValueOnce(SHARING_REL_TRAINER)
    const res = await sharingPATCH(makePatch({ measurementSharing: true }))
    expect(res.status).toBe(403)
  })

  it('200 updates sharing flags via upsert', async () => {
    mockFindFirstRel.mockResolvedValueOnce({ ...SHARING_REL_CLIENT, measurementConsent: null })
    const res = await sharingPATCH(makePatch({ measurementSharing: true }))
    expect(res.status).toBe(200)
    expect(mockUpsertConsent).toHaveBeenCalled()
    const body = await res.json() as { measurementSharing: boolean }
    expect(body.measurementSharing).toBe(true)
  })

  it('turning off sharing auto-revokes trainerCanLog in upsert', async () => {
    mockFindFirstRel.mockResolvedValueOnce({
      ...SHARING_REL_CLIENT,
      measurementConsent: { measurementSharing: true, trainerCanLog: true },
    })
    const res = await sharingPATCH(makePatch({ measurementSharing: false }))
    expect(res.status).toBe(200)
    expect(mockUpsertConsent).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({ measurementSharing: false, trainerCanLog: false }),
    }))
    const body = await res.json() as { measurementSharing: boolean; trainerCanLog: boolean }
    expect(body.trainerCanLog).toBe(false)
  })

  it('400 when setting trainerCanLog=true without measurementSharing', async () => {
    mockFindFirstRel.mockResolvedValueOnce({
      ...SHARING_REL_CLIENT,
      measurementConsent: { measurementSharing: false, trainerCanLog: false },
    })
    const res = await sharingPATCH(makePatch({ trainerCanLog: true }))
    expect(res.status).toBe(400)
    expect(mockUpsertConsent).not.toHaveBeenCalled()
  })
})

// ── Sharing GET — defaults ────────────────────────────────────────────────────

describe('GET /api/training/measurements/sharing', () => {
  it('200 returns false/false when no consent row (simulates post-reactivation state)', async () => {
    mockFindFirstRel.mockResolvedValueOnce({ id: REL_ID, measurementConsent: null })
    const res = await sharingGET(makeReq())
    expect(res.status).toBe(200)
    const body = await res.json() as { measurementSharing: boolean; trainerCanLog: boolean }
    expect(body.measurementSharing).toBe(false)
    expect(body.trainerCanLog).toBe(false)
  })

  it('401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } })
    const res = await sharingGET(makeReq())
    expect(res.status).toBe(401)
  })
})
