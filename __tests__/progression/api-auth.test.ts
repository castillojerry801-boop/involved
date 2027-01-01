import { describe, test, expect, vi, beforeEach } from 'vitest'
import { fingerprintSets } from '@/lib/progression/fingerprint'

// Mock Supabase server client
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}))

// Mock Prisma
vi.mock('@/lib/prisma', () => ({
  prisma: {
    progressionConfig: {
      findUnique: vi.fn().mockResolvedValue(null),
      upsert:     vi.fn().mockResolvedValue({}),
    },
    workoutExercise: {
      findUnique: vi.fn().mockResolvedValue(null),
      findMany:   vi.fn().mockResolvedValue([]),
    },
    workoutSet: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    // Interactive transaction: execute callback with prisma as the tx object.
    // Configured per-test in beforeEach after prisma is imported.
    $transaction: vi.fn(),
  },
}))

// Mock exercise catalog — returns undefined for all IDs (no equipment to look up)
vi.mock('@/lib/exercises', () => ({
  getExerciseById: vi.fn().mockReturnValue(undefined),
}))

// Mock the unified exercise resolver — returns null (equipment defaults to '')
vi.mock('@/lib/ymove/resolver', () => ({
  resolveExerciseMeta: vi.fn().mockResolvedValue(null),
}))

import { createClient } from '@/lib/supabase/server'
import { GET as progressionGET } from '@/app/api/training/progression/route'
import { GET as configGET, PATCH as configPATCH } from '@/app/api/training/progression/config/route'
import { POST as applyPOST } from '@/app/api/training/progression/apply/route'

const mockCreateClient = vi.mocked(createClient)

function makeRequest(url: string, init?: RequestInit): Request {
  return new Request(url, init)
}

function unauthenticatedClient() {
  mockCreateClient.mockResolvedValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) },
  } as never)
}

function authenticatedClient(userId = 'user-123') {
  mockCreateClient.mockResolvedValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: userId } } }) },
  } as never)
}

beforeEach(async () => {
  vi.clearAllMocks()
  // Re-apply safe defaults after clearing so each test starts clean.
  const { prisma } = await import('@/lib/prisma')
  vi.mocked(prisma.progressionConfig.findUnique).mockResolvedValue(null)
  vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue(null)
  vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue([])
  vi.mocked(prisma.workoutSet.updateMany).mockResolvedValue({ count: 0 } as never)
  // $transaction: run the callback synchronously with prisma as the tx object
  // so existing mocks for findUnique/updateMany work inside the transaction.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.mocked(prisma.$transaction as any).mockImplementation(async (fn: any) => fn(prisma))
})

// ─── /api/training/progression ───────────────────────────────────────────────

describe('GET /api/training/progression — auth guard', () => {
  test('returns 401 when unauthenticated', async () => {
    unauthenticatedClient()
    const req = new Request('http://localhost/api/training/progression?workoutExerciseId=we-1')
    const res = await progressionGET(req as never)
    expect(res.status).toBe(401)
  })

  test('returns 400 when workoutExerciseId is missing', async () => {
    authenticatedClient()
    const req = new Request('http://localhost/api/training/progression')
    const res = await progressionGET(req as never)
    expect(res.status).toBe(400)
  })

  test('returns 404 when workoutExercise not found', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue(null)
    const req = new Request('http://localhost/api/training/progression?workoutExerciseId=missing')
    const res = await progressionGET(req as never)
    expect(res.status).toBe(404)
  })

  test('returns 404 when workoutExercise belongs to a different user', async () => {
    authenticatedClient('user-A')
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'squat',
      trackingType: 'strength',
      workout: { userId: 'user-B', status: 'in_progress', assignedById: null },
      sets: [],
    } as never)
    const req = new Request('http://localhost/api/training/progression?workoutExerciseId=we-other')
    const res = await progressionGET(req as never)
    expect(res.status).toBe(404)
  })

  test('returns UNSUPPORTED for completed workout', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'completed', assignedById: null },
      sets: [],
    } as never)
    const req = new Request('http://localhost/api/training/progression?workoutExerciseId=we-1')
    const res = await progressionGET(req as never)
    const body = await res.json() as { recommendation: { state: string } }
    expect(res.status).toBe(200)
    expect(body.recommendation.state).toBe('UNSUPPORTED')
  })

  test('returns UNSUPPORTED for skipped workout', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'skipped', assignedById: null },
      sets: [],
    } as never)
    const req = new Request('http://localhost/api/training/progression?workoutExerciseId=we-1')
    const res = await progressionGET(req as never)
    const body = await res.json() as { recommendation: { state: string } }
    expect(res.status).toBe(200)
    expect(body.recommendation.state).toBe('UNSUPPORTED')
  })

  test('returns UNSUPPORTED for trainer-assigned workout', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: 'trainer-456' },
      sets: [],
    } as never)
    const req = new Request('http://localhost/api/training/progression?workoutExerciseId=we-1')
    const res = await progressionGET(req as never)
    const body = await res.json() as { recommendation: { state: string } }
    expect(res.status).toBe(200)
    expect(body.recommendation.state).toBe('UNSUPPORTED')
  })

  test('returns recommendation for authenticated user with owned workout', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: [{ targetReps: null, targetRepsMin: 8, targetRepsMax: 12 }],
    } as never)
    const req = new Request('http://localhost/api/training/progression?workoutExerciseId=we-1')
    const res = await progressionGET(req as never)
    expect(res.status).toBe(200)
    const body = await res.json() as { recommendation: { state: string } }
    expect(body.recommendation).toBeDefined()
    expect(body.recommendation.state).toBe('INSUFFICIENT_HISTORY')
  })

  test('returns INSUFFICIENT_HISTORY when config load fails', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: [{ targetReps: null, targetRepsMin: 8, targetRepsMax: 12 }],
    } as never)
    vi.mocked(prisma.progressionConfig.findUnique).mockRejectedValue(new Error('DB error'))
    const req = new Request('http://localhost/api/training/progression?workoutExerciseId=we-1')
    const res = await progressionGET(req as never)
    const body = await res.json() as { recommendation: { state: string } }
    expect(body.recommendation.state).toBe('INSUFFICIENT_HISTORY')
  })
})

