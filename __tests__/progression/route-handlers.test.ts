/**
 * Integration tests for progression route handlers.
 *
 * These tests import the actual route handler functions and exercise them
 * end-to-end with mocked DB and auth, so any regression in the handler
 * code is caught — not just in isolated helper logic.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { fingerprintSets } from '@/lib/progression/fingerprint'

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}))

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
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $transaction: vi.fn(),
  },
}))

vi.mock('@/lib/exercises', () => ({
  getExerciseById: vi.fn().mockReturnValue(undefined),
}))

vi.mock('@/lib/ymove/resolver', () => ({
  resolveExerciseMeta: vi.fn().mockResolvedValue(null),
}))

import { createClient } from '@/lib/supabase/server'
import { GET as progressionGET } from '@/app/api/training/progression/route'
import { POST as applyPOST } from '@/app/api/training/progression/apply/route'

const mockCreateClient = vi.mocked(createClient)

function authenticatedClient(userId = 'user-123') {
  mockCreateClient.mockResolvedValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: userId } } }) },
  } as never)
}

function makePost(body: Record<string, unknown>): Request {
  return new Request('http://localhost/api/training/progression/apply', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  })
}

/** Sets shared by several tests: uniform targetWeightKg = null, 8–12 rep range. */
const uniformSets = [
  { id: 's1', setNumber: 1, setType: 'working', targetReps: null, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: null, completed: false },
  { id: 's2', setNumber: 2, setType: 'working', targetReps: null, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: null, completed: false },
]

/** History producing INCREASE_WEIGHT (all sets hit max 12 reps @ 60 kg). */
const historyHittingMax = [{
  exerciseId: 'bench-press',
  sets: [
    { setNumber: 1, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
    { setNumber: 2, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
    { setNumber: 3, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true },
  ],
  workout: { id: 'w1', completedAt: new Date('2026-01-01') },
}]

/** History producing INCREASE_REPS (sets hit min but not max). */
const historyHittingMin = [{
  exerciseId: 'bench-press',
  sets: [
    { setNumber: 1, setType: 'working', actualReps: 8, actualWeightKg: 60, completed: true },
    { setNumber: 2, setType: 'working', actualReps: 8, actualWeightKg: 60, completed: true },
  ],
  workout: { id: 'w1', completedAt: new Date('2026-01-01') },
}]

beforeEach(async () => {
  vi.clearAllMocks()
  const { prisma } = await import('@/lib/prisma')
  vi.mocked(prisma.progressionConfig.findUnique).mockResolvedValue(null)
  vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue(null)
  vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue([])
  vi.mocked(prisma.workoutSet.updateMany).mockResolvedValue({ count: 1 } as never)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.mocked(prisma.$transaction as any).mockImplementation(async (fn: any) => fn(prisma))
})

// ─── Test 1: Mixed prescriptions ─────────────────────────────────────────────

describe('Apply — mixed prescriptions', () => {
  test('returns 409 mixed_prescriptions when sets have different targetWeightKg', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    const mixedSets = [
      { id: 's1', setNumber: 1, setType: 'working', targetReps: null, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 60, completed: false },
      { id: 's2', setNumber: 2, setType: 'working', targetReps: null, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 70, completed: false },
    ]
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: mixedSets,
    } as never)
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue(historyHittingMax as never)

    const fp = fingerprintSets(mixedSets, 'bench-press')
    const res = await applyPOST(makePost({
      workoutExerciseId:       'we-1',
      prescriptionFingerprint: fp,
      expectedState:           'INCREASE_WEIGHT',
      expectedWeightKg:        62.5,
    }) as never)

    expect(res.status).toBe(409)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('mixed_prescriptions')
  })
})

// ─── Test 2: INCREASE_REPS not applicable ────────────────────────────────────

