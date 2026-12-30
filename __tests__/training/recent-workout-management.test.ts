import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PATCH, DELETE } from '@/app/api/workouts/[id]/route'

// ─── Mocks ────────────────────────────────────────────────────────────────────

const f = vi.hoisted(() => ({
  auth: vi.fn(),
  find: vi.fn(),
  update: vi.fn(),
  del: vi.fn(),
  prFindMany: vi.fn(),
  prFindFirst: vi.fn(),
  prDeleteMany: vi.fn(),
  prCreate: vi.fn(),
  haDeleteMany: vi.fn(),
  setsFindMany: vi.fn(),
  tx: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: f.auth } }) }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    workout: { findFirst: f.find, update: f.update, delete: f.del },
    personalRecord: {
      findMany: f.prFindMany,
      findFirst: f.prFindFirst,
      deleteMany: f.prDeleteMany,
      create: f.prCreate,
    },
    healthActivity: { deleteMany: f.haDeleteMany },
    workoutSet: { findMany: f.setsFindMany },
    $transaction: f.tx,
  },
}))
vi.mock('@/lib/ymove/resolver', () => ({ resolveExerciseMeta: vi.fn(async () => null) }))
vi.mock('@/lib/health/link-workout', () => ({ linkOrCreateHealthActivity: vi.fn() }))

const OWNER = 'user-owner-uuid'
const OTHER = 'user-other-uuid'
const WORKOUT_ID = 'w1-workout-uuid'
const EXERCISE_ID = 'exercise-uuid-001'
const params = { params: Promise.resolve({ id: WORKOUT_ID }) }

function patchReq(body: unknown) {
  return new NextRequest(`http://localhost/api/workouts/${WORKOUT_ID}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

function deleteReq() {
  return new NextRequest(`http://localhost/api/workouts/${WORKOUT_ID}`, { method: 'DELETE' })
}

const baseWorkout = {
  id: WORKOUT_ID,
  userId: OWNER,
  title: 'Leg Day',
  status: 'completed',
  startedAt: new Date('2026-12-29T10:00:00Z'),
  completedAt: new Date('2026-12-29T11:00:00Z'),
  durationSeconds: 3600,
  hiddenFromRecent: false,
  exercises: [],
  programDayId: null,
}

// Mock transaction client delegating to same f.* functions
const mockTx = {
  workout: { delete: f.del },
  personalRecord: {
    findMany: f.prFindMany,
    deleteMany: f.prDeleteMany,
    findFirst: f.prFindFirst,
    create: f.prCreate,
  },
  healthActivity: { deleteMany: f.haDeleteMany },
  workoutSet: { findMany: f.setsFindMany },
}

beforeEach(() => {
  vi.resetAllMocks()
  f.auth.mockResolvedValue({ data: { user: { id: OWNER } } })
  f.find.mockResolvedValue(baseWorkout)
  f.update.mockResolvedValue({ ...baseWorkout })
  f.del.mockResolvedValue(baseWorkout)
  f.prFindMany.mockResolvedValue([])
  f.prFindFirst.mockResolvedValue(null)
  f.prDeleteMany.mockResolvedValue({ count: 0 })
  f.prCreate.mockResolvedValue({})
  f.haDeleteMany.mockResolvedValue({ count: 0 })
  f.setsFindMany.mockResolvedValue([])
  f.tx.mockImplementation(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx))
})

// ─── Hide / Restore ───────────────────────────────────────────────────────────

describe('hide and restore', () => {
  it('hides a workout by setting hiddenFromRecent: true', async () => {
    const res = await PATCH(patchReq({ hiddenFromRecent: true }), params)
    expect(res.status).toBe(200)
    expect(f.update.mock.calls[0][0].data).toMatchObject({ hiddenFromRecent: true })
  })

  it('restores a workout by setting hiddenFromRecent: false', async () => {
    f.find.mockResolvedValue({ ...baseWorkout, hiddenFromRecent: true })
    const res = await PATCH(patchReq({ hiddenFromRecent: false }), params)
    expect(res.status).toBe(200)
    expect(f.update.mock.calls[0][0].data).toMatchObject({ hiddenFromRecent: false })
  })

  it('rejects non-boolean hiddenFromRecent with 400', async () => {
    const res = await PATCH(patchReq({ hiddenFromRecent: 'yes' }), params)
    expect(res.status).toBe(400)
    const data = await res.json() as { error: string }
    expect(data.error).toMatch(/boolean/)
    expect(f.update).not.toHaveBeenCalled()
  })

  it('rejects numeric hiddenFromRecent with 400', async () => {
    const res = await PATCH(patchReq({ hiddenFromRecent: 1 }), params)
    expect(res.status).toBe(400)
    expect(f.update).not.toHaveBeenCalled()
  })

  it('requires authentication to hide', async () => {
    f.auth.mockResolvedValueOnce({ data: { user: null } })
    const res = await PATCH(patchReq({ hiddenFromRecent: true }), params)
    expect(res.status).toBe(401)
    expect(f.update).not.toHaveBeenCalled()
  })

  it('rejects hiding a workout owned by another user', async () => {
    f.find.mockResolvedValue(null)
    const res = await PATCH(patchReq({ hiddenFromRecent: true }), params)
    expect(res.status).toBe(404)
    expect(f.update).not.toHaveBeenCalled()
  })

  it('hiding does not alter status or any other field', async () => {
    await PATCH(patchReq({ hiddenFromRecent: true }), params)
    const data = f.update.mock.calls[0][0].data
    expect(data).not.toHaveProperty('status')
    expect(data).not.toHaveProperty('title')
    expect(data).not.toHaveProperty('completedAt')
  })
})