// ─── /api/training/progression/config ────────────────────────────────────────

describe('GET /api/training/progression/config — auth guard', () => {
  test('returns 401 when unauthenticated', async () => {
    unauthenticatedClient()
    const res = await configGET()
    expect(res.status).toBe(401)
  })

  test('returns default config for authenticated user with no saved config', async () => {
    authenticatedClient()
    const res = await configGET()
    expect(res.status).toBe(200)
    const body = await res.json() as { paused: boolean; pausedExerciseIds: string[] }
    expect(body.paused).toBe(false)
    expect(body.pausedExerciseIds).toEqual([])
  })
})

describe('PATCH /api/training/progression/config — auth guard', () => {
  test('returns 401 when unauthenticated', async () => {
    unauthenticatedClient()
    const req = makeRequest('http://localhost/api/training/progression/config', {
      method: 'PATCH',
      body: JSON.stringify({ paused: true }),
    })
    const res = await configPATCH(req as never)
    expect(res.status).toBe(401)
  })

  test('returns 400 for invalid paused type', async () => {
    authenticatedClient()
    const req = makeRequest('http://localhost/api/training/progression/config', {
      method: 'PATCH',
      body: JSON.stringify({ paused: 'yes' }),
    })
    const res = await configPATCH(req as never)
    expect(res.status).toBe(400)
  })

  test('returns 400 for invalid pausedExerciseIds type', async () => {
    authenticatedClient()
    const req = makeRequest('http://localhost/api/training/progression/config', {
      method: 'PATCH',
      body: JSON.stringify({ pausedExerciseIds: 'bench-press' }),
    })
    const res = await configPATCH(req as never)
    expect(res.status).toBe(400)
  })

  test('returns 400 for out-of-range defaultIncrementKg', async () => {
    authenticatedClient()
    const req = makeRequest('http://localhost/api/training/progression/config', {
      method: 'PATCH',
      body: JSON.stringify({ defaultIncrementKg: 999 }),
    })
    const res = await configPATCH(req as never)
    expect(res.status).toBe(400)
  })
})

// ─── /api/training/progression/apply ─────────────────────────────────────────

describe('POST /api/training/progression/apply — auth guard', () => {
  test('returns 401 when unauthenticated', async () => {
    unauthenticatedClient()
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({ workoutExerciseId: 'we-1' }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(401)
  })

  test('returns 400 when workoutExerciseId is missing', async () => {
    authenticatedClient()
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({}),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(400)
  })

  test('returns 404 when workoutExercise belongs to another user', async () => {
    authenticatedClient('user-A')
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId: 'squat',
      trackingType: 'strength',
      workout: { userId: 'user-B', status: 'in_progress', assignedById: null },
      sets: [],
    } as never)
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({ workoutExerciseId: 'we-other' }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(404)
  })

  test('returns 409 for completed workout (ineligible_workout)', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'completed', assignedById: null },
      sets: [],
    } as never)
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({ workoutExerciseId: 'we-1' }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(409)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('ineligible_workout')
  })

  test('returns 409 for skipped workout (ineligible_workout)', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'skipped', assignedById: null },
      sets: [],
    } as never)
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({ workoutExerciseId: 'we-1' }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(409)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('ineligible_workout')
  })

  test('returns 400 for trainer-assigned workout', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: 'trainer-456' },
      sets: [],
    } as never)
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({ workoutExerciseId: 'we-1' }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(400)
  })

  test('returns ok:true when no numeric suggestion to apply', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: [{ setType: 'working', targetReps: null, targetRepsMin: 8, targetRepsMax: 12, completed: false }],
    } as never)
    // No history → INSUFFICIENT_HISTORY → applied: null
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({ workoutExerciseId: 'we-1' }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; applied: null }
    expect(body.ok).toBe(true)
    expect(body.applied).toBeNull()
  })
})

