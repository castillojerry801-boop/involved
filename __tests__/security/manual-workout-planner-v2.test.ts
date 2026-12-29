import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/workouts/route'

const f = vi.hoisted(() => ({ auth: vi.fn(), create: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: f.auth } }) }))
vi.mock('@/lib/prisma', () => ({ prisma: { workout: { create: f.create } } }))
vi.mock('@/lib/ymove/resolver', () => ({ resolveExerciseMeta: vi.fn(async () => null), verifyYmvIds: vi.fn(async () => true) }))
vi.mock('@/lib/health/link-workout', () => ({ linkOrCreateHealthActivity: vi.fn() }))

const request = (body: unknown) =>
  new NextRequest('http://localhost/api/workouts', { method: 'POST', body: JSON.stringify(body) })

const baseExercise = {
  exerciseId: '0025',
  order: 0,
  trackingType: 'strength',
  restSeconds: 90,
  sets: [
    { setNumber: 1, setType: 'warmup', targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 40, restSeconds: 60 },
    { setNumber: 2, setType: 'working', targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 80, restSeconds: 90 },
    { setNumber: 3, setType: 'working', targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 80, restSeconds: 90 },
    { setNumber: 4, setType: 'amrap', targetRepsMin: null, targetRepsMax: null, targetWeightKg: 80, restSeconds: 90 },
  ],
}

beforeEach(() => {
  vi.resetAllMocks()
  f.auth.mockResolvedValue({ data: { user: { id: 'user1' } } })
  f.create.mockResolvedValue({ id: 'w1', exercises: [] })
})

describe('enhanced workout planner — API field forwarding', () => {
  it('forwards trackingType and exercise-level restSeconds to Prisma', async () => {
    const res = await POST(request({ title: 'Push Day', exercises: [baseExercise] }))
    expect(res.status).toBe(201)
    const ex = f.create.mock.calls[0][0].data.exercises.create[0]
    expect(ex.trackingType).toBe('strength')
    expect(ex.restSeconds).toBe(90)
  })

  it('forwards setType, targetRepsMin, targetRepsMax, per-set restSeconds', async () => {
    await POST(request({ title: 'Push Day', exercises: [baseExercise] }))
    const sets = f.create.mock.calls[0][0].data.exercises.create[0].sets.create
    expect(sets[0]).toMatchObject({ setType: 'warmup', targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 40, restSeconds: 60 })
    expect(sets[1]).toMatchObject({ setType: 'working', targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 80, restSeconds: 90 })
    expect(sets[3]).toMatchObject({ setType: 'amrap', targetWeightKg: 80 })
  })

  it('forwards drop and failure set types', async () => {
    const ex = {
      ...baseExercise,
      sets: [
        { setNumber: 1, setType: 'working', targetRepsMin: 8, targetRepsMax: 10, targetWeightKg: 100, restSeconds: 120 },
        { setNumber: 2, setType: 'drop', targetRepsMin: 12, targetRepsMax: 15, targetWeightKg: 70, restSeconds: 0 },
        { setNumber: 3, setType: 'failure', targetRepsMin: null, targetRepsMax: null, targetWeightKg: 50, restSeconds: 120 },
      ],
    }
    await POST(request({ title: 'Drop Day', exercises: [ex] }))
    const sets = f.create.mock.calls[0][0].data.exercises.create[0].sets.create
    expect(sets[1].setType).toBe('drop')
    expect(sets[2].setType).toBe('failure')
  })

  it('handles bodyweight exercises — no weight, no tracking type override', async () => {
    const bwEx = { exerciseId: '0025', order: 0, trackingType: 'bodyweight', restSeconds: 60,
      sets: [{ setNumber: 1, setType: 'working', targetRepsMin: 15, targetRepsMax: 20, targetWeightKg: null, restSeconds: 60 }] }
    await POST(request({ title: 'BW Day', exercises: [bwEx] }))
    const ex = f.create.mock.calls[0][0].data.exercises.create[0]
    expect(ex.trackingType).toBe('bodyweight')
    expect(ex.sets.create[0].targetWeightKg).toBeNull()
    expect(ex.sets.create[0].targetRepsMin).toBe(15)
    expect(ex.sets.create[0].targetRepsMax).toBe(20)
  })

  it('defaults missing setType to Prisma default (passes undefined, not null)', async () => {
    const ex = { exerciseId: '0025', order: 0, sets: [{ setNumber: 1, targetReps: 10 }] }
    await POST(request({ title: 'Simple', exercises: [ex] }))
    const set = f.create.mock.calls[0][0].data.exercises.create[0].sets.create[0]
    expect(set.setType).toBeUndefined()
  })
})