// ─── Delete — basic ───────────────────────────────────────────────────────────

describe('delete workout — basic', () => {
  it('deletes the workout when owner requests it', async () => {
    const res = await DELETE(deleteReq(), params)
    expect(res.status).toBe(200)
    const data = await res.json() as { success: boolean }
    expect(data.success).toBe(true)
    expect(f.del).toHaveBeenCalledWith({ where: { id: WORKOUT_ID } })
  })

  it('rejects deletion for a workout not owned by the caller', async () => {
    f.find.mockResolvedValue(null)
    const res = await DELETE(deleteReq(), params)
    expect(res.status).toBe(404)
    expect(f.del).not.toHaveBeenCalled()
  })

  it('requires authentication to delete', async () => {
    f.auth.mockResolvedValueOnce({ data: { user: null } })
    const res = await DELETE(deleteReq(), params)
    expect(res.status).toBe(401)
    expect(f.del).not.toHaveBeenCalled()
  })

  it('cross-user isolation: a different user cannot delete the same workout', async () => {
    f.auth.mockResolvedValue({ data: { user: { id: OTHER } } })
    f.find.mockResolvedValue(null)
    const res = await DELETE(deleteReq(), params)
    expect(res.status).toBe(404)
    expect(f.del).not.toHaveBeenCalled()
  })
})

// ─── Delete — PR cleanup ──────────────────────────────────────────────────────