describe('Apply — INCREASE_REPS rejected', () => {
  test('returns 400 rep_changes_not_applicable for INCREASE_REPS recommendation', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: uniformSets,
    } as never)
    // History that produces INCREASE_REPS (sets hit min = 8 but not max = 12)
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue(historyHittingMin as never)

    const fp = fingerprintSets(uniformSets, 'bench-press')
    const res = await applyPOST(makePost({
      workoutExerciseId:       'we-1',
      prescriptionFingerprint: fp,
      expectedState:           'INCREASE_REPS',
      expectedReps:            9,
    }) as never)

    expect(res.status).toBe(400)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('rep_changes_not_applicable')
  })
})

// ─── Test 3: Prescription already at suggested weight → MAINTAIN ──────────────

describe('Apply — prescription already at suggested weight', () => {
  test('GET returns MAINTAIN when uncompleted sets already have the suggested weight', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    // Sets already at 62.5 (the increase from 60 + 2.5)
    const setsAt62 = [
      { id: 's1', setNumber: 1, setType: 'working', targetReps: null, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 62.5, completed: false },
    ]
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: setsAt62,
    } as never)
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue(historyHittingMax as never)

    const req = new Request('http://localhost/api/training/progression?workoutExerciseId=we-1')
    const res = await progressionGET(req as never)
    expect(res.status).toBe(200)
    const body = await res.json() as { recommendation: { state: string } }
    // Engine sees suggestedWeight 62.5 <= currentPrescribedWeight 62.5 → MAINTAIN
    expect(body.recommendation.state).toBe('MAINTAIN')
  })
})

// ─── Test 4: expectedState missing for actionable state → 400 ─────────────────

describe('Apply — expectedState validation', () => {
  test('returns 400 when expectedState is missing for an actionable recommendation', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: uniformSets,
    } as never)
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue(historyHittingMax as never)

    // No expectedState provided — required for INCREASE_WEIGHT
    const res = await applyPOST(makePost({ workoutExerciseId: 'we-1' }) as never)
    expect(res.status).toBe(400)
  })

  // ─── Test 5: expectedState mismatch ────────────────────────────────────────
  test('returns 409 recommendation_changed when expectedState does not match computed state', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: uniformSets,
    } as never)
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue(historyHittingMax as never)

    const fp = fingerprintSets(uniformSets, 'bench-press')
    const res = await applyPOST(makePost({
      workoutExerciseId:       'we-1',
      prescriptionFingerprint: fp,
      expectedState:           'MAINTAIN',  // server computes INCREASE_WEIGHT
    }) as never)

    expect(res.status).toBe(409)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('recommendation_changed')
  })

  // ─── Test 6: expectedWeightKg mismatch ────────────────────────────────────
  test('returns 409 recommendation_changed when expectedWeightKg does not match', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: uniformSets,
    } as never)
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue(historyHittingMax as never)

    const fp = fingerprintSets(uniformSets, 'bench-press')
    const res = await applyPOST(makePost({
      workoutExerciseId:       'we-1',
      prescriptionFingerprint: fp,
      expectedState:           'INCREASE_WEIGHT',
      expectedWeightKg:        65.0,  // server computes 62.5
    }) as never)

    expect(res.status).toBe(409)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('recommendation_changed')
  })
})

// ─── Test 7: Skipped workout status ──────────────────────────────────────────

describe('Apply — ineligible workout statuses', () => {
  test('returns 409 ineligible_workout for skipped workout', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'skipped', assignedById: null },
      sets: uniformSets,
    } as never)

    const res = await applyPOST(makePost({ workoutExerciseId: 'we-1' }) as never)
    expect(res.status).toBe(409)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('ineligible_workout')
  })
})

// ─── Test 8: GET for skipped workout ─────────────────────────────────────────

describe('GET — ineligible workout statuses', () => {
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
    expect(res.status).toBe(200)
    const body = await res.json() as { recommendation: { state: string } }
    expect(body.recommendation.state).toBe('UNSUPPORTED')
  })
})

// ─── Test 9: Concurrent update (optimistic lock) ──────────────────────────────

