import { describe, it, expect, vi, beforeEach } from 'vitest'
import { workoutContentHash } from '../../lib/importers/fingerprint'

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
      updateMany: vi.fn(),
    },
    workout: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
    },
  },
}))

vi.mock('@/lib/training/pr-reconciliation', () => ({
  reconcilePRsForImportedWorkout: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/training/delete-workout', () => ({
  deleteWorkoutWithReconciliation: vi.fn().mockResolvedValue({ ok: true }),
}))

import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { reconcilePRsForImportedWorkout } from '@/lib/training/pr-reconciliation'
import { deleteWorkoutWithReconciliation } from '@/lib/training/delete-workout'
import { POST } from '../../app/api/training/import/batch/route'
import { DELETE, PATCH } from '../../app/api/training/import/batch/[batchId]/route'
import { NextRequest } from 'next/server'

const mockCreateClient = vi.mocked(createClient)
const mockDb = prisma as unknown as {
  ymoveExerciseCatalog: { findMany: ReturnType<typeof vi.fn> }
  customExercise: { findMany: ReturnType<typeof vi.fn> }
  importBatch: {
    findFirst: ReturnType<typeof vi.fn>
    create: ReturnType<typeof vi.fn>
    update: ReturnType<typeof vi.fn>
    updateMany: ReturnType<typeof vi.fn>
  }
  workout: {
    findFirst: ReturnType<typeof vi.fn>
    findMany: ReturnType<typeof vi.fn>
    create: ReturnType<typeof vi.fn>
  }
}
const mockReconcile = vi.mocked(reconcilePRsForImportedWorkout)
const mockDeleteWorkout = vi.mocked(deleteWorkoutWithReconciliation)

// Three disjoint identity spaces:
//   ymv:UUID  → YMove catalog exercise
//   bare UUID → custom exercise owned by user
const YMV_BARE_ID      = '550e8400-e29b-41d4-a716-446655440000'
const YMV_EXERCISE_ID  = `ymv:${YMV_BARE_ID}`   // as passed in resolvedExerciseId
const CUSTOM_EXERCISE_ID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890'  // bare UUID

function makeAuth(userId = 'user-1') {
  mockCreateClient.mockResolvedValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: userId } } }) },
  } as never)
}

function makeRequest(body: unknown, url = 'http://localhost/api/training/import/batch') {
  return new NextRequest(url, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })
}

function makePatchRequest(body: unknown, batchId: string) {
  return new NextRequest(`http://localhost/api/training/import/batch/${batchId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })
}

function makeDeleteRequest(batchId: string) {
  return new NextRequest(`http://localhost/api/training/import/batch/${batchId}`, {
    method: 'DELETE',
  })
}

const VALID_WORKOUT = {
  sourceId: 'abc1234567890abc',
  contentHash: 'client-supplied-hash-ignored',  // server recomputes — this value is ignored
  rawSourceTimestamp: '2024-06-01 09:00:00',
  title: 'Push Day',
  startedAt: new Date('2024-06-01T09:00:00Z').toISOString(),
  endedAt: null,
  durationSecs: null,
  notes: null,
  exercises: [
    {
      sourceName: 'Bench Press',
      resolvedExerciseId: YMV_EXERCISE_ID,
      trackingType: 'strength',
      sets: [{ order: 1, weightKg: 100, reps: 8, durationSecs: null, distanceM: null, rpe: 8, notes: null, setType: 'working' }],
    },
  ],
}

// Server-computed content hash from VALID_WORKOUT's exercise data.
// Used to assert that the batch route stores a server-computed hash, not the client's.
const VALID_WORKOUT_SERVER_HASH = workoutContentHash({
  rawSourceTimestamp: VALID_WORKOUT.rawSourceTimestamp,
  name: VALID_WORKOUT.title,
  exercises: [{
    sourceName: 'Bench Press',
    sets: [{ order: 1, weightKg: 100, reps: 8, durationSecs: null, distanceM: null, setType: 'working', rpe: 8 }],
  }],
})

