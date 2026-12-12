/**
 * Client intake form tests
 *
 * Covers:
 * - GET /api/training/intake: 401 unauth, 404 no active trainer, 200 returns intake+trainerName
 * - POST /api/training/intake: 401 unauth, 404 no active trainer, upserts intake, sets submittedAt on submit:true
 * - GET /api/trainer/clients/[clientId]/intake: 401, 403 wrong trainer, 200 null when none, 200 with intake
 * - Security: unrelated trainer cannot view intake (assertTrainerClientAccess throws)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const {
  mockGetUser,
  mockFindFirstRel,
  mockFindUniqueRel,
  mockFindUniqueIntake,
  mockUpsertIntake,
  mockFindUniqueTrainerProfile,
  mockAssertTrainerClientAccess,
} = vi.hoisted(() => ({
  mockGetUser:                   vi.fn(),
  mockFindFirstRel:              vi.fn(),
  mockFindUniqueRel:             vi.fn(),
  mockFindUniqueIntake:          vi.fn(),
  mockUpsertIntake:              vi.fn(),
  mockFindUniqueTrainerProfile:  vi.fn(),
  mockAssertTrainerClientAccess: vi.fn(),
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
      upsert:     mockUpsertIntake,
    },
    trainerProfile: {
      findUnique: mockFindUniqueTrainerProfile,
    },
  },
}))

vi.mock('@/lib/subscription/entitlements', () => ({
  assertTrainerClientAccess: mockAssertTrainerClientAccess,
}))

import { GET as clientGET, POST as clientPOST } from '@/app/api/training/intake/route'
import { GET as trainerGET } from '@/app/api/trainer/clients/[clientId]/intake/route'

// ── Fixtures ──────────────────────────────────────────────────────────────────

const TRAINER_ID  = 'trainer-uuid'
const CLIENT_ID   = 'client-uuid'
const OTHER_ID    = 'other-uuid'
const REL_ID      = 'rel-uuid'

const ACTIVE_REL = { id: REL_ID, trainerId: TRAINER_ID }

const SAMPLE_INTAKE = {
  id:                 'intake-uuid',
  relationshipId:     REL_ID,
  trainerId:          TRAINER_ID,
  clientId:           CLIENT_ID,
  intro:              'Software engineer, mostly sedentary',
  goals:              ['Build muscle', 'Lose fat'],
  trainingExperience: 'intermediate',
  equipment:          ['Dumbbells', 'Barbell & plates'],
  availableDays:      [1, 3, 5],
  movementsToAvoid:   'High-impact cardio',
  startingWeightKg:   82,
  measurements:       { chest: 96, waist: 84, hips: 100 },
  submittedAt:        new Date('2026-12-11T10:00:00Z'),
  createdAt:          new Date(),
  updatedAt:          new Date(),
}

const TRAINER_PROFILE = {
  userId:  TRAINER_ID,
  profile: { displayName: 'Jerry Castillo' },
}

function clientGetReq() {
  return new NextRequest('http://localhost/api/training/intake', { method: 'GET' })
}

function clientPostReq(body: unknown) {
  return new NextRequest('http://localhost/api/training/intake', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  })
}

function trainerGetReq(clientId = CLIENT_ID) {
  return new NextRequest(`http://localhost/api/trainer/clients/${clientId}/intake`, { method: 'GET' })
}

function trainerParams(clientId = CLIENT_ID) {
  return { params: Promise.resolve({ clientId }) }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockGetUser.mockResolvedValue({ data: { user: null } })
  mockFindFirstRel.mockResolvedValue(null)
  mockFindUniqueRel.mockResolvedValue({ id: REL_ID })
  mockFindUniqueIntake.mockResolvedValue(null)
  mockUpsertIntake.mockResolvedValue(SAMPLE_INTAKE)
  mockFindUniqueTrainerProfile.mockResolvedValue(TRAINER_PROFILE)
  mockAssertTrainerClientAccess.mockResolvedValue(undefined)
})

// ── GET /api/training/intake ───────────────────────────────────────────────────

describe('GET /api/training/intake', () => {
  it('returns 401 when unauthenticated', async () => {
    const res = await clientGET(clientGetReq())
    expect(res.status).toBe(401)
  })

  it('returns 404 when no active trainer relationship', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(null)
    const res = await clientGET(clientGetReq())
    expect(res.status).toBe(404)
  })

  it('returns intake: null and trainerName when no intake submitted yet', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(ACTIVE_REL)
    mockFindUniqueIntake.mockResolvedValue(null)
    const res = await clientGET(clientGetReq())
    expect(res.status).toBe(200)
    const body = await res.json() as { intake: null; trainerName: string }
    expect(body.intake).toBeNull()
    expect(body.trainerName).toBe('Jerry Castillo')
  })

  it('returns existing intake and trainerName', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(ACTIVE_REL)
    mockFindUniqueIntake.mockResolvedValue(SAMPLE_INTAKE)
    const res = await clientGET(clientGetReq())
    expect(res.status).toBe(200)
    const body = await res.json() as { intake: typeof SAMPLE_INTAKE; trainerName: string }
    expect(body.intake.goals).toEqual(['Build muscle', 'Lose fat'])
    expect(body.trainerName).toBe('Jerry Castillo')
  })
})

// ── POST /api/training/intake ──────────────────────────────────────────────────

describe('POST /api/training/intake', () => {
  it('returns 401 when unauthenticated', async () => {
    const res = await clientPOST(clientPostReq({ goals: ['Build muscle'] }))
    expect(res.status).toBe(401)
  })

  it('returns 404 when no active trainer relationship', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(null)
    const res = await clientPOST(clientPostReq({ goals: ['Build muscle'] }))
    expect(res.status).toBe(404)
  })

  it('upserts intake without submittedAt by default', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(ACTIVE_REL)
    const res = await clientPOST(clientPostReq({ goals: ['Lose fat'], equipment: ['Dumbbells'] }))
    expect(res.status).toBe(200)
    expect(mockUpsertIntake).toHaveBeenCalledOnce()
    const call = mockUpsertIntake.mock.calls[0][0] as { update: { submittedAt?: Date } }
    expect(call.update.submittedAt).toBeUndefined()
  })

  it('sets submittedAt when submit: true', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(ACTIVE_REL)
    const res = await clientPOST(clientPostReq({ goals: ['Build muscle'], submit: true }))
    expect(res.status).toBe(200)
    const call = mockUpsertIntake.mock.calls[0][0] as { update: { submittedAt?: Date } }
    expect(call.update.submittedAt).toBeInstanceOf(Date)
  })

  it('returns the upserted intake', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(ACTIVE_REL)
    const res = await clientPOST(clientPostReq({ goals: ['Build muscle'], submit: true }))
    const body = await res.json() as { intake: typeof SAMPLE_INTAKE }
    expect(body.intake.id).toBe('intake-uuid')
  })

  it('trims intro and movementsToAvoid whitespace', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(ACTIVE_REL)
    await clientPOST(clientPostReq({
      intro: '  Hello  ',
      movementsToAvoid: '  Deadlifts  ',
    }))
    const call = mockUpsertIntake.mock.calls[0][0] as { update: { intro: string; movementsToAvoid: string } }
    expect(call.update.intro).toBe('Hello')
    expect(call.update.movementsToAvoid).toBe('Deadlifts')
  })
})

// ── GET /api/trainer/clients/[clientId]/intake ─────────────────────────────────

describe('GET /api/trainer/clients/[clientId]/intake', () => {
  it('returns 401 when unauthenticated', async () => {
    const res = await trainerGET(trainerGetReq(), trainerParams())
    expect(res.status).toBe(401)
  })

  it('returns 403 when assertTrainerClientAccess throws', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: OTHER_ID } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('Forbidden'))
    const res = await trainerGET(trainerGetReq(), trainerParams())
    expect(res.status).toBe(403)
  })

  it('returns 403 for unrelated trainer (not connected to this client)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: OTHER_ID } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('Forbidden'))
    const res = await trainerGET(trainerGetReq(CLIENT_ID), trainerParams(CLIENT_ID))
    expect(res.status).toBe(403)
  })

  it('returns intake: null when no intake submitted', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindUniqueRel.mockResolvedValue({ id: REL_ID })
    mockFindUniqueIntake.mockResolvedValue(null)
    const res = await trainerGET(trainerGetReq(), trainerParams())
    expect(res.status).toBe(200)
    const body = await res.json() as { intake: null }
    expect(body.intake).toBeNull()
  })

  it('returns submitted intake for connected trainer', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindUniqueRel.mockResolvedValue({ id: REL_ID })
    mockFindUniqueIntake.mockResolvedValue(SAMPLE_INTAKE)
    const res = await trainerGET(trainerGetReq(), trainerParams())
    expect(res.status).toBe(200)
    const body = await res.json() as { intake: typeof SAMPLE_INTAKE }
    expect(body.intake.goals).toEqual(['Build muscle', 'Lose fat'])
    expect(body.intake.trainingExperience).toBe('intermediate')
  })

  it('returns intake: null gracefully when no relationship row exists', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindUniqueRel.mockResolvedValue(null)
    const res = await trainerGET(trainerGetReq(), trainerParams())
    expect(res.status).toBe(200)
    const body = await res.json() as { intake: null }
    expect(body.intake).toBeNull()
  })
})

// ── Re-submission tests ───────────────────────────────────────────────────────

describe('POST /api/training/intake — re-submission updates submittedAt', () => {
  it('re-submitting an already-submitted intake returns a recent submittedAt', async () => {
    const before = Date.now()
    const updatedIntake = { ...SAMPLE_INTAKE, submittedAt: new Date() }
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(ACTIVE_REL)
    mockUpsertIntake.mockResolvedValue(updatedIntake)
    const res = await clientPOST(clientPostReq({ goals: ['Build muscle'], submit: true }))
    expect(res.status).toBe(200)
    const body = await res.json() as { intake: typeof updatedIntake }
    expect(body.intake.submittedAt).toBeTruthy()
    expect(new Date(body.intake.submittedAt).getTime()).toBeGreaterThanOrEqual(before - 5000)
  })
})

describe('GET /api/training/intake — submittedAt in response', () => {
  it('returns submittedAt when intake has been submitted', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(ACTIVE_REL)
    mockFindUniqueIntake.mockResolvedValue(SAMPLE_INTAKE)
    mockFindUniqueTrainerProfile.mockResolvedValue(TRAINER_PROFILE)
    const res = await clientGET(clientGetReq())
    expect(res.status).toBe(200)
    const body = await res.json() as { intake: typeof SAMPLE_INTAKE }
    expect(body.intake.submittedAt).toBeTruthy()
    expect(new Date(body.intake.submittedAt).getFullYear()).toBe(2026)
  })
})

describe('GET /api/trainer/clients/[clientId]/intake — returns latest after re-submit', () => {
  it('returns the most recent intake data after client re-submits', async () => {
    const resubmittedIntake = {
      ...SAMPLE_INTAKE,
      goals: ['Improve endurance', 'Lose fat'],
      submittedAt: new Date('2026-12-15T12:00:00Z'),
    }
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockAssertTrainerClientAccess.mockResolvedValue(undefined)
    mockFindUniqueRel.mockResolvedValue({ id: REL_ID })
    mockFindUniqueIntake.mockResolvedValue(resubmittedIntake)
    const res = await trainerGET(trainerGetReq(), trainerParams())
    expect(res.status).toBe(200)
    const body = await res.json() as { intake: typeof resubmittedIntake }
    expect(body.intake.goals).toEqual(['Improve endurance', 'Lose fat'])
    expect(body.intake.submittedAt).toBeTruthy()
  })
})