describe('Apply — concurrent update guard', () => {
  test('returns 409 concurrent_update when conditional updateMany matches 0 rows', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: uniformSets,
    } as never)
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue(historyHittingMax as never)
    // Simulate concurrent update: the conditional WHERE matched 0 rows.
    vi.mocked(prisma.workoutSet.updateMany).mockResolvedValue({ count: 0 } as never)

    const fp = fingerprintSets(uniformSets, 'bench-press')
    const res = await applyPOST(makePost({
      workoutExerciseId:       'we-1',
      prescriptionFingerprint: fp,
      expectedState:           'INCREASE_WEIGHT',
      expectedWeightKg:        62.5,
    }) as never)

    expect(res.status).toBe(409)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('concurrent_update')
  })
})

// ─── Correction 2: Increment changes before Apply → 409 ──────────────────────

describe('Apply — increment revalidation inside transaction', () => {
  test('returns 409 recommendation_changed when defaultIncrementKg changes before Apply', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')

    // Pre-transaction: config has increment = 2.5 kg → recommendation = 62.5 kg
    vi.mocked(prisma.progressionConfig.findUnique).mockResolvedValue({
      paused: false, pausedExerciseIds: [], defaultIncrementKg: 2.5,
    } as never)
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: uniformSets,
    } as never)
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue(historyHittingMax as never)

    const fp = fingerprintSets(uniformSets, 'bench-press')

    // Inside the transaction, the config now shows increment = 5 kg (changed).
    // The $transaction mock runs the callback with a proxy where progressionConfig
    // returns the updated config.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(prisma.$transaction as any).mockImplementation(async (fn: any) => {
      const txPrisma = {
        ...prisma,
        progressionConfig: {
          ...prisma.progressionConfig,
          findUnique: vi.fn().mockResolvedValue({
            paused: false, pausedExerciseIds: [], defaultIncrementKg: 5.0,
          }),
        },
        workoutExercise: {
          ...prisma.workoutExercise,
          findUnique: vi.fn().mockResolvedValue({
            exerciseId: 'bench-press',
            workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
            sets: uniformSets,
          }),
        },
      }
      return fn(txPrisma)
    })

    const res = await applyPOST(makePost({
      workoutExerciseId:       'we-1',
      prescriptionFingerprint: fp,
      expectedState:           'INCREASE_WEIGHT',
      expectedWeightKg:        62.5,  // based on old 2.5 kg increment
    }) as never)

    expect(res.status).toBe(409)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('recommendation_changed')
    // No sets should have been modified.
    expect(vi.mocked(prisma.workoutSet.updateMany)).not.toHaveBeenCalled()
  })
})

// ─── Correction 3: config PATCH error handling (handler-level) ───────────────
//
// The per-exercise pause/resume UI (ProgressionRecommendation.tsx) now checks
// response.ok on every fetch, reverts optimistic UI state on failure, and shows
// an inline error — verified by code review and TypeScript; no DOM runner available.
//
// The handler-level test below confirms the config PATCH endpoint itself returns
// an error status for invalid input, so the UI's response.ok guard can fire.

describe('Config PATCH — validation returns error status', () => {
  test('PATCH config returns 400 when pausedExerciseIds is not an array', async () => {
    authenticatedClient()
    const { PATCH: configPATCH } = await import('@/app/api/training/progression/config/route')
    const req = new Request('http://localhost/api/training/progression/config', {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ pausedExerciseIds: 'not-an-array' }),
    })
    const res = await configPATCH(req as never)
    expect(res.status).toBe(400)
  })
})

// ─── Regression: fixed-rep prescription comparability ────────────────────────