beforeEach(() => {
  vi.clearAllMocks()
  // verifyYmvIds queries by ymoveId (bare UUID) — mock returns the bare UUID
  mockDb.ymoveExerciseCatalog.findMany.mockResolvedValue([{ ymoveId: YMV_BARE_ID }])
  mockDb.customExercise.findMany.mockResolvedValue([])
  mockDb.importBatch.findFirst.mockResolvedValue(null)
  mockDb.importBatch.create.mockResolvedValue({ id: 'batch-1' })
  mockDb.importBatch.update.mockResolvedValue({})
  // updateMany used by DELETE for transactional rollback claiming; count: 1 = claim succeeded
  mockDb.importBatch.updateMany.mockResolvedValue({ count: 1 })
  // No existing workout by default (no conflict)
  mockDb.workout.findFirst.mockResolvedValue(null)
  mockDb.workout.findMany.mockResolvedValue([])
  mockDb.workout.create.mockResolvedValue({ id: 'workout-1', completedAt: new Date('2024-06-01T09:00:00Z') })
})

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/training/import/batch
// ─────────────────────────────────────────────────────────────────────────────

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
    const workouts = Array.from({ length: 26 }, (_, i) => ({ ...VALID_WORKOUT, sourceId: `id${i}`.padEnd(16, '0') }))
    const res = await POST(makeRequest({ format: 'hevy', workouts }))
    expect(res.status).toBe(400)
  })
})