describe('delete workout — personal record cleanup', () => {
  it('deletes PRs from the workout inside the transaction', async () => {
    f.prFindMany.mockResolvedValue([
      { exerciseId: EXERCISE_ID, metric: 'weight' },
      { exerciseId: EXERCISE_ID, metric: 'estimated_1rm' },
    ])
    f.prFindFirst.mockResolvedValue(null) // no remaining PRs after deletion
    f.setsFindMany.mockResolvedValue([])  // no surviving sets to recalculate from

    const res = await DELETE(deleteReq(), params)
    expect(res.status).toBe(200)
    expect(f.prDeleteMany).toHaveBeenCalledWith({
      where: { workoutId: WORKOUT_ID, userId: OWNER },
    })
  })

  it('recalculates weight PR from surviving sets when no PR remains', async () => {
    f.prFindMany.mockResolvedValue([{ exerciseId: EXERCISE_ID, metric: 'weight' }])
    f.prFindFirst.mockResolvedValue(null)
    f.setsFindMany.mockResolvedValue([
      {
        actualWeightKg: 100,
        actualReps: 5,
        completedAt: new Date('2026-12-01T10:00:00Z'),
        workoutExercise: {
          workout: { id: 'other-workout', completedAt: new Date('2026-12-01T11:00:00Z'), startedAt: null },
        },
      },
    ])

    await DELETE(deleteReq(), params)

    expect(f.prCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: OWNER,
          exerciseId: EXERCISE_ID,
          metric: 'weight',
          value: 100,
          unit: 'kg',
          workoutId: 'other-workout',
        }),
      })
    )
  })

  it('recalculates estimated_1rm PR from surviving sets', async () => {
    f.prFindMany.mockResolvedValue([{ exerciseId: EXERCISE_ID, metric: 'estimated_1rm' }])
    f.prFindFirst.mockResolvedValue(null)
    f.setsFindMany.mockResolvedValue([
      {
        actualWeightKg: 100,
        actualReps: 5,
        completedAt: new Date('2026-12-01T10:00:00Z'),
        workoutExercise: {
          workout: { id: 'other-workout', completedAt: new Date('2026-12-01T11:00:00Z'), startedAt: null },
        },
      },
    ])

    await DELETE(deleteReq(), params)

    // Epley: 100 × (1 + 5/30) = 116.67
    expect(f.prCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metric: 'estimated_1rm',
          value: expect.closeTo(116.67, 1),
          unit: 'kg',
        }),
      })
    )
  })

  it('recalculates volume PR by grouping sets per workout', async () => {
    f.prFindMany.mockResolvedValue([{ exerciseId: EXERCISE_ID, metric: 'volume_kg' }])
    f.prFindFirst.mockResolvedValue(null)
    f.setsFindMany.mockResolvedValue([
      {
        actualWeightKg: 80,
        actualReps: 10,
        completedAt: new Date('2026-12-01T10:00:00Z'),
        workoutExercise: {
          workout: { id: 'wk-a', completedAt: new Date('2026-12-01T11:00:00Z'), startedAt: null },
        },
      },
      {
        actualWeightKg: 80,
        actualReps: 10,
        completedAt: new Date('2026-12-01T10:30:00Z'),
        workoutExercise: {
          workout: { id: 'wk-a', completedAt: new Date('2026-12-01T11:00:00Z'), startedAt: null },
        },
      },
    ])

    await DELETE(deleteReq(), params)

    expect(f.prCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metric: 'volume_kg',
          value: 1600, // 80×10 + 80×10
          unit: 'kg',
          workoutId: 'wk-a',
        }),
      })
    )
  })

  it('promotes a surviving set that beats the highest remaining PR', async () => {
    // Scenario: W1=100kg (PR), W2=120kg (PR, deleted), W3=110kg (never got PR because 120 existed)
    // After deleting W2: remaining PR=100kg, best surviving set=110kg → 110 > 100 → create new PR
    f.prFindMany.mockResolvedValue([{ exerciseId: EXERCISE_ID, metric: 'weight' }])
    f.prFindFirst.mockResolvedValue({ id: 'w1-pr', value: 100 }) // remaining PR is only 100kg
    f.setsFindMany.mockResolvedValue([
      {
        actualWeightKg: 100,
        actualReps: 5,
        completedAt: new Date('2026-11-01T10:00:00Z'),
        workoutExercise: {
          workout: { id: 'w1', completedAt: new Date('2026-11-01T11:00:00Z'), startedAt: null },
        },
      },
      {
        actualWeightKg: 110, // best surviving — exceeded the deleted 120kg, but beats remaining 100kg
        actualReps: 5,
        completedAt: new Date('2026-12-15T10:00:00Z'),
        workoutExercise: {
          workout: { id: 'w3', completedAt: new Date('2026-12-15T11:00:00Z'), startedAt: null },
        },
      },
    ])

    await DELETE(deleteReq(), params)

    expect(f.prCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metric: 'weight',
          value: 110,
          workoutId: 'w3',
        }),
      })
    )
  })

  it('does not create a duplicate when surviving sets match or fall below the remaining PR', async () => {
    // Remaining PR = 100kg, best surviving set = 95kg → 95 < 100 → no new record
    f.prFindMany.mockResolvedValue([{ exerciseId: EXERCISE_ID, metric: 'weight' }])
    f.prFindFirst.mockResolvedValue({ id: 'w1-pr', value: 100 })
    f.setsFindMany.mockResolvedValue([
      {
        actualWeightKg: 95,
        actualReps: 5,
        completedAt: new Date('2026-11-01T10:00:00Z'),
        workoutExercise: {
          workout: { id: 'w1', completedAt: new Date('2026-11-01T11:00:00Z'), startedAt: null },
        },
      },
    ])

    await DELETE(deleteReq(), params)
    expect(f.prCreate).not.toHaveBeenCalled()
  })

  it('does not create a new PR when surviving sets do not exceed a remaining record', async () => {
    // Remaining PR = 100kg, no surviving sets → nothing to promote
    f.prFindMany.mockResolvedValue([{ exerciseId: EXERCISE_ID, metric: 'weight' }])
    f.prFindFirst.mockResolvedValue({ id: 'pr-from-other-workout', value: 100 })
    // setsFindMany returns [] via beforeEach default

    await DELETE(deleteReq(), params)
    expect(f.prCreate).not.toHaveBeenCalled()
  })

  it('does not create a PR when no surviving sets exist', async () => {
    f.prFindMany.mockResolvedValue([{ exerciseId: EXERCISE_ID, metric: 'weight' }])
    f.prFindFirst.mockResolvedValue(null)
    f.setsFindMany.mockResolvedValue([])

    await DELETE(deleteReq(), params)
    expect(f.prCreate).not.toHaveBeenCalled()
  })

  it('skips duration and distance metrics in recalculation', async () => {
    f.prFindMany.mockResolvedValue([
      { exerciseId: EXERCISE_ID, metric: 'duration' },
      { exerciseId: EXERCISE_ID, metric: 'distance' },
    ])
    f.prFindFirst.mockResolvedValue(null)

    await DELETE(deleteReq(), params)
    // No surviving-set query or PR creation for these metrics
    expect(f.setsFindMany).not.toHaveBeenCalled()
    expect(f.prCreate).not.toHaveBeenCalled()
  })
})

