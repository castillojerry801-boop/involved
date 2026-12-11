/**
 * Workout detail API tests (for the schedule preview feature)
 *
 * Covers GET /api/workouts/[id]:
 * - 401 when unauthenticated
 * - 404 when workout belongs to a different user
 * - 200 with exercises and sets for the workout owner
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const { mockGetUser, mockFindFirstWorkout, mockFindManyExercises } = vi.hoisted(() => ({
  mockGetUser:          vi.fn(),
  mockFindFirstWorkout: vi.fn(),
  mockFindManyExercises: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({ auth: { getUser: mockGetUser } })),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    workout: {
      findFirst: mockFindFirstWorkout,
      update:    vi.fn(),
      delete:    vi.fn(),
    },
    workoutExercise: {
      findMany: mockFindManyExercises,
    },
  },
}))

vi.mock('@/lib/ymove/resolver', () => ({
  resolveExerciseMeta: vi.fn(() => Promise.resolve({ name: 'Squat', ymoveId: null })),
}))

vi.mock('@/lib/health/link-workout', () => ({
  linkOrCreateHealthActivity: vi.fn(),
}))

import { GET } from '@/app/api/workouts/[id]/route'

// ── Fixtures ──────────────────────────────────────────────────────────────────

const USER_ID    = 'user-uuid'
const OTHER_ID   = 'other-uuid'
const WORKOUT_ID = 'workout-uuid'

const SET_FIXTURE = {
  setNumber:            1,
  setType:              'working',
  targetReps:           10,
  targetRepsMin:        8,
  targetRepsMax:        12,
  targetWeightKg:       '80',
  targetDurationSeconds: null,
  targetDistanceM:      null,
  restSeconds:          90,
  completed:            false,
  actualReps:           null,
  actualWeightKg:       null,
  actualDurationSeconds: null,
  actualDistanceM:      null,
  rpe:                  null,
  rir:                  null,
}

const EXERCISE_FIXTURE = {
  id:           'ex-uuid',
  exerciseId:   42,
  order:        0,
  notes:        null,
  restSeconds:  60,
  trackingType: 'reps_weight',
  targetSets:   3,
  sets:         [SET_FIXTURE],
}

const WORKOUT_FIXTURE = {
  id:        WORKOUT_ID,
  userId:    USER_ID,
  title:     'Leg Day',
  status:    'planned',
  notes:     null,
  startedAt: null,
  completedAt: null,
  exercises: [EXERCISE_FIXTURE],
}

function makeRequest(workoutId = WORKOUT_ID) {
  return new Request(`http://localhost/api/workouts/${workoutId}`)
}

function makeParams(id = WORKOUT_ID) {
  return { params: Promise.resolve({ id }) }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockFindManyExercises.mockResolvedValue([])
})

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('GET /api/workouts/[id]', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await GET(makeRequest() as never, makeParams())
    expect(res.status).toBe(401)
  })

  it('returns 404 when workout belongs to a different user', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: OTHER_ID } } })
    mockFindFirstWorkout.mockResolvedValue(null)
    const res = await GET(makeRequest() as never, makeParams())
    expect(res.status).toBe(404)
  })

  it('scopes findFirst to the authenticated user id', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } })
    mockFindFirstWorkout.mockResolvedValue(WORKOUT_FIXTURE)
    await GET(makeRequest() as never, makeParams())
    expect(mockFindFirstWorkout).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: USER_ID }),
      }),
    )
  })

  it('returns 200 with exercises and sets for the workout owner', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } })
    mockFindFirstWorkout.mockResolvedValue(WORKOUT_FIXTURE)
    const res = await GET(makeRequest() as never, makeParams())
    expect(res.status).toBe(200)
    const body = await res.json() as { workout: { id: string; exercises: Array<{ id: string; sets: unknown[] }> } }
    expect(body.workout.id).toBe(WORKOUT_ID)
    expect(body.workout.exercises).toHaveLength(1)
    expect(body.workout.exercises[0].id).toBe('ex-uuid')
    expect(body.workout.exercises[0].sets).toHaveLength(1)
  })

  it('returns workout title and notes', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } })
    mockFindFirstWorkout.mockResolvedValue({ ...WORKOUT_FIXTURE, notes: 'Focus on form' })
    const res = await GET(makeRequest() as never, makeParams())
    const body = await res.json() as { workout: { title: string; notes: string } }
    expect(body.workout.title).toBe('Leg Day')
    expect(body.workout.notes).toBe('Focus on form')
  })

  it('does not return another user\'s workout (enforced by userId scope)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: OTHER_ID } } })
    mockFindFirstWorkout.mockResolvedValue(null)
    const res = await GET(makeRequest() as never, makeParams())
    expect(res.status).toBe(404)
    expect(mockFindFirstWorkout).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: WORKOUT_ID, userId: OTHER_ID }),
      }),
    )
  })
})