describe('POST /api/training/import/batch — exercise ownership', () => {
  it('returns 403 for non-existent ymv: exercise', async () => {
    makeAuth()
    // verifyYmvIds returns false when found.length < bareIds.length
    mockDb.ymoveExerciseCatalog.findMany.mockResolvedValue([])
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(403)
  })

  it('returns 403 when custom exercise belongs to another user', async () => {
    makeAuth('user-1')
    const customWorkout = {
      ...VALID_WORKOUT,
      exercises: [{ ...VALID_WORKOUT.exercises[0], resolvedExerciseId: CUSTOM_EXERCISE_ID }],
    }
    mockDb.ymoveExerciseCatalog.findMany.mockResolvedValue([])
    mockDb.customExercise.findMany.mockResolvedValue([{ id: CUSTOM_EXERCISE_ID, userId: 'other-user' }])
    const res = await POST(makeRequest({ format: 'hevy', workouts: [customWorkout] }))
    expect(res.status).toBe(403)
  })

  it('returns 403 for non-existent custom exercise', async () => {
    makeAuth()
    const customWorkout = {
      ...VALID_WORKOUT,
      exercises: [{ ...VALID_WORKOUT.exercises[0], resolvedExerciseId: CUSTOM_EXERCISE_ID }],
    }
    mockDb.ymoveExerciseCatalog.findMany.mockResolvedValue([])
    mockDb.customExercise.findMany.mockResolvedValue([])
    const res = await POST(makeRequest({ format: 'hevy', workouts: [customWorkout] }))
    expect(res.status).toBe(403)
  })

  it('returns 403 for unrecognized exercise ID format', async () => {
    makeAuth()
    const badIdWorkout = {
      ...VALID_WORKOUT,
      exercises: [{ ...VALID_WORKOUT.exercises[0], resolvedExerciseId: 'not-a-valid-id' }],
    }
    const res = await POST(makeRequest({ format: 'hevy', workouts: [badIdWorkout] }))
    expect(res.status).toBe(403)
  })

  it('allows ymv:-prefixed catalog exercises', async () => {
    makeAuth()
    // Default mock: returns { ymoveId: YMV_BARE_ID } — verifyYmvIds returns true
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(201)
  })

  it('allows the user\'s own custom exercise (bare UUID)', async () => {
    makeAuth('user-1')
    const customWorkout = {
      ...VALID_WORKOUT,
      exercises: [{ ...VALID_WORKOUT.exercises[0], resolvedExerciseId: CUSTOM_EXERCISE_ID }],
    }
    mockDb.ymoveExerciseCatalog.findMany.mockResolvedValue([])
    mockDb.customExercise.findMany.mockResolvedValue([{ id: CUSTOM_EXERCISE_ID, userId: 'user-1' }])
    const res = await POST(makeRequest({ format: 'hevy', workouts: [customWorkout] }))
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
  it('creates a new batch with status "processing" and returns batchId', async () => {
    makeAuth()
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(201)
    const data = await res.json() as { batchId: string; imported: number }
    expect(data.batchId).toBe('batch-1')
    expect(data.imported).toBe(1)
    // Verify batch was created with 'processing' status (not 'in_progress')
    expect(mockDb.importBatch.create.mock.calls[0][0]).toMatchObject({ data: { status: 'processing' } })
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
    const createCall = mockDb.workout.create.mock.calls[0][0] as { data: { exercises: { create: unknown[] } } }
    expect(createCall.data.exercises.create).toHaveLength(1)
  })

  it('stores server-computed importContentHash (ignores client-supplied hash)', async () => {
    makeAuth()
    await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    const createCall = mockDb.workout.create.mock.calls[0][0] as { data: { importContentHash: string } }
    // Must equal the server-computed hash, NOT VALID_WORKOUT.contentHash ('client-supplied-hash-ignored')
    expect(createCall.data.importContentHash).toBe(VALID_WORKOUT_SERVER_HASH)
    expect(createCall.data.importContentHash).not.toBe('client-supplied-hash-ignored')
  })
})

describe('POST /api/training/import/batch — conflict detection', () => {
  it('skips a true duplicate silently (same sourceId, server hash matches stored hash)', async () => {
    makeAuth()
    // The stored hash must match what the server would compute from this workout's data
    mockDb.workout.findFirst.mockResolvedValue({
      id: 'existing-1',
      importContentHash: VALID_WORKOUT_SERVER_HASH,
    })
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(201)
    const data = await res.json() as { skipped: number; conflicts: string[] }
    expect(data.skipped).toBe(1)
    expect(data.conflicts).toHaveLength(0)
    expect(mockDb.workout.create).not.toHaveBeenCalled()
  })

  it('flags a conflict when same sourceId but different contentHash (weights changed)', async () => {
    makeAuth()
    mockDb.workout.findFirst.mockResolvedValue({
      id: 'existing-1',
      importContentHash: 'differenthash123',  // differs from VALID_WORKOUT.contentHash
    })
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(201)
    const data = await res.json() as { skipped: number; conflicts: string[] }
    expect(data.skipped).toBe(1)
    expect(data.conflicts).toContain(VALID_WORKOUT.sourceId)
    expect(mockDb.workout.create).not.toHaveBeenCalled()
  })
})

describe('POST /api/training/import/batch — PR reconciliation', () => {
  it('counts the workout as imported even when PR reconciliation fails', async () => {
    makeAuth()
    mockReconcile.mockRejectedValueOnce(new Error('PR store locked'))
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(201)
    const data = await res.json() as { imported: number; prErrors: string[] }
    expect(data.imported).toBe(1)
    expect(data.prErrors[0]).toMatch(/PR reconciliation failed/)
  })
})

describe('POST /api/training/import/batch — finalized batch', () => {
  it('returns 409 when continuing a completed batch', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: 'batch-done', status: 'completed' })
    const res = await POST(makeRequest({ format: 'hevy', batchId: 'batch-done', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(409)
  })

  it('returns 409 when continuing a rolled_back batch', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: 'batch-rb', status: 'rolled_back' })
    const res = await POST(makeRequest({ format: 'hevy', batchId: 'batch-rb', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(409)
  })

  it('returns 409 when continuing a failed batch', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: 'batch-failed', status: 'failed' })
    const res = await POST(makeRequest({ format: 'hevy', batchId: 'batch-failed', workouts: [VALID_WORKOUT] }))
    expect(res.status).toBe(409)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// PATCH /api/training/import/batch/[batchId]
// ─────────────────────────────────────────────────────────────────────────────

describe('PATCH /api/training/import/batch/[batchId] — state machine', () => {
  const batchId = 'batch-1'
  const paramsStub = { params: Promise.resolve({ batchId }) }

  it('allows processing → completed transition', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: batchId, status: 'processing' })
    mockDb.importBatch.update.mockResolvedValue({ id: batchId, status: 'completed', importedCount: 3, skippedCount: 0, totalWorkouts: 3 })
    const res = await PATCH(makePatchRequest({ status: 'completed' }, batchId), paramsStub)
    expect(res.status).toBe(200)
    const data = await res.json() as { batch: { status: string } }
    expect(data.batch.status).toBe('completed')
  })

  it('rejects completing an already-completed batch (409)', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: batchId, status: 'completed' })
    const res = await PATCH(makePatchRequest({ status: 'completed' }, batchId), paramsStub)
    expect(res.status).toBe(409)
  })

  it('rejects completing a rolled_back batch (409)', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: batchId, status: 'rolled_back' })
    const res = await PATCH(makePatchRequest({ status: 'completed' }, batchId), paramsStub)
    expect(res.status).toBe(409)
  })

  it('rejects setting an arbitrary status via PATCH (400)', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: batchId, status: 'processing' })
    const res = await PATCH(makePatchRequest({ status: 'pending' }, batchId), paramsStub)
    expect(res.status).toBe(400)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /api/training/import/batch/[batchId]