describe('GET — fixed-rep prescription comparability (REDUCE_WEIGHT suppression)', () => {
  test('returns MAINTAIN when historical sessions have different fixed-rep prescriptions', async () => {
    // Reproduction:
    //   Session 1: targetReps=6, actualReps=6, weight=60 kg (prescribedRepsMin/Max null)
    //   Session 2: targetReps=8, actualReps=6, weight=60 kg (prescribedRepsMin/Max null)
    //   Current prescription: 8–12 reps at 60 kg
    // Both sessions are "below min" w.r.t. current repsMin=8.
    // Different targetReps (6 vs 8) → incomparable prescriptions → MAINTAIN (not REDUCE_WEIGHT).
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')

    // Current exercise: 8–12 rep range, no weight prescribed yet
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: [
        { id: 's1', setNumber: 1, setType: 'working',
          targetReps: null, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: null, completed: false },
        { id: 's2', setNumber: 2, setType: 'working',
          targetReps: null, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: null, completed: false },
      ],
    } as never)

    // Historical sessions: both below min (actualReps=6 < repsMin=8),
    // but with DIFFERENT fixed targetReps (6 vs 8) — incomparable prescriptions.
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue([
      {
        exerciseId:   'bench-press',
        trackingType: 'strength',
        sets: [
          { setNumber: 1, setType: 'working',
            targetReps: 6, targetRepsMin: null, targetRepsMax: null,
            actualReps: 6, actualWeightKg: 60, completed: true },
          { setNumber: 2, setType: 'working',
            targetReps: 6, targetRepsMin: null, targetRepsMax: null,
            actualReps: 6, actualWeightKg: 60, completed: true },
        ],
        workout: { id: 'w2', completedAt: new Date('2026-01-02') },
      },
      {
        exerciseId:   'bench-press',
        trackingType: 'strength',
        sets: [
          { setNumber: 1, setType: 'working',
            targetReps: 8, targetRepsMin: null, targetRepsMax: null,
            actualReps: 6, actualWeightKg: 60, completed: true },
          { setNumber: 2, setType: 'working',
            targetReps: 8, targetRepsMin: null, targetRepsMax: null,
            actualReps: 6, actualWeightKg: 60, completed: true },
        ],
        workout: { id: 'w1', completedAt: new Date('2026-01-01') },
      },
    ] as never)

    const req = new Request('http://localhost/api/training/progression?workoutExerciseId=we-1')
    const res = await progressionGET(req as never)
    expect(res.status).toBe(200)
    const body = await res.json() as { recommendation: { state: string } }
    // Different fixed prescriptions (6 vs 8) → incomparable → must NOT return REDUCE_WEIGHT.
    expect(body.recommendation.state).toBe('MAINTAIN')
  })
})

// ─── Test 10: Session completeness filtering ──────────────────────────────────

describe('GET — session completeness filtering', () => {
  test('excludes sessions where all working sets are uncompleted (completed: false)', async () => {
    authenticatedClient()
    const { prisma } = await import('@/lib/prisma')
    vi.mocked(prisma.workoutExercise.findUnique).mockResolvedValue({
      exerciseId:   'bench-press',
      trackingType: 'strength',
      workout: { userId: 'user-123', status: 'in_progress', assignedById: null },
      sets: uniformSets,
    } as never)
    // Two history sessions: first has all working sets uncompleted, second has completed sets.
    vi.mocked(prisma.workoutExercise.findMany).mockResolvedValue([
      {
        // This session has no logged data — should be excluded.
        exerciseId: 'bench-press',
        sets: [
          { setNumber: 1, setType: 'working', actualReps: null, actualWeightKg: null, completed: false },
          { setNumber: 2, setType: 'working', actualReps: null, actualWeightKg: null, completed: false },
        ],
        workout: { id: 'w2', completedAt: new Date('2026-01-02') },
      },
      {
        // This session has completed sets — should be included.
        exerciseId: 'bench-press',
        sets: [
          { setNumber: 1, setType: 'working', actualReps: 10, actualWeightKg: 60, completed: true },
          { setNumber: 2, setType: 'working', actualReps: 10, actualWeightKg: 60, completed: true },
        ],
        workout: { id: 'w1', completedAt: new Date('2026-01-01') },
      },
    ] as never)

    const req = new Request('http://localhost/api/training/progression?workoutExerciseId=we-1')
    const res = await progressionGET(req as never)
    expect(res.status).toBe(200)
    const body = await res.json() as { recommendation: { state: string } }
    // The incomplete session (w2) is filtered out; only w1 (10 reps × 2 sets @ 60 kg) remains.
    // 10 reps hits the minimum (8) but not the maximum (12) → INCREASE_REPS.
    // The key correctness check: the incomplete session did NOT pollute the engine's view.
    expect(body.recommendation.state).toBe('INCREASE_REPS')
  })
})
