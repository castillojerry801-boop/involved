import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    workout: { findFirst: vi.fn() },
    workoutSet: { findFirst: vi.fn(), updateMany: vi.fn() },
    workoutExercise: { findMany: vi.fn() },
  },
}))

vi.mock('@/lib/ymove/resolver', () => ({
  resolveExerciseMeta: vi.fn().mockResolvedValue({ name: 'Bench Press' }),
}))

import { createClient } from '@supabase/supabase-js'
import { prisma } from '@/lib/prisma'
import { POST } from '../../app/api/live-activity/complete-set/route'

const mockCreateClient = vi.mocked(createClient)
const mockWorkout      = vi.mocked(prisma.workout.findFirst)
const mockSet          = vi.mocked(prisma.workoutSet.findFirst)
const mockUpdateMany   = vi.mocked(prisma.workoutSet.updateMany)
const mockExercises    = vi.mocked(prisma.workoutExercise.findMany)

function req(body: Record<string, unknown> = {}, token = 'valid-token') {
  return new NextRequest('http://localhost/api/live-activity/complete-set', {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      workoutId: 'w1', workoutExerciseId: 'we1', expectedSetId: 'set1',
      actualReps: 10, restSeconds: 90, ...body,
    }),
  })
}

function mockAuthUser(userId = 'user1') {
  mockCreateClient.mockReturnValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: userId } } }) },
  } as never)
}

function mockAuthAnon() {
  mockCreateClient.mockReturnValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) },
  } as never)
}

const stubExercises = [{
  id: 'we1', restSeconds: 90, trackingType: 'strength', exerciseId: 'ex1',
  sets: [
    { id: 'set1', setNumber: 1, completed: true,  targetReps: 10, targetRepsMin: null, targetRepsMax: null, targetWeightKg: 60, targetDurationSeconds: null },
    { id: 'set2', setNumber: 2, completed: false, targetReps: 10, targetRepsMin: null, targetRepsMax: null, targetWeightKg: 60, targetDurationSeconds: null },
  ],
}]

beforeEach(() => {
  vi.clearAllMocks()
  mockAuthUser()
  mockWorkout.mockResolvedValue({ id: 'w1', title: 'Push Day' } as never)
  mockExercises.mockResolvedValue(stubExercises as never)
})

// ── Auth ──────────────────────────────────────────────────────────────────────

describe('POST /api/live-activity/complete-set — auth', () => {
  it('returns 401 when Authorization header is missing', async () => {
    const r = new NextRequest('http://localhost/api/live-activity/complete-set', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workoutId: 'w1', workoutExerciseId: 'we1', expectedSetId: 'set1', actualReps: 10, restSeconds: 90 }),
    })
    const res = await POST(r)
    expect(res.status).toBe(401)
  })

  it('returns 401 when Bearer token is invalid', async () => {
    mockAuthAnon()
    const res = await POST(req({}, 'bad-token'))
    expect(res.status).toBe(401)
  })

  it('returns 404 when workout does not belong to user', async () => {
    mockWorkout.mockResolvedValue(null as never)
    const res = await POST(req())
    expect(res.status).toBe(404)
  })

  it('returns 404 when set not found in workout', async () => {
    mockSet.mockResolvedValue(null as never)
    const res = await POST(req())
    expect(res.status).toBe(404)
  })
})

// ── Idempotency ───────────────────────────────────────────────────────────────

describe('POST /api/live-activity/complete-set — idempotency', () => {
  it('returns 200 with alreadyCompleted=true when set is already done (pre-read)', async () => {
    mockSet.mockResolvedValue({ id: 'set1', setNumber: 1, completed: true, completedAt: new Date() } as never)
    const res = await POST(req())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.alreadyCompleted).toBe(true)
    expect(mockUpdateMany).not.toHaveBeenCalled()
  })

  it('returns 200 with alreadyCompleted=true when updateMany hits a race (count=0)', async () => {
    mockSet.mockResolvedValue({ id: 'set1', setNumber: 1, completed: false, completedAt: null } as never)
    mockUpdateMany.mockResolvedValue({ count: 0 } as never)
    const res = await POST(req())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.alreadyCompleted).toBe(true)
  })
})

// ── Validation ────────────────────────────────────────────────────────────────

describe('POST /api/live-activity/complete-set — validation', () => {
  it('returns 422 when no actual values provided', async () => {
    mockSet.mockResolvedValue({ id: 'set1', setNumber: 1, completed: false, completedAt: null } as never)
    const res = await POST(req({ actualReps: undefined }))
    expect(res.status).toBe(422)
  })

  it('returns 400 when required fields are missing', async () => {
    const r = new NextRequest('http://localhost/api/live-activity/complete-set', {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: 'Bearer valid-token' },
      body: JSON.stringify({ restSeconds: 90 }),
    })
    const res = await POST(r)
    expect(res.status).toBe(400)
  })
})

// ── Atomic completion ─────────────────────────────────────────────────────────

describe('POST /api/live-activity/complete-set — atomic update', () => {
  beforeEach(() => {
    mockSet.mockResolvedValue({ id: 'set1', setNumber: 1, completed: false, completedAt: null } as never)
    mockUpdateMany.mockResolvedValue({ count: 1 } as never)
  })

  it('calls updateMany with completed=false guard', async () => {
    await POST(req())
    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'set1', completed: false }),
      })
    )
  })

  it('stores actualReps in the update', async () => {
    await POST(req({ actualReps: 12 }))
    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ actualReps: 12, completed: true }),
      })
    )
  })

  it('returns activityState with resting=true and next set data', async () => {
    const res = await POST(req())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.activityState.isResting).toBe(true)
    expect(body.activityState.setNumber).toBe(2)
    expect(body.activityState.exerciseName).toBe('Bench Press')
    expect(body.activityState.hasSpecificTarget).toBe(true)
    expect(body.activityState.logDescription).toBe('10 × 60 kg')
  })

  it('stale expectedSetId (different exercise) is rejected with 404', async () => {
    // Set belongs to a different workoutExercise, so findFirst returns null
    mockSet.mockResolvedValue(null as never)
    const res = await POST(req({ workoutExerciseId: 'different-we' }))
    expect(res.status).toBe(404)
    expect(mockUpdateMany).not.toHaveBeenCalled()
  })
})