// ─────────────────────────────────────────────────────────────────────────────

describe('DELETE /api/training/import/batch/[batchId] — honest rollback', () => {
  const batchId = 'batch-1'
  const paramsStub = { params: Promise.resolve({ batchId }) }

  it('marks batch rolled_back only when all workouts are deleted', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: batchId, status: 'processing' })
    mockDb.workout.findMany.mockResolvedValue([{ id: 'w-1' }, { id: 'w-2' }])
    mockDeleteWorkout.mockResolvedValue({ ok: true })

    const req = makeDeleteRequest(batchId) as unknown as NextRequest
    const res = await DELETE(req, paramsStub)
    expect(res.status).toBe(200)
    expect(mockDb.importBatch.update.mock.calls[0][0]).toMatchObject({
      data: { status: 'rolled_back' },
    })
  })

  it('returns 500 and leaves batch un-rolled-back when a deletion fails', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: batchId, status: 'processing' })
    mockDb.workout.findMany.mockResolvedValue([{ id: 'w-1' }, { id: 'w-2' }])
    mockDeleteWorkout
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: 'DB timeout' })

    const req = makeDeleteRequest(batchId) as unknown as NextRequest
    const res = await DELETE(req, paramsStub)
    expect(res.status).toBe(500)
    const data = await res.json() as { deleted: number; remaining: number; errors: string[] }
    expect(data.deleted).toBe(1)
    expect(data.remaining).toBe(1)
    expect(data.errors[0]).toMatch(/w-2/)

    // Must NOT have marked rolled_back
    const updateCalls = mockDb.importBatch.update.mock.calls
    for (const call of updateCalls) {
      expect((call[0] as { data: { status?: string } }).data.status).not.toBe('rolled_back')
    }
  })

  it('returns 409 when batch is already rolled_back', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: batchId, status: 'rolled_back' })
    const req = makeDeleteRequest(batchId) as unknown as NextRequest
    const res = await DELETE(req, paramsStub)
    expect(res.status).toBe(409)
  })

  it('allows rollback of a completed batch (200)', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: batchId, status: 'completed' })
    mockDb.workout.findMany.mockResolvedValue([{ id: 'w-1' }])
    mockDeleteWorkout.mockResolvedValue({ ok: true })
    const req = makeDeleteRequest(batchId) as unknown as NextRequest
    const res = await DELETE(req, paramsStub)
    expect(res.status).toBe(200)
    expect(mockDb.importBatch.update.mock.calls[0][0]).toMatchObject({
      data: { status: 'rolled_back' },
    })
  })

  it('allows rollback of a failed batch (200)', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: batchId, status: 'failed' })
    mockDb.workout.findMany.mockResolvedValue([])
    const req = makeDeleteRequest(batchId) as unknown as NextRequest
    const res = await DELETE(req, paramsStub)
    expect(res.status).toBe(200)
  })

  it('uses transactional claiming — claims via updateMany before deleting workouts', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: batchId, status: 'processing' })
    mockDb.workout.findMany.mockResolvedValue([])
    const req = makeDeleteRequest(batchId) as unknown as NextRequest
    await DELETE(req, paramsStub)
    expect(mockDb.importBatch.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: batchId, status: { in: expect.arrayContaining(['processing', 'completed', 'failed']) } }),
        data: { status: 'rolling_back' },
      })
    )
  })

  it('returns 409 when concurrent rollback races (updateMany count = 0)', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: batchId, status: 'processing' })
    mockDb.importBatch.updateMany.mockResolvedValue({ count: 0 })  // lost the race
    const req = makeDeleteRequest(batchId) as unknown as NextRequest
    const res = await DELETE(req, paramsStub)
    expect(res.status).toBe(409)
    expect(mockDb.workout.findMany).not.toHaveBeenCalled()
  })

  it('marks rollback_partial when some deletions fail and does NOT mark rolled_back', async () => {
    makeAuth()
    mockDb.importBatch.findFirst.mockResolvedValue({ id: batchId, status: 'processing' })
    mockDb.workout.findMany.mockResolvedValue([{ id: 'w-1' }, { id: 'w-2' }])
    mockDeleteWorkout
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: 'locked' })
    const req = makeDeleteRequest(batchId) as unknown as NextRequest
    const res = await DELETE(req, paramsStub)
    expect(res.status).toBe(500)
    expect(mockDb.importBatch.update.mock.calls[0][0]).toMatchObject({
      data: { status: 'rollback_partial' },
    })
    // Must NOT have marked rolled_back
    for (const call of mockDb.importBatch.update.mock.calls) {
      expect((call[0] as { data: { status?: string } }).data.status).not.toBe('rolled_back')
    }
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Blocker 5: Upfront payload validation
// ─────────────────────────────────────────────────────────────────────────────

