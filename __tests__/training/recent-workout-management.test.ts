import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PATCH, DELETE } from '@/app/api/workouts/[id]/route'

// ─── Mocks ────────────────────────────────────────────────────────────────────

const f = vi.hoisted(() => ({
  auth: vi.fn(),
  find: vi.fn(),
  update: vi.fn(),
  del: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: f.auth } }) }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    workout: {
      findFirst: f.find,
      update: f.update,
      delete: f.del,
    },
  },
}))
vi.mock('@/lib/ymove/resolver', () => ({ resolveExerciseMeta: vi.fn(async () => null) }))
vi.mock('@/lib/health/link-workout', () => ({ linkOrCreateHealthActivity: vi.fn() }))

const OWNER = 'user-owner-uuid'
const OTHER = 'user-other-uuid'
const WORKOUT_ID = 'w1-workout-uuid'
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

beforeEach(() => {
  vi.resetAllMocks()
  f.auth.mockResolvedValue({ data: { user: { id: OWNER } } })
  f.find.mockResolvedValue(baseWorkout)
  f.update.mockResolvedValue({ ...baseWorkout })
  f.del.mockResolvedValue(baseWorkout)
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

  it('rejects non-boolean hiddenFromRecent (string)', async () => {
    const res = await PATCH(patchReq({ hiddenFromRecent: 'yes' }), params)
    // non-boolean is ignored — update called without hiddenFromRecent key
    expect(res.status).toBe(200)
    expect(f.update.mock.calls[0][0].data).not.toHaveProperty('hiddenFromRecent')
  })

  it('requires authentication to hide', async () => {
    f.auth.mockResolvedValueOnce({ data: { user: null } })
    const res = await PATCH(patchReq({ hiddenFromRecent: true }), params)
    expect(res.status).toBe(401)
    expect(f.update).not.toHaveBeenCalled()
  })

  it('rejects hiding a workout owned by another user', async () => {
    f.find.mockResolvedValue(null) // findFirst returns null when userId filter doesn't match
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

// ─── Delete ───────────────────────────────────────────────────────────────────

describe('delete workout', () => {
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
    f.find.mockResolvedValue(null) // ownership filter returns nothing for OTHER
    const res = await DELETE(deleteReq(), params)
    expect(res.status).toBe(404)
    expect(f.del).not.toHaveBeenCalled()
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
    // The API always routes by ID — there's no name-based targeting
    const res = await PATCH(patchReq({ hiddenFromRecent: true }), params)
    expect(res.status).toBe(200)
    // Only one update call — only the addressed workout is affected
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
    // Status, completedAt, durationSeconds, exercises — all unchanged
    expect(Object.keys(data)).toEqual(['hiddenFromRecent'])
  })

  it('restore only clears the hiddenFromRecent flag — no other fields modified', async () => {
    f.find.mockResolvedValue({ ...baseWorkout, hiddenFromRecent: true })
    await PATCH(patchReq({ hiddenFromRecent: false }), params)
    const data = f.update.mock.calls[0][0].data
    expect(Object.keys(data)).toEqual(['hiddenFromRecent'])
  })
})