describe('enhanced workout planner — input validation', () => {
  it('rejects an invalid setType', async () => {
    const ex = { ...baseExercise, sets: [{ setNumber: 1, setType: 'superset' }] }
    const res = await POST(request({ title: 'Push Day', exercises: [ex] }))
    expect(res.status).toBe(400)
    expect(f.create).not.toHaveBeenCalled()
    const data = await res.json() as { error: string }
    expect(data.error).toContain('Invalid set type')
  })

  it('rejects an invalid trackingType', async () => {
    const ex = { ...baseExercise, trackingType: 'flying' }
    const res = await POST(request({ title: 'Push Day', exercises: [ex] }))
    expect(res.status).toBe(400)
    expect(f.create).not.toHaveBeenCalled()
    const data = await res.json() as { error: string }
    expect(data.error).toContain('Invalid tracking type')
  })

  it('allows all valid setType values', async () => {
    for (const setType of ['warmup', 'working', 'drop', 'amrap', 'failure']) {
      vi.resetAllMocks()
      f.auth.mockResolvedValue({ data: { user: { id: 'user1' } } })
      f.create.mockResolvedValue({ id: 'w1', exercises: [] })
      const res = await POST(request({ title: 'T', exercises: [{ exerciseId: '0025', sets: [{ setNumber: 1, setType }] }] }))
      expect(res.status).toBe(201)
    }
  })

  it('allows all valid trackingType values', async () => {
    for (const trackingType of ['strength', 'bodyweight', 'assisted', 'cardio', 'carry', 'isometric', 'intervals']) {
      vi.resetAllMocks()
      f.auth.mockResolvedValue({ data: { user: { id: 'user1' } } })
      f.create.mockResolvedValue({ id: 'w1', exercises: [] })
      const res = await POST(request({ title: 'T', exercises: [{ exerciseId: '0025', trackingType, sets: [{ setNumber: 1 }] }] }))
      expect(res.status).toBe(201)
    }
  })

  it('still requires authentication', async () => {
    f.auth.mockResolvedValueOnce({ data: { user: null } })
    const res = await POST(request({ title: 'T', exercises: [baseExercise] }))
    expect(res.status).toBe(401)
    expect(f.create).not.toHaveBeenCalled()
  })
})

describe('superset rest handling', () => {
  it('saves rest on each exercise in a superset group independently', async () => {
    const group = 'fit-abc123'
    const exA = { exerciseId: '0025', order: 0, sequencingGroup: group, restSeconds: 90, sets: [{ setNumber: 1, setType: 'working', restSeconds: 90 }] }
    const exB = { exerciseId: '0443', order: 1, sequencingGroup: group, restSeconds: 90, sets: [{ setNumber: 1, setType: 'working', restSeconds: 90 }] }
    await POST(request({ title: 'SS', exercises: [exA, exB] }))
    const created = f.create.mock.calls[0][0].data.exercises.create
    expect(created[0].restSeconds).toBe(90)
    expect(created[1].restSeconds).toBe(90)
    expect(created[0].sequencingGroup).toBe(group)
    expect(created[1].sequencingGroup).toBe(group)
  })
})