describe('POST /api/training/import/batch — upfront payload validation (Blocker 5)', () => {
  it('returns 400 for workouts: [null] without creating a batch', async () => {
    makeAuth()
    const res = await POST(makeRequest({ format: 'hevy', workouts: [null] }))
    expect(res.status).toBe(400)
    const data = await res.json() as { error: string }
    expect(data.error).toMatch(/null/i)
    expect(mockDb.importBatch.create).not.toHaveBeenCalled()
  })

  it('returns 400 when a workout item is a primitive string', async () => {
    makeAuth()
    const res = await POST(makeRequest({ format: 'hevy', workouts: ['not-an-object'] }))
    expect(res.status).toBe(400)
    expect(mockDb.importBatch.create).not.toHaveBeenCalled()
  })

  it('returns 400 when exercises is not an array', async () => {
    makeAuth()
    const badWorkout = { ...VALID_WORKOUT, exercises: 'invalid' }
    const res = await POST(makeRequest({ format: 'hevy', workouts: [badWorkout] }))
    expect(res.status).toBe(400)
    expect(mockDb.importBatch.create).not.toHaveBeenCalled()
  })

  it('returns 400 for a mixed array [null, validWorkout]', async () => {
    makeAuth()
    const res = await POST(makeRequest({ format: 'hevy', workouts: [null, VALID_WORKOUT] }))
    expect(res.status).toBe(400)
    expect(mockDb.importBatch.create).not.toHaveBeenCalled()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Blocker 3: Server-side content hash
// ─────────────────────────────────────────────────────────────────────────────

describe('POST /api/training/import/batch — server-side content hash (Blocker 3)', () => {
  it('server ignores client contentHash and stores its own computed hash', async () => {
    makeAuth()
    // Submit with a totally fake contentHash — server must not trust it
    const tampered = { ...VALID_WORKOUT, contentHash: 'aaaaaaaaaaaaaaaa' }
    await POST(makeRequest({ format: 'hevy', workouts: [tampered] }))
    const createCall = mockDb.workout.create.mock.calls[0][0] as { data: { importContentHash: string } }
    expect(createCall.data.importContentHash).toBe(VALID_WORKOUT_SERVER_HASH)
    expect(createCall.data.importContentHash).not.toBe('aaaaaaaaaaaaaaaa')
  })

  it('conflict detection uses server hash — same data does not trigger conflict', async () => {
    makeAuth()
    // Stored hash matches server-computed hash → no conflict
    mockDb.workout.findFirst.mockResolvedValue({
      id: 'existing-1',
      importContentHash: VALID_WORKOUT_SERVER_HASH,
    })
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    const data = await res.json() as { conflicts: string[] }
    expect(data.conflicts).toHaveLength(0)
  })

  it('conflict detection uses server hash — changed data triggers conflict', async () => {
    makeAuth()
    // Stored hash does NOT match server-computed hash from new data → conflict
    mockDb.workout.findFirst.mockResolvedValue({
      id: 'existing-1',
      importContentHash: 'deadbeef12345678',  // from previous import with different weights
    })
    const res = await POST(makeRequest({ format: 'hevy', workouts: [VALID_WORKOUT] }))
    const data = await res.json() as { conflicts: string[] }
    expect(data.conflicts).toContain(VALID_WORKOUT.sourceId)
  })
})
