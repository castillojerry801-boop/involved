/**
 * Workout calendar schedule tests
 *
 * Covers:
 * - Trainer GET schedule: 401 / 403 / 400 / returns workouts for month / excludes other months
 * - Trainer PATCH workout: 401 / 403 / 400 (bad date) / 404 (not assigned by trainer) / 200 reschedule
 * - Client GET schedule: 401 / 400 / returns own workouts / excludes other users' workouts
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const {
  mockGetUser,
  mockFindManyWorkouts,
  mockFindFirstWorkout,
  mockUpdateWorkout,
  mockCreateWorkout,
  mockFindFirstDay,
  mockPrefetchYmvMeta,
  mockAssertTrainerClientAccess,
} = vi.hoisted(() => ({
  mockGetUser:                   vi.fn(),
  mockFindManyWorkouts:          vi.fn(),
  mockFindFirstWorkout:          vi.fn(),
  mockUpdateWorkout:             vi.fn(),
  mockCreateWorkout:             vi.fn(),
  mockFindFirstDay:              vi.fn(),
  mockPrefetchYmvMeta:           vi.fn(),
  mockAssertTrainerClientAccess: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({ auth: { getUser: mockGetUser } })),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    workout: {
      findMany:  mockFindManyWorkouts,
      findFirst: mockFindFirstWorkout,
      update:    mockUpdateWorkout,
      create:    mockCreateWorkout,
    },
    trainerProgramDay: {
      findFirst: mockFindFirstDay,
    },
  },
}))

vi.mock('@/lib/subscription/entitlements', () => ({
  assertTrainerClientAccess: mockAssertTrainerClientAccess,
}))

vi.mock('@/lib/ymove/resolver', () => ({
  prefetchYmvMeta: mockPrefetchYmvMeta,
}))

vi.mock('@/lib/exercises', () => ({
  getExerciseById: vi.fn(() => null),
}))

import { GET as trainerScheduleGET } from '@/app/api/trainer/clients/[clientId]/schedule/route'
import { PATCH as trainerWorkoutPATCH } from '@/app/api/trainer/clients/[clientId]/workouts/[id]/route'
import { POST as trainerWorkoutPOST } from '@/app/api/trainer/clients/[clientId]/workouts/route'
import { GET as clientScheduleGET } from '@/app/api/training/schedule/route'

// ── Fixtures ──────────────────────────────────────────────────────────────────

const TRAINER_ID  = 'trainer-uuid'
const CLIENT_ID   = 'client-uuid'
const WORKOUT_ID  = 'workout-uuid'
const OTHER_ID    = 'other-uuid'

const WORKOUT_DEC = {
  id: WORKOUT_ID,
  title: 'Chest Day',
  status: 'planned',
  scheduledDate: new Date('2026-12-10T00:00:00Z'),
  completedAt: null,
  assignedById: TRAINER_ID,
  exercises: [],
}

function trainerScheduleRequest(clientId = CLIENT_ID, month = '2026-12') {
  return new Request(`http://localhost/api/trainer/clients/${clientId}/schedule?month=${month}`)
}

function trainerPatchRequest(workoutId = WORKOUT_ID, clientId = CLIENT_ID, body: unknown = { scheduledDate: '2026-12-15' }) {
  return new Request(`http://localhost/api/trainer/clients/${clientId}/workouts/${workoutId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function clientScheduleRequest(month = '2026-12') {
  return new Request(`http://localhost/api/training/schedule?month=${month}`)
}

function trainerScheduleParams(clientId = CLIENT_ID) {
  return { params: Promise.resolve({ clientId }) }
}

function trainerPatchParams(clientId = CLIENT_ID, id = WORKOUT_ID) {
  return { params: Promise.resolve({ clientId, id }) }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockAssertTrainerClientAccess.mockResolvedValue(undefined)
  mockPrefetchYmvMeta.mockResolvedValue(new Map())
  mockFindManyWorkouts.mockResolvedValue([WORKOUT_DEC])
  mockFindFirstWorkout.mockResolvedValue({ id: WORKOUT_ID })
  mockUpdateWorkout.mockResolvedValue({
    id: WORKOUT_ID,
    title: 'Chest Day',
    scheduledDate: new Date('2026-12-15T00:00:00Z'),
  })
})

// ── Trainer GET schedule ──────────────────────────────────────────────────────

describe('trainer GET /api/trainer/clients/[clientId]/schedule', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await trainerScheduleGET(trainerScheduleRequest() as never, trainerScheduleParams())
    expect(res.status).toBe(401)
  })

  it('returns 403 when no active trainer-client relationship', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('FORBIDDEN'))
    const res = await trainerScheduleGET(trainerScheduleRequest() as never, trainerScheduleParams())
    expect(res.status).toBe(403)
  })

  it('returns 400 when month param is missing', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const req = new Request(`http://localhost/api/trainer/clients/${CLIENT_ID}/schedule`)
    const res = await trainerScheduleGET(req as never, trainerScheduleParams())
    expect(res.status).toBe(400)
  })

  it('returns 400 when month param is malformed', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerScheduleGET(trainerScheduleRequest(CLIENT_ID, '12-2026') as never, trainerScheduleParams())
    expect(res.status).toBe(400)
  })

  it('returns workouts for the given month', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerScheduleGET(trainerScheduleRequest() as never, trainerScheduleParams())
    expect(res.status).toBe(200)
    const body = await res.json() as { workouts: { id: string; scheduledDate: string }[] }
    expect(body.workouts).toHaveLength(1)
    expect(body.workouts[0].id).toBe(WORKOUT_ID)
    expect(body.workouts[0].scheduledDate).toBe('2026-12-10')
  })

  it('queries correct date range for the month', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindManyWorkouts.mockResolvedValue([])
    await trainerScheduleGET(trainerScheduleRequest(CLIENT_ID, '2026-12') as never, trainerScheduleParams())
    expect(mockFindManyWorkouts).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: CLIENT_ID,
          scheduledDate: expect.objectContaining({
            gte: new Date('2026-12-01T00:00:00Z'),
            lt: new Date('2027-01-01T00:00:00Z'),
          }),
        }),
      }),
    )
  })

  it('returns 400 for impossible month 2026-13', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerScheduleGET(trainerScheduleRequest(CLIENT_ID, '2026-13') as never, trainerScheduleParams())
    expect(res.status).toBe(400)
  })

  it('returns 400 for impossible month 2026-00', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerScheduleGET(trainerScheduleRequest(CLIENT_ID, '2026-00') as never, trainerScheduleParams())
    expect(res.status).toBe(400)
  })

  it('returns 200 for valid month 2026-12', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindManyWorkouts.mockResolvedValue([])
    const res = await trainerScheduleGET(trainerScheduleRequest(CLIENT_ID, '2026-12') as never, trainerScheduleParams())
    expect(res.status).toBe(200)
  })
})

// ── Trainer PATCH workout ─────────────────────────────────────────────────────

describe('trainer PATCH /api/trainer/clients/[clientId]/workouts/[id]', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await trainerWorkoutPATCH(trainerPatchRequest() as never, trainerPatchParams())
    expect(res.status).toBe(401)
  })

  it('returns 403 when no active trainer-client relationship', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('FORBIDDEN'))
    const res = await trainerWorkoutPATCH(trainerPatchRequest() as never, trainerPatchParams())
    expect(res.status).toBe(403)
  })

  it('returns 400 when scheduledDate is missing', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerWorkoutPATCH(trainerPatchRequest(WORKOUT_ID, CLIENT_ID, {}) as never, trainerPatchParams())
    expect(res.status).toBe(400)
  })

  it('returns 400 when scheduledDate format is invalid', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerWorkoutPATCH(trainerPatchRequest(WORKOUT_ID, CLIENT_ID, { scheduledDate: '15-12-2026' }) as never, trainerPatchParams())
    expect(res.status).toBe(400)
  })

  it('returns 404 when workout was not assigned by this trainer', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindFirstWorkout.mockResolvedValue(null)
    const res = await trainerWorkoutPATCH(trainerPatchRequest() as never, trainerPatchParams())
    expect(res.status).toBe(404)
  })

  it('reschedules workout successfully', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerWorkoutPATCH(trainerPatchRequest() as never, trainerPatchParams())
    expect(res.status).toBe(200)
    const body = await res.json() as { workout: { id: string } }
    expect(body.workout.id).toBe(WORKOUT_ID)
    expect(mockUpdateWorkout).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: WORKOUT_ID },
      data: { scheduledDate: new Date('2026-12-15T00:00:00Z') },
    }))
  })

  it('scopes findFirst to trainer-assigned workouts only', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    await trainerWorkoutPATCH(trainerPatchRequest() as never, trainerPatchParams())
    expect(mockFindFirstWorkout).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: WORKOUT_ID,
        userId: CLIENT_ID,
        assignedById: TRAINER_ID,
      }),
    }))
  })

  it('enforces status=planned in findFirst where clause', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    await trainerWorkoutPATCH(trainerPatchRequest() as never, trainerPatchParams())
    expect(mockFindFirstWorkout).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: 'planned' }),
    }))
  })

  it('returns 404 when workout is in_progress (findFirst returns null for non-planned)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindFirstWorkout.mockResolvedValue(null) // status guard excludes in_progress
    const res = await trainerWorkoutPATCH(trainerPatchRequest() as never, trainerPatchParams())
    expect(res.status).toBe(404)
  })

  it('returns 404 when workout is completed (findFirst returns null for non-planned)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindFirstWorkout.mockResolvedValue(null) // status guard excludes completed
    const res = await trainerWorkoutPATCH(trainerPatchRequest() as never, trainerPatchParams())
    expect(res.status).toBe(404)
  })

  it('returns 400 for impossible date 2026-02-30', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerWorkoutPATCH(
      trainerPatchRequest(WORKOUT_ID, CLIENT_ID, { scheduledDate: '2026-02-30' }) as never,
      trainerPatchParams(),
    )
    expect(res.status).toBe(400)
  })

  it('returns 400 for impossible date 2026-04-31', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerWorkoutPATCH(
      trainerPatchRequest(WORKOUT_ID, CLIENT_ID, { scheduledDate: '2026-04-31' }) as never,
      trainerPatchParams(),
    )
    expect(res.status).toBe(400)
  })

  it('returns 200 for a valid reschedule with planned workout', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerWorkoutPATCH(
      trainerPatchRequest(WORKOUT_ID, CLIENT_ID, { scheduledDate: '2026-12-15' }) as never,
      trainerPatchParams(),
    )
    expect(res.status).toBe(200)
    const body = await res.json() as { workout: { id: string } }
    expect(body.workout.id).toBe(WORKOUT_ID)
  })
})

// ── Client GET schedule ───────────────────────────────────────────────────────

describe('client GET /api/training/schedule', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await clientScheduleGET(clientScheduleRequest() as never)
    expect(res.status).toBe(401)
  })

  it('returns 400 when month param is missing', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const req = new Request('http://localhost/api/training/schedule')
    const res = await clientScheduleGET(req as never)
    expect(res.status).toBe(400)
  })

  it('returns 400 when month param is malformed', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const res = await clientScheduleGET(new Request('http://localhost/api/training/schedule?month=bad') as never)
    expect(res.status).toBe(400)
  })

  it('returns only the authenticated user\'s workouts', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const res = await clientScheduleGET(clientScheduleRequest() as never)
    expect(res.status).toBe(200)
    const body = await res.json() as { workouts: { id: string }[] }
    expect(body.workouts).toHaveLength(1)
    expect(body.workouts[0].id).toBe(WORKOUT_ID)
  })

  it('scopes query to authenticated user id', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    await clientScheduleGET(clientScheduleRequest() as never)
    expect(mockFindManyWorkouts).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: CLIENT_ID }),
    }))
  })

  it('other user\'s workout is not returned (scoped by userId)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: OTHER_ID } } })
    mockFindManyWorkouts.mockResolvedValue([])
    const res = await clientScheduleGET(clientScheduleRequest() as never)
    expect(res.status).toBe(200)
    const body = await res.json() as { workouts: unknown[] }
    expect(body.workouts).toHaveLength(0)
    // The query must use OTHER_ID not CLIENT_ID
    expect(mockFindManyWorkouts).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: OTHER_ID }),
    }))
  })

  it('formats scheduledDate as YYYY-MM-DD string', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const res = await clientScheduleGET(clientScheduleRequest() as never)
    const body = await res.json() as { workouts: { scheduledDate: string }[] }
    expect(body.workouts[0].scheduledDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('returns 400 for impossible month 2026-13', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const res = await clientScheduleGET(new Request('http://localhost/api/training/schedule?month=2026-13') as never)
    expect(res.status).toBe(400)
  })
})

// ── Workout assignment title override ─────────────────────────────────────────

const DAY_FIXTURE = {
  id:        'day-uuid',
  name:      'Monday',
  exercises: [],
}

function trainerWorkoutPostRequest(clientId = CLIENT_ID, body: unknown) {
  return new Request(`http://localhost/api/trainer/clients/${clientId}/workouts`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  })
}

describe('POST /api/trainer/clients/[clientId]/workouts — title override', () => {
  beforeEach(() => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindFirstDay.mockResolvedValue(DAY_FIXTURE)
    mockCreateWorkout.mockResolvedValue({
      id:            'new-workout-uuid',
      title:         'Legs 1',
      scheduledDate: new Date('2026-12-15T00:00:00Z'),
    })
  })

  it('uses provided title instead of day name when title is given', async () => {
    const res = await trainerWorkoutPOST(
      trainerWorkoutPostRequest(CLIENT_ID, {
        trainerProgramId: 'prog-uuid',
        dayId:            'day-uuid',
        scheduledDate:    '2026-12-15',
        title:            'Legs 1',
      }) as never,
      { params: Promise.resolve({ clientId: CLIENT_ID }) },
    )
    expect(res.status).toBe(201)
    expect(mockCreateWorkout).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ title: 'Legs 1' }),
      }),
    )
  })

  it('falls back to day name when no title is provided', async () => {
    const res = await trainerWorkoutPOST(
      trainerWorkoutPostRequest(CLIENT_ID, {
        trainerProgramId: 'prog-uuid',
        dayId:            'day-uuid',
        scheduledDate:    '2026-12-15',
        // no title
      }) as never,
      { params: Promise.resolve({ clientId: CLIENT_ID }) },
    )
    expect(res.status).toBe(201)
    expect(mockCreateWorkout).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ title: 'Monday' }),
      }),
    )
  })

  it('trims whitespace from provided title', async () => {
    await trainerWorkoutPOST(
      trainerWorkoutPostRequest(CLIENT_ID, {
        trainerProgramId: 'prog-uuid',
        dayId:            'day-uuid',
        title:            '  Legs 1  ',
      }) as never,
      { params: Promise.resolve({ clientId: CLIENT_ID }) },
    )
    expect(mockCreateWorkout).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ title: 'Legs 1' }),
      }),
    )
  })
})

describe('trainer athletic workout scheduling', () => {
  it('copies each round distance and time into the assigned workout',async () => {
    mockGetUser.mockResolvedValue({data:{user:{id:TRAINER_ID}}})
    mockAssertTrainerClientAccess.mockResolvedValue(undefined)
    const sets=[{setNumber:1,setType:'warmup',targetDistanceM:18.29,targetDurationSeconds:10,restSeconds:0},{setNumber:2,setType:'working',targetDistanceM:36.58,targetDurationSeconds:20,restSeconds:30}]
    mockFindFirstDay.mockResolvedValue({...DAY_FIXTURE,exercises:[{exerciseId:'shuttle',trackingType:'intervals',sets}]})
    mockCreateWorkout.mockResolvedValue({id:'new',title:'Speed'})
    const res=await trainerWorkoutPOST(trainerWorkoutPostRequest(CLIENT_ID,{trainerProgramId:'prog',dayId:'day'}) as never,{params:Promise.resolve({clientId:CLIENT_ID})})
    expect(res.status).toBe(201)
    const data=mockCreateWorkout.mock.calls[0][0].data
    expect(data.assignedById).toBe(TRAINER_ID)
    expect(data.exercises.create[0].sets.create).toMatchObject(sets)
  })
})