// ─── Apply fingerprint / stale-recommendation ────────────────────────────────

describe('POST /api/training/progression/apply — fingerprint', () => {
  const mockSets = [
    { id: 'set-1', setNumber: 1, setType: 'working', targetReps: null, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: null, completed: false },
  ]

  function weWithHistory() {
    // Returns a workoutExercise mock with history that triggers INCREASE_WEIGHT.
    return {
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: mockSets,
    }
  }

  test('missing expectedState for actionable state → 400', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue(weWithHistory() as never)
    // Provide completed history that triggers INCREASE_WEIGHT (60 kg hitting max of 12 reps)
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue([{
      exerciseId: 'bench-press',
      sets: [
        { setNumber: 1, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
        { setNumber: 2, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
        { setNumber: 3, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
      ],
      workout: { id: 'w1', completedAt: new Date('2026-01-01') },
    }] as never)
    // No expectedState — required for actionable recommendations
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({ workoutExerciseId: 'we-1' }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(400)
  })

  test('missing prescriptionFingerprint for actionable state → 400', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue(weWithHistory() as never)
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue([{
      exerciseId: 'bench-press',
      sets: [
        { setNumber: 1, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
        { setNumber: 2, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
        { setNumber: 3, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
      ],
      workout: { id: 'w1', completedAt: new Date('2026-01-01') },
    }] as never)
    // Has expectedState/expectedWeightKg but no fingerprint
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({
        workoutExerciseId: 'we-1',
        expectedState: 'INCREASE_WEIGHT',
        expectedWeightKg: 62.5,
      }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(400)
  })

  test('stale prescriptionFingerprint → 409 with stale_recommendation error', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue(weWithHistory() as never)
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue([{
      exerciseId: 'bench-press',
      sets: [
        { setNumber: 1, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
        { setNumber: 2, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
        { setNumber: 3, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
      ],
      workout: { id: 'w1', completedAt: new Date('2026-01-01') },
    }] as never)
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({
        workoutExerciseId: 'we-1',
        prescriptionFingerprint: 'stale-fingerprint-value',
        expectedState: 'INCREASE_WEIGHT',
        expectedWeightKg: 62.5,
      }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(409)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('stale_recommendation')
  })

  test('correct prescriptionFingerprint → 200, sets updated', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue(weWithHistory() as never)
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue([{
      exerciseId: 'bench-press',
      sets: [
        { setNumber: 1, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
        { setNumber: 2, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
        { setNumber: 3, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
      ],
      workout: { id: 'w1', completedAt: new Date('2026-01-01') },
    }] as never)
    const correctFingerprint = fingerprintSets(mockSets, 'bench-press')
    // workoutSet.updateMany must return count > 0 for the conditional update to succeed.
    const { prisma: p } = await import('@/lib/prisma')
    vi.mocked(p.workoutSet.updateMany).mockResolvedValue({ count: 1 } as never)
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({
        workoutExerciseId: 'we-1',
        prescriptionFingerprint: correctFingerprint,
        expectedState: 'INCREASE_WEIGHT',
        expectedWeightKg: 62.5,
      }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; applied: string }
    expect(body.ok).toBe(true)
    expect(body.applied).toBe('weight')
  })

  test('prescription already at suggested weight → MAINTAIN (engine suppresses via currentPrescribedWeightKg)', async () => {
    // When uncompleted sets already have targetWeightKg = 62.5 (the suggested weight),
    // the engine sees currentPrescribedWeightKg = 62.5 and returns MAINTAIN (not INCREASE_WEIGHT).
    // The server returns ok with applied: null rather than reaching the transaction.
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    const alreadyUpdatedSets = [
      { id: 'set-1', setNumber: 1, setType: 'working', targetReps: null, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 62.5, completed: false },
    ]
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: alreadyUpdatedSets,
    } as never)
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue([{
      exerciseId: 'bench-press',
      sets: [
        { setNumber: 1, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
        { setNumber: 2, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
        { setNumber: 3, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
      ],
      workout: { id: 'w1', completedAt: new Date('2026-01-01') },
    }] as never)
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({ workoutExerciseId: 'we-1' }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; applied: null; state: string }
    expect(body.ok).toBe(true)
    expect(body.applied).toBeNull()
    expect(body.state).toBe('MAINTAIN')
  })
})

// ─── Apply expectedState / recommendation-match guard ────────────────────────

describe('POST /api/training/progression/apply — recommendation match', () => {
  const mockSetsMatch = [
    { id: 'set-1', setNumber: 1, setType: 'working', targetReps: null, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: null, completed: false },
  ]
  const historyHittingMax = [{
    exerciseId: 'bench-press',
    sets: [
      { setNumber: 1, setType: 'working', actualReps: 12, actualWeightKg: 60 },
      { setNumber: 2, setType: 'working', actualReps: 12, actualWeightKg: 60 },
      { setNumber: 3, setType: 'working', actualReps: 12, actualWeightKg: 60 },
    ],
    workout: { id: 'w1', completedAt: new Date('2026-01-01') },
  }]

  function setupMatchTest() {
    return import('@/lib/prisma').then(({ prisma }) => {
      vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
        exerciseId:   'bench-press',
        trackingType: 'strength',
        workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
        sets: mockSetsMatch,
      } as never)
      vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue(historyHittingMax as never)
    })
  }

  test('expectedState mismatch → 409 recommendation_changed', async () => {
    authenticatedClient()
    await setupMatchTest()
    const { fingerprintSets } = await import('@/lib/progression/fingerprint')
    const fp = fingerprintSets(mockSetsMatch, 'bench-press')
    // Server will compute INCREASE_WEIGHT; client sends MAINTAIN as expected.
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({
        workoutExerciseId:       'we-1',
        prescriptionFingerprint: fp,
        expectedState:           'MAINTAIN',
      }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(409)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('recommendation_changed')
  })

  test('expectedWeightKg mismatch → 409 recommendation_changed', async () => {
    authenticatedClient()
    await setupMatchTest()
    const { fingerprintSets } = await import('@/lib/progression/fingerprint')
    const fp = fingerprintSets(mockSetsMatch, 'bench-press')
    // Server computes INCREASE_WEIGHT to 62.5 kg; client sends 65.0 as expected weight.
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({
        workoutExerciseId:       'we-1',
        prescriptionFingerprint: fp,
        expectedState:           'INCREASE_WEIGHT',
        expectedWeightKg:        65.0,
      }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(409)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('recommendation_changed')
  })

  test('expectedState and expectedWeightKg exact match → 200 applied', async () => {
    authenticatedClient()
    await setupMatchTest()
    const { fingerprintSets } = await import('@/lib/progression/fingerprint')
    const { prisma: p } = await import('@/lib/prisma')
    // The conditional update must return count > 0 for the apply to succeed.
    vi.mocked(p.workoutSet.updateMany).mockResolvedValue({ count: 1 } as never)
    const fp = fingerprintSets(mockSetsMatch, 'bench-press')
    // Server computes INCREASE_WEIGHT to 62.5 kg (60 + 2.5 barbell default).
    const req = makeRequest('http://localhost/api/training/progression/apply', {
      method: 'POST',
      body: JSON.stringify({
        workoutExerciseId:       'we-1',
        prescriptionFingerprint: fp,
        expectedState:           'INCREASE_WEIGHT',
        expectedWeightKg:        62.5,
      }),
    })
    const res = await applyPOST(req as never)
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; applied: string }
    expect(body.ok).toBe(true)
    expect(body.applied).toBe('weight')
  })
})

// ─── Cross-user isolation ────────────────────────────────────────────────────

describe('Cross-user isolation', () => {
  test('progression history query is scoped to the authenticated user via Prisma where clause', async () => {
    const { prisma } = await import('@/lib/prisma')
    authenticatedClient('user-abc')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'squat',
      trackingType: 'strength',
      workout: { userId: 'user-abc', status: 'in_progress', assignedById: null },
      sets: [],
    } as never)

    const req = new Request('http://localhost/api/training/progression?workoutExerciseId=we-1')
    await progressionGET(req as never)

    const findManyCall = vi.mocked(prisma.workoutExercise.findMany).mock.calls[0]?.[0]
    expect(findManyCall?.where?.workout?.userId).toBe('user-abc')
  })

  test('config GET is scoped to the authenticated user', async () => {
    const { prisma } = await import('@/lib/prisma')
    authenticatedClient('user-xyz')

    await configGET()

    const findUniqueCall = vi.mocked(prisma.progressionConfig.findUnique).mock.calls[0]?.[0]
    expect(findUniqueCall?.where?.userId).toBe('user-xyz')
  })
})
