import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/workouts/[id]/save-as-template/route'

const f = vi.hoisted(() => ({ auth: vi.fn(), findFirst: vi.fn(), create: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: f.auth } }) }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    workout: { findFirst: f.findFirst },
    workoutTemplate: { create: f.create },
  },
}))
vi.mock('@/lib/training/groups', async (original) => {
  const mod = await original<typeof import('@/lib/training/groups')>()
  return mod
})

function request(id: string, body: unknown = {}) {
  return new NextRequest(`http://localhost/api/workouts/${id}/save-as-template`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

const params = (id: string) => ({ params: Promise.resolve({ id }) })

const makeWorkout = (setOverrides: object[] = []) => ({
  id: 'w1',
  userId: 'user1',
  title: 'Push Day',
  notes: null,
  exercises: [
    {
      id: 'ex1',
      exerciseId: '0025',
      order: 0,
      trackingType: 'strength',
      notes: null,
      restSeconds: 90,
      sequencingGroup: null,
      sets: setOverrides,
    },
  ],
})

beforeEach(() => {
  vi.resetAllMocks()
  f.auth.mockResolvedValue({ data: { user: { id: 'user1' } } })
  f.create.mockResolvedValue({ id: 'tmpl1' })
})

describe('save-as-template — prescription preservation', () => {
  it('includes all sets regardless of completion status', async () => {
    f.findFirst.mockResolvedValue(makeWorkout([
      { setNumber: 1, setType: 'warmup', targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 40, targetDurationSeconds: null, targetDistanceM: null, restSeconds: 60, actualReps: 10, actualWeightKg: 40, actualDurationSeconds: null, actualDistanceM: null, completedAt: new Date() },
      { setNumber: 2, setType: 'working', targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 80, targetDurationSeconds: null, targetDistanceM: null, restSeconds: 90, actualReps: null, actualWeightKg: null, actualDurationSeconds: null, actualDistanceM: null, completedAt: null },
    ]))

    await POST(request('w1'), params('w1'))

    const created = f.create.mock.calls[0][0].data
    expect(created.exercises.create[0].sets.create).toHaveLength(2)
  })

  it('prefers prescribed targetRepsMin/Max over actuals', async () => {
    f.findFirst.mockResolvedValue(makeWorkout([
      { setNumber: 1, setType: 'working', targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 80, targetDurationSeconds: null, targetDistanceM: null, restSeconds: 90, actualReps: 10, actualWeightKg: 82.5, actualDurationSeconds: null, actualDistanceM: null, completedAt: new Date() },
    ]))

    await POST(request('w1'), params('w1'))

    const set = f.create.mock.calls[0][0].data.exercises.create[0].sets.create[0]
    expect(set.targetRepsMin).toBe(8)
    expect(set.targetRepsMax).toBe(12)
    expect(set.targetWeightKg).toBe(80)
  })

  it('falls back to actuals when no prescribed targets exist', async () => {
    f.findFirst.mockResolvedValue(makeWorkout([
      { setNumber: 1, setType: 'working', targetRepsMin: null, targetRepsMax: null, targetWeightKg: null, targetDurationSeconds: null, targetDistanceM: null, restSeconds: null, actualReps: 10, actualWeightKg: 82.5, actualDurationSeconds: null, actualDistanceM: null, completedAt: new Date() },
    ]))

    await POST(request('w1'), params('w1'))

    const set = f.create.mock.calls[0][0].data.exercises.create[0].sets.create[0]
    expect(set.targetRepsMin).toBe(10)
    expect(set.targetRepsMax).toBe(10)
    expect(set.targetWeightKg).toBe(82.5)
  })

  it('uses per-set restSeconds, falling back to exercise-level', async () => {
    f.findFirst.mockResolvedValue(makeWorkout([
      { setNumber: 1, setType: 'warmup', targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 40, targetDurationSeconds: null, targetDistanceM: null, restSeconds: 60, actualReps: null, actualWeightKg: null, actualDurationSeconds: null, actualDistanceM: null, completedAt: null },
      { setNumber: 2, setType: 'working', targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 80, targetDurationSeconds: null, targetDistanceM: null, restSeconds: null, actualReps: null, actualWeightKg: null, actualDurationSeconds: null, actualDistanceM: null, completedAt: null },
    ]))

    await POST(request('w1'), params('w1'))

    const sets = f.create.mock.calls[0][0].data.exercises.create[0].sets.create
    expect(sets[0].restSeconds).toBe(60)
    expect(sets[1].restSeconds).toBe(90)
  })

  it('preserves setType for all sets', async () => {
    f.findFirst.mockResolvedValue(makeWorkout([
      { setNumber: 1, setType: 'warmup', targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 40, targetDurationSeconds: null, targetDistanceM: null, restSeconds: 60, actualReps: null, actualWeightKg: null, actualDurationSeconds: null, actualDistanceM: null, completedAt: null },
      { setNumber: 2, setType: 'drop', targetRepsMin: 12, targetRepsMax: 15, targetWeightKg: 70, targetDurationSeconds: null, targetDistanceM: null, restSeconds: 0, actualReps: null, actualWeightKg: null, actualDurationSeconds: null, actualDistanceM: null, completedAt: null },
      { setNumber: 3, setType: 'amrap', targetRepsMin: null, targetRepsMax: null, targetWeightKg: 60, targetDurationSeconds: null, targetDistanceM: null, restSeconds: 90, actualReps: null, actualWeightKg: null, actualDurationSeconds: null, actualDistanceM: null, completedAt: null },
    ]))

    await POST(request('w1'), params('w1'))

    const sets = f.create.mock.calls[0][0].data.exercises.create[0].sets.create
    expect(sets[0].setType).toBe('warmup')
    expect(sets[1].setType).toBe('drop')
    expect(sets[2].setType).toBe('amrap')
  })

  it('returns 404 for a workout not owned by the user', async () => {
    f.findFirst.mockResolvedValue(null)
    const res = await POST(request('w-other'), params('w-other'))
    expect(res.status).toBe(404)
    expect(f.create).not.toHaveBeenCalled()
  })

  it('preserves legacy targetReps as targetRepsMin/Max when min/max are null', async () => {
    f.findFirst.mockResolvedValue(makeWorkout([
      { setNumber: 1, setType: 'working', targetReps: 10, targetRepsMin: null, targetRepsMax: null, targetWeightKg: 80, targetDurationSeconds: null, targetDistanceM: null, restSeconds: 90, actualReps: 12, actualWeightKg: 80, actualDurationSeconds: null, actualDistanceM: null, completedAt: new Date() },
    ]))

    await POST(request('w1'), params('w1'))

    const set = f.create.mock.calls[0][0].data.exercises.create[0].sets.create[0]
    expect(set.targetRepsMin).toBe(10)
    expect(set.targetRepsMax).toBe(10)
  })

  it('requires authentication', async () => {
    f.auth.mockResolvedValueOnce({ data: { user: null } })
    const res = await POST(request('w1'), params('w1'))
    expect(res.status).toBe(401)
    expect(f.create).not.toHaveBeenCalled()
  })
})
