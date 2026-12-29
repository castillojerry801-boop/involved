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

// ── Idempotency + rest deadline preservation ──────────────────────────────────
// A second tap must NOT restart the countdown (new restEndsAt) nor erase it
// (restEndsAt absent). Both paths reconstruct the original deadline from
// completedAt so the Lock Screen timer is unaffected.

describe('POST /api/live-activity/complete-set — idempotency', () => {
  it('returns 200 with alreadyCompleted=true when set is already done (pre-read)', async () => {
    mockSet.mockResolvedValue({ id: 'set1', setNumber: 1, completed: true, completedAt: new Date() } as never)
    const res = await POST(req())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.alreadyCompleted).toBe(true)
    expect(mockUpdateMany).not.toHaveBeenCalled()
  })

  it('pre-read path: response includes restEndsAt derived from completedAt (not restarted)', async () => {
    const completedAt = new Date(Date.now() - 10_000)  // completed 10s ago
    mockSet.mockResolvedValue({ id: 'set1', setNumber: 1, completed: true, completedAt } as never)
    const before = Date.now() / 1000
    const res = await POST(req({ restSeconds: 90 }))
    const body = await res.json()
    const restEndsAt: number = body.activityState.restEndsAt

    // Must equal completedAt + 90 s (within 1 s tolerance)
    const expected = completedAt.getTime() / 1000 + 90
    expect(restEndsAt).toBeCloseTo(expected, 0)

    // Must NOT be close to now + 90 (a restart)
    const restart = before + 90
    expect(Math.abs(restEndsAt - restart)).toBeGreaterThan(5)

    // Must be a resting state
    expect(body.activityState.isResting).toBe(true)
  })

  it('returns 200 with alreadyCompleted=true when updateMany hits a race (count=0)', async () => {
    mockSet.mockResolvedValue({ id: 'set1', setNumber: 1, completed: false, completedAt: null } as never)
    mockUpdateMany.mockResolvedValue({ count: 0 } as never)
    // Mock the re-read that fetches completedAt after the race
    vi.mocked(prisma.workoutSet.findFirst)
      .mockResolvedValueOnce({ id: 'set1', setNumber: 1, completed: false, completedAt: null } as never) // first read
      .mockResolvedValueOnce({ setNumber: 1, completedAt: new Date(Date.now() - 50) } as never)          // re-read after race
    const res = await POST(req())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.alreadyCompleted).toBe(true)
  })

  it('does not advance the widget when the set disappears before it is saved', async () => {
    mockSet
      .mockResolvedValueOnce({ id: 'set1', setNumber: 1, completed: false, completedAt: null } as never)
      .mockResolvedValueOnce(null as never)
    mockUpdateMany.mockResolvedValue({ count: 0 } as never)

    const res = await POST(req())
    expect(res.status).toBe(409)
    expect(await res.json()).not.toHaveProperty('activityState')
  })

  it('race path: response includes restEndsAt derived from the winning request completedAt', async () => {
    const completedAt = new Date(Date.now() - 50)   // won the race 50 ms ago
    mockSet.mockResolvedValue({ id: 'set1', setNumber: 1, completed: false, completedAt: null } as never)
    mockUpdateMany.mockResolvedValue({ count: 0 } as never)
    vi.mocked(prisma.workoutSet.findFirst)
      .mockResolvedValueOnce({ id: 'set1', setNumber: 1, completed: false, completedAt: null } as never)
      .mockResolvedValueOnce({ setNumber: 1, completedAt } as never)

    const res = await POST(req({ restSeconds: 60 }))
    const body = await res.json()
    const restEndsAt: number = body.activityState.restEndsAt

    const expected = completedAt.getTime() / 1000 + 60
    expect(restEndsAt).toBeCloseTo(expected, 0)
    expect(body.activityState.isResting).toBe(true)
  })
})

// ── Validation ────────────────────────────────────────────────────────────────

describe('POST /api/live-activity/complete-set — validation', () => {
  it('returns 422 when no actual values provided', async () => {
    mockSet.mockResolvedValue({ id: 'set1', setNumber: 1, completed: false, completedAt: null } as never)
    const res = await POST(req({ actualReps: undefined }))
    expect(res.status).toBe(422)
  })

  it.each([{ restSeconds: -1 }, { actualReps: '10' }, { actualWeightKg: -1 }])(
    'rejects invalid set data before writing it: %j',
    async body => {
      expect((await POST(req(body))).status).toBe(400)
      expect(mockUpdateMany).not.toHaveBeenCalled()
    },
  )

  it('returns 400 when the JSON cannot be decoded', async () => {
    const request = new NextRequest('http://localhost/api/live-activity/complete-set', {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: 'Bearer valid-token' },
      body: '{',
    })
    expect((await POST(request)).status).toBe(400)
    expect(mockUpdateMany).not.toHaveBeenCalled()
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
        where: {
          id: 'set1',
          completed: false,
          workoutExercise: { id: 'we1', workoutId: 'w1', workout: { userId: 'user1' } },
        },
      })
    )
  })

  it('checks off a saved set without inventing or overwriting logged metrics', async () => {
    const res = await POST(req({ completionOnly: true, actualReps: undefined }))
    expect(res.status).toBe(200)
    const write = mockUpdateMany.mock.calls[0][0].data
    expect(write).toMatchObject({ completed: true })
    expect(write).not.toHaveProperty('actualReps')
    expect(write).not.toHaveProperty('actualWeightKg')
    expect(write).not.toHaveProperty('actualDurationSeconds')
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

describe('individual and grouped rest from persisted workout prescriptions', () => {
  it('uses a persisted zero despite a stale nonzero widget timer', async () => {
    mockSet.mockResolvedValue({id:'set1',setNumber:1,completed:false,completedAt:null} as never)
    mockUpdateMany.mockResolvedValue({count:1} as never)
    mockExercises.mockResolvedValue([{...stubExercises[0],sets:stubExercises[0].sets.map(s=>s.id==='set1'?{...s,restSeconds:0}:s)}] as never)
    const res = await POST(req({restSeconds:90}))
    expect(res.status).toBe(200)
    const state = (await res.json()).activityState
    expect(state.isResting).toBe(false)
    expect(state.restEndsAt).toBeUndefined()
    expect(state.currentSetId).toBe('set2')
  })
  it('returns the superset partner without starting rest', async () => {
    mockSet.mockResolvedValue({id:'set1',setNumber:1,completed:false,completedAt:null} as never)
    mockUpdateMany.mockResolvedValue({count:1} as never)
    mockExercises.mockResolvedValue([
      {...stubExercises[0], sequencingGroup:'fit-123'},
      {...stubExercises[0],id:'we2',sequencingGroup:'fit-123',sets:stubExercises[0].sets.map(s=>({...s,id:'partner-'+s.id,completed:false}))},
    ] as never)
    const res = await POST(req({restSeconds:90}))
    expect(res.status).toBe(200)
    const state = (await res.json()).activityState
    expect(state.isResting).toBe(false)
    expect(state.currentSetId).toBe('partner-set1')
  })
})
