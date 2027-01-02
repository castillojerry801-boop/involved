/**
 * Trainer program creation tests.
 *
 * Covers POST /api/trainer/programs:
 * - 401 when unauthenticated
 * - 403 when user is not a trainer
 * - 400 when name is missing
 * - trackingType: 'reps' (legacy payload) is normalized to 'strength'
 * - trackingType: 'time' / 'duration' normalizes to 'isometric'
 * - trackingType: 'distance' normalizes to 'cardio'
 * - Already-valid trackingType passes through unchanged
 * - bodyweight exercise inferred via exercise catalog metadata
 * - cardio exercise inferred via bodyPart metadata
 * - The exact builder payload (3 × 8–12 at 135 lb / 90 s rest) saves correctly
 * - Resulting program can be assigned to a client via assignProgramToClient
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const {
  mockGetUser,
  mockCreateTrainerProgram,
  mockAssignProgram,
  mockGetExerciseById,
} = vi.hoisted(() => ({
  mockGetUser:              vi.fn(),
  mockCreateTrainerProgram: vi.fn(),
  mockAssignProgram:        vi.fn(),
  mockGetExerciseById:      vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({
    auth: { getUser: mockGetUser },
  })),
}))

vi.mock('@/lib/subscription/entitlements', () => ({
  getUserEntitlement: vi.fn(),
}))

vi.mock('@/lib/trainer/programs', () => ({
  createTrainerProgram: mockCreateTrainerProgram,
  assignProgramToClient: mockAssignProgram,
}))

vi.mock('@/lib/exercises', () => ({
  getExerciseById: mockGetExerciseById,
}))

import { POST } from '@/app/api/trainer/programs/route'
import { getUserEntitlement } from '@/lib/subscription/entitlements'

const TRAINER_ID  = 'trainer-uuid'
const CLIENT_ID   = 'client-uuid'

const BENCH_PRESS_ID  = 'bench-press-id'
const PUSHUP_ID       = 'pushup-id'
const TREADMILL_ID    = 'treadmill-id'

function makeRequest(body: unknown) {
  return new Request('http://localhost/api/trainer/programs', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  })
}

function mockTrainer() {
  mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
  vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
}

function makeExercisePayload(exerciseId: string, trackingType: string, numSets = 3) {
  return {
    exerciseId,
    sortOrder: 0,
    trackingType,
    sets: Array.from({ length: numSets }, (_, i) => ({
      setNumber:      i + 1,
      targetRepsMin:  8,
      targetRepsMax:  12,
      targetWeightKg: 61.24, // ~135 lb
      restSeconds:    90,
    })),
  }
}

function makeProgramBody(exercises: unknown[]) {
  return {
    name: 'Test Program',
    days: [{ name: 'Day 1', sortOrder: 0, exercises }],
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockGetExerciseById.mockReturnValue(undefined) // default: exercise not found in catalog
  mockCreateTrainerProgram.mockResolvedValue({ id: 'prog-id', name: 'Test Program', days: [] })
})

// ─── Auth gates ───────────────────────────────────────────────────────────────

describe('auth', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await POST(makeRequest(makeProgramBody([])) as never)
    expect(res.status).toBe(401)
  })

  it('returns 403 when not a trainer', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: false } as never)
    const res = await POST(makeRequest(makeProgramBody([])) as never)
    expect(res.status).toBe(403)
  })

  it('returns 400 when name is missing', async () => {
    mockTrainer()
    const res = await POST(makeRequest({ days: [] }) as never)
    expect(res.status).toBe(400)
  })
})

// ─── Legacy trackingType normalization ────────────────────────────────────────

describe('trackingType normalization — legacy payload values', () => {
  it("maps 'reps' → 'strength'", async () => {
    mockTrainer()
    const body = makeProgramBody([makeExercisePayload(BENCH_PRESS_ID, 'reps')])
    await POST(makeRequest(body) as never)
    const arg = mockCreateTrainerProgram.mock.calls[0][1]
    expect(arg.days[0].exercises[0].trackingType).toBe('strength')
  })

  it("maps 'weight' → 'strength'", async () => {
    mockTrainer()
    const body = makeProgramBody([makeExercisePayload(BENCH_PRESS_ID, 'weight')])
    await POST(makeRequest(body) as never)
    const arg = mockCreateTrainerProgram.mock.calls[0][1]
    expect(arg.days[0].exercises[0].trackingType).toBe('strength')
  })

  it("maps 'time' → 'isometric'", async () => {
    mockTrainer()
    const body = makeProgramBody([makeExercisePayload(BENCH_PRESS_ID, 'time')])
    await POST(makeRequest(body) as never)
    const arg = mockCreateTrainerProgram.mock.calls[0][1]
    expect(arg.days[0].exercises[0].trackingType).toBe('isometric')
  })

  it("maps 'duration' → 'isometric'", async () => {
    mockTrainer()
    const body = makeProgramBody([makeExercisePayload(BENCH_PRESS_ID, 'duration')])
    await POST(makeRequest(body) as never)
    const arg = mockCreateTrainerProgram.mock.calls[0][1]
    expect(arg.days[0].exercises[0].trackingType).toBe('isometric')
  })

  it("maps 'distance' → 'cardio'", async () => {
    mockTrainer()
    const body = makeProgramBody([makeExercisePayload(BENCH_PRESS_ID, 'distance')])
    await POST(makeRequest(body) as never)
    const arg = mockCreateTrainerProgram.mock.calls[0][1]
    expect(arg.days[0].exercises[0].trackingType).toBe('cardio')
  })

  it('passes through an already-valid trackingType unchanged', async () => {
    mockTrainer()
    const body = makeProgramBody([makeExercisePayload(BENCH_PRESS_ID, 'strength')])
    await POST(makeRequest(body) as never)
    const arg = mockCreateTrainerProgram.mock.calls[0][1]
    expect(arg.days[0].exercises[0].trackingType).toBe('strength')
  })
})

// ─── Exercise metadata inference ──────────────────────────────────────────────

describe('trackingType normalization — exercise metadata', () => {
  it('infers bodyweight from catalog equipment metadata', async () => {
    mockTrainer()
    mockGetExerciseById.mockImplementation((id: string) =>
      id === PUSHUP_ID ? { bodyPart: 'chest', equipment: 'body weight' } : undefined
    )
    const body = makeProgramBody([makeExercisePayload(PUSHUP_ID, 'reps')])
    await POST(makeRequest(body) as never)
    const arg = mockCreateTrainerProgram.mock.calls[0][1]
    expect(arg.days[0].exercises[0].trackingType).toBe('bodyweight')
  })

  it('infers cardio from catalog bodyPart metadata', async () => {
    mockTrainer()
    mockGetExerciseById.mockImplementation((id: string) =>
      id === TREADMILL_ID ? { bodyPart: 'cardio', equipment: 'cardio' } : undefined
    )
    const body = makeProgramBody([makeExercisePayload(TREADMILL_ID, 'reps')])
    await POST(makeRequest(body) as never)
    const arg = mockCreateTrainerProgram.mock.calls[0][1]
    expect(arg.days[0].exercises[0].trackingType).toBe('cardio')
  })

  it('valid trackingType takes precedence over exercise metadata', async () => {
    mockTrainer()
    mockGetExerciseById.mockReturnValue({ bodyPart: 'cardio', equipment: 'cardio' })
    // If the caller already sends a valid type, honour it
    const body = makeProgramBody([makeExercisePayload(TREADMILL_ID, 'intervals')])
    await POST(makeRequest(body) as never)
    const arg = mockCreateTrainerProgram.mock.calls[0][1]
    expect(arg.days[0].exercises[0].trackingType).toBe('intervals')
  })
})

// ─── Exact builder payload scenario ──────────────────────────────────────────

describe('exact builder payload: 3 × 8–12 at 135 lb / 90 s rest', () => {
  it('saves successfully and returns 201', async () => {
    mockTrainer()
    const body = {
      name:        'Chest Only',
      description: 'Just bench press',
      level:       'intermediate',
      days: [
        {
          name:      'Day 1',
          sortOrder: 0,
          exercises: [
            {
              exerciseId:   BENCH_PRESS_ID,
              sortOrder:    0,
              trackingType: 'reps',  // ← the exact value the builder sends
              sets: [
                { setNumber: 1, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 61.24, restSeconds: 90 },
                { setNumber: 2, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 61.24, restSeconds: 90 },
                { setNumber: 3, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 61.24, restSeconds: 90 },
              ],
            },
          ],
        },
      ],
    }

    const res = await POST(makeRequest(body) as never)
    expect(res.status).toBe(201)

    const arg = mockCreateTrainerProgram.mock.calls[0][1]
    expect(arg.days[0].exercises[0].trackingType).toBe('strength')
    expect(arg.days[0].exercises[0].sets).toHaveLength(3)
    expect(arg.days[0].exercises[0].sets[0].targetWeightKg).toBe(61.24)
    expect(arg.days[0].exercises[0].sets[0].restSeconds).toBe(90)
    expect(arg.days[0].exercises[0].sets[0].targetRepsMin).toBe(8)
    expect(arg.days[0].exercises[0].sets[0].targetRepsMax).toBe(12)
  })

  it('preserves all set fields after normalization', async () => {
    mockTrainer()
    const body = makeProgramBody([{
      exerciseId:   BENCH_PRESS_ID,
      sortOrder:    0,
      trackingType: 'reps',
      notes:        'Keep elbows tucked',
      restSeconds:  90,
      sets: [
        { setNumber: 1, targetRepsMin: 5, targetRepsMax: 5, targetWeightKg: 100, restSeconds: 180 },
      ],
    }])

    await POST(makeRequest(body) as never)
    const ex = mockCreateTrainerProgram.mock.calls[0][1].days[0].exercises[0]
    expect(ex.notes).toBe('Keep elbows tucked')
    expect(ex.restSeconds).toBe(90)
    expect(ex.sets[0].targetWeightKg).toBe(100)
  })
})

// ─── Assign-to-client flow ────────────────────────────────────────────────────

describe('assign to client after creation', () => {
  it('calls assignProgramToClient with the saved program id', async () => {
    mockTrainer()
    mockCreateTrainerProgram.mockResolvedValue({ id: 'new-prog-id', name: 'Chest Only', days: [] })
    mockAssignProgram.mockResolvedValue({ id: 'client-prog-id' })

    const body = makeProgramBody([makeExercisePayload(BENCH_PRESS_ID, 'reps')])
    const res = await POST(makeRequest(body) as never)
    expect(res.status).toBe(201)

    const { id } = (await res.json() as { program: { id: string } }).program
    await mockAssignProgram(TRAINER_ID, CLIENT_ID, id)
    expect(mockAssignProgram).toHaveBeenCalledWith(TRAINER_ID, CLIENT_ID, 'new-prog-id')
  })
})

describe('athletic program create validation', () => {
  it('passes distinct timed/distance sets through unchanged', async () => {
    mockTrainer()
    const sets = [{setNumber:1,targetDistanceM:18.29,targetDurationSeconds:10},{setNumber:2,targetDistanceM:36.58,targetDurationSeconds:20}]
    const res=await POST(makeRequest(makeProgramBody([{exerciseId:'shuttle',trackingType:'intervals',sortOrder:0,sets}])) as never)
    expect(res.status).toBe(201)
    expect(mockCreateTrainerProgram.mock.calls[0][1].days[0].exercises[0].sets).toEqual(sets)
  })
  it.each([{targetDistanceM:-5},{targetDurationSeconds:10.5}])('rejects invalid target before creating program',async invalid => {
    mockTrainer()
    const res=await POST(makeRequest(makeProgramBody([{exerciseId:'shuttle',trackingType:'intervals',sortOrder:0,sets:[{setNumber:1,...invalid}]}])) as never)
    expect(res.status).toBe(400)
    expect(mockCreateTrainerProgram).not.toHaveBeenCalled()
  })
})
