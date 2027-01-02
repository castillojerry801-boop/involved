import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    ymoveExerciseCatalog: { findMany: vi.fn() },
    customExercise: { findMany: vi.fn() },
    importBatch: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    workout: { create: vi.fn() },
  },
}))

vi.mock('@/lib/training/pr-reconciliation', () => ({
  reconcilePRsForImportedWorkout: vi.fn().mockResolvedValue(undefined),
}))

import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { POST } from '../../app/api/training/import/batch/route'
import { NextRequest } from 'next/server'

const mockCreateClient = vi.mocked(createClient)
const mockDb = prisma as unknown as {
  ymoveExerciseCatalog: { findMany: ReturnType<typeof vi.fn> }
  customExercise: { findMany: ReturnType<typeof vi.fn> }
  importBatch: { findFirst: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> }
  workout: { create: ReturnType<typeof vi.fn> }
}

function makeAuth(userId = 'user-1') {
  mockCreateClient.mockResolvedValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: userId } } }) },
  } as never)
}

function makeRequest(body: unknown) {
  return new NextRequest('http://localhost/api/training/import/batch', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })
}

const CATALOG_EXERCISE_ID = 'cat-exercise-1'
const CUSTOM_EXERCISE_ID  = 'custom-ex-1'

const VALID_WORKOUT = {
  sourceId: 'abc1234567890abc',
  title: 'Push Day',
  startedAt: new Date('2024-06-01T09:00:00Z').toISOString(),
  endedAt: null,
  durationSecs: null,
  notes: null,
  exercises: [
    {
      sourceName: 'Bench Press',
      resolvedExerciseId: CATALOG_EXERCISE_ID,
      trackingType: 'strength',
      sets: [{ order: 1, weightKg: 100, reps: 8, durationSecs: null, distanceM: null, rpe: 8, notes: null, setType: 'working' }],
    },
  ],
}

beforeEach(() => {
  vi.clearAllMocks()
  mockDb.ymoveExerciseCatalog.findMany.mockResolvedValue([{ id: CATALOG_EXERCISE_ID }])
  mockDb.customExercise.findMany.mockResolvedValue([])
  mockDb.importBatch.create.mockResolvedValue({ id: 'batch-1' })
  mockDb.importBatch.update.mockResolvedValue({})
  mockDb.workout.create.mockResolvedValue({ id: 'workout-1', completedAt: new Date('2024-06-01T09:00:00Z') })
})

describe('POST /api/training/import/batch — auth', () => {
  it('returns 401 when unauthenticated', async () => {
    mockCreateClient.mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) },
    } as never)
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(401)
  })
})

describe('POST /api/training/import/batch — validation', () => {
  it('returns 400 for invalid format', async () => {
    makeAuth()
    const res = await POST(makeRequest({ format: 'garmin', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(400)
  })

  it('returns 400 when workouts is not an array', async () => {
    makeAuth()
    const res = await POST(makeRequest({ format: 'hevy', workouts: 'not-array' }))
    expect(res.status).toBe(400)
  })

  it('returns 400 when chunk exceeds 25 workouts', async () => {
    makeAuth()
    const workouts = Array.from({ length: 26 }, (_, i) => ({ ...VALID_WORKOUT, sourceId: `id${i}` }))
    const res = await POST(makeRequest({ format: 'hevy', workouts }))
    expect(res.status).toBe(400)
  })
})

describe('POST /api/training/import/batch — exercise ownership', () => {
  it('returns 403 when exerciseId belongs to another user', async () => {
    makeAuth('user-1')
    mockDb.ymoveExerciseCatalog.findMany.mockResolvedValue([])
    mockDb.customExercise.findMany.mockResolvedValue([{ id: CATALOG_EXERCISE_ID, userId: 'other-user' }])
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(403)
  })

  it('returns 403 for non-existent exerciseId', async () => {
    makeAuth()
    mockDb.ymoveExerciseCatalog.findMany.mockResolvedValue([])
    mockDb.customExercise.findMany.mockResolvedValue([])
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(403)
  })

  it('allows catalog exercises (userId implicit null)', async () => {
    makeAuth()
    mockDb.ymoveExerciseCatalog.findMany.mockResolvedValue([{ id: CATALOG_EXERCISE_ID }])
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(201)
  })

  it('allows the user\'s own custom exercise', async () => {
    makeAuth('user-1')
    mockDb.ymoveExerciseCatalog.findMany.mockResolvedValue([])
    mockDb.customExercise.findMany.mockResolvedValue([{ id: CATALOG_EXERCISE_ID, userId: 'user-1' }])
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(201)
  })
})

describe('POST /api/training/import/batch — date validation', () => {
  it('skips future-dated workouts without failing the whole batch', async () => {
    makeAuth()
    const futureWorkout = { ...VALID_WORKOUT, sourceId: 'future123456789a', startedAt: '2099-01-01T00:00:00Z' }
    const res = await POST(makeRequest({ format: 'hevy', workouts: [futureWorkout] }))
    expect(res.status).toBe(201)
    const data = await res.json() as { skipped: number; errors: string[] }
    expect(data.skipped).toBe(1)
    expect(data.errors[0]).toMatch(/future/i)
  })

  it('accepts past-dated workouts', async () => {
    makeAuth()
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(201)
    const data = await res.json() as { imported: number }
    expect(data.imported).toBe(1)
  })
})

describe('POST /api/training/import/batch — successful import', () => {
  it('creates a new batch and returns batchId', async () => {
    makeAuth()
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(201)
    const data = await res.json() as { batchId: string; imported: number }
    expect(data.batchId).toBe('batch-1')
    expect(data.imported).toBe(1)
  })

  it('skips exercises without a resolvedExerciseId', async () => {
    makeAuth()
    const workoutWithUnresolved = {
      ...VALID_WORKOUT,
      exercises: [
        ...VALID_WORKOUT.exercises,
        { sourceName: 'Unknown Move', sets: [{ order: 1, weightKg: 50, reps: 10, durationSecs: null, distanceM: null, rpe: null, notes: null, setType: 'working' }] },
      ],
    }
    const res = await POST(makeRequest({ format: 'hevy', workouts: [workoutWithUnresolved] }))
    expect(res.status).toBe(201)
    // Workout should still import, just without the unresolved exercise
    const createCall = mockDb.workout.create.mock.calls[0][0] as { data: { exercises: { create: unknown[] } } }
    expect(createCall.data.exercises.create).toHaveLength(1)
  })
})