// ─── Delete — health activity cleanup ────────────────────────────────────────

describe('delete workout — health activity cleanup', () => {
  it('deletes the manual health activity row for the deleted workout', async () => {
    const res = await DELETE(deleteReq(), params)
    expect(res.status).toBe(200)
    expect(f.haDeleteMany).toHaveBeenCalledWith({
      where: { userId: OWNER, provider: 'manual', externalId: `involved:${WORKOUT_ID}` },
    })
  })

  it('does not delete non-manual health activities (apple_health preserved)', async () => {
    await DELETE(deleteReq(), params)
    // haDeleteMany is scoped to provider:'manual' — apple_health rows untouched
    const call = f.haDeleteMany.mock.calls[0][0]
    expect(call.where.provider).toBe('manual')
    expect(call.where.externalId).toBe(`involved:${WORKOUT_ID}`)
  })
})

// ─── Delete — transaction atomicity ──────────────────────────────────────────

describe('delete workout — transaction atomicity', () => {
  it('runs PR deletion and workout deletion inside a transaction', async () => {
    await DELETE(deleteReq(), params)
    expect(f.tx).toHaveBeenCalledOnce()
    // Both operations happen inside the transaction callback
    expect(f.prDeleteMany).toHaveBeenCalled()
    expect(f.del).toHaveBeenCalled()
  })

  it('returns 500 and does not succeed if the transaction throws', async () => {
    f.tx.mockRejectedValue(new Error('DB error'))
    const res = await DELETE(deleteReq(), params)
    expect(res.status).toBe(500)
    const data = await res.json() as { error: string }
    expect(data.error).toBeTruthy()
  })
})

// ─── Schedule (via PATCH) ─────────────────────────────────────────────────────

describe('schedule an existing workout', () => {
  it('updates scheduledDate via PATCH', async () => {
    const res = await PATCH(patchReq({ scheduledDate: '2027-01-05' }), params)
    expect(res.status).toBe(200)
    expect(f.update.mock.calls[0][0].data).toMatchObject({
      scheduledDate: new Date('2027-01-05'),
    })
  })

  it('requires authentication to schedule', async () => {
    f.auth.mockResolvedValueOnce({ data: { user: null } })
    const res = await PATCH(patchReq({ scheduledDate: '2027-01-05' }), params)
    expect(res.status).toBe(401)
  })
})

// ─── Duplicate workout names are managed independently ────────────────────────

describe('duplicate workout name isolation', () => {
  it('hide applies only to the specific workout ID, not workouts with the same name', async () => {
    const res = await PATCH(patchReq({ hiddenFromRecent: true }), params)
    expect(res.status).toBe(200)
    expect(f.update).toHaveBeenCalledTimes(1)
    expect(f.update.mock.calls[0][0].where).toEqual({ id: WORKOUT_ID })
  })

  it('delete applies only to the specific workout ID', async () => {
    const res = await DELETE(deleteReq(), params)
    expect(res.status).toBe(200)
    expect(f.del).toHaveBeenCalledTimes(1)
    expect(f.del.mock.calls[0][0].where).toEqual({ id: WORKOUT_ID })
  })
})

// ─── Hidden workouts remain accessible in history / statistics ────────────────

describe('hidden workouts preserve history', () => {
  it('hide only sets the hiddenFromRecent flag — no other fields modified', async () => {
    await PATCH(patchReq({ hiddenFromRecent: true }), params)
    const data = f.update.mock.calls[0][0].data
    expect(Object.keys(data)).toEqual(['hiddenFromRecent'])
  })

  it('restore only clears the hiddenFromRecent flag — no other fields modified', async () => {
    f.find.mockResolvedValue({ ...baseWorkout, hiddenFromRecent: true })
    await PATCH(patchReq({ hiddenFromRecent: false }), params)
    const data = f.update.mock.calls[0][0].data
    expect(Object.keys(data)).toEqual(['hiddenFromRecent'])
  })
})
