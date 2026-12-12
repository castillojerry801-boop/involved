/**
 * Trainer target PATCH and DELETE tests
 *
 * Covers:
 * - PATCH /api/trainer/clients/[clientId]/targets/[targetId]: 401, 403 wrong trainer, 404 not found, 200 updates value
 * - DELETE /api/trainer/clients/[clientId]/targets/[targetId]: 401, 403 wrong trainer, 204 success, 404 not found
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const {
  mockGetUser,
  mockFindFirst,
  mockUpdate,
  mockDelete,
  mockAssertTrainerClientAccess,
} = vi.hoisted(() => ({
  mockGetUser:                   vi.fn(),
  mockFindFirst:                 vi.fn(),
  mockUpdate:                    vi.fn(),
  mockDelete:                    vi.fn(),
  mockAssertTrainerClientAccess: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({ auth: { getUser: mockGetUser } })),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    trainerClientTarget: {
      findFirst: mockFindFirst,
      update:    mockUpdate,
      delete:    mockDelete,
    },
  },
}))

vi.mock('@/lib/subscription/entitlements', () => ({
  assertTrainerClientAccess: mockAssertTrainerClientAccess,
}))

import { PATCH, DELETE } from '@/app/api/trainer/clients/[clientId]/targets/[targetId]/route'

const makeReq = (body?: unknown) =>
  new NextRequest('http://localhost', {
    method: body !== undefined ? 'PATCH' : 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })

const params = (clientId = 'client-1', targetId = 'target-1') =>
  ({ params: Promise.resolve({ clientId, targetId }) })

const TRAINER_ID = 'trainer-1'
const CLIENT_ID  = 'client-1'
const TARGET_ID  = 'target-1'

const stubTarget = {
  id:           TARGET_ID,
  trainerId:    TRAINER_ID,
  clientId:     CLIENT_ID,
  targetType:   'body_weight_kg',
  targetValue:  99.79,
  unit:         'kg',
  effectiveDate: new Date(),
}

beforeEach(() => {
  vi.clearAllMocks()
  mockAssertTrainerClientAccess.mockResolvedValue(undefined)
})

// ── PATCH ─────────────────────────────────────────────────────────────────────

describe('PATCH /api/trainer/clients/[clientId]/targets/[targetId]', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await PATCH(makeReq({ value: 95 }), params())
    expect(res.status).toBe(401)
  })

  it('returns 403 when assertTrainerClientAccess throws', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('Forbidden'))
    const res = await PATCH(makeReq({ value: 95 }), params())
    expect(res.status).toBe(403)
  })

  it('returns 404 when target does not belong to this trainer/client', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindFirst.mockResolvedValue(null)
    const res = await PATCH(makeReq({ value: 95 }), params())
    expect(res.status).toBe(404)
  })

  it('returns 400 when value is 0', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindFirst.mockResolvedValue(stubTarget)
    const res = await PATCH(makeReq({ value: 0 }), params())
    expect(res.status).toBe(400)
  })

  it('returns 400 when value is negative', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindFirst.mockResolvedValue(stubTarget)
    const res = await PATCH(makeReq({ value: -5 }), params())
    expect(res.status).toBe(400)
  })

  it('returns 400 when value is Infinity', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindFirst.mockResolvedValue(stubTarget)
    const res = await PATCH(makeReq({ value: Infinity }), params())
    expect(res.status).toBe(400)
  })

  it('returns 200 and updated target on success', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindFirst.mockResolvedValue(stubTarget)
    mockUpdate.mockResolvedValue({ ...stubTarget, targetValue: 95 })
    const res = await PATCH(makeReq({ value: 95 }), params())
    expect(res.status).toBe(200)
    const body = await res.json() as { target: { targetValue: number } }
    expect(body.target.targetValue).toBe(95)
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: TARGET_ID },
      data:  { targetValue: 95 },
    })
  })
})

// ── DELETE ────────────────────────────────────────────────────────────────────

describe('DELETE /api/trainer/clients/[clientId]/targets/[targetId]', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await DELETE(makeReq(), params())
    expect(res.status).toBe(401)
  })

  it('returns 403 when different trainer', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'other-trainer' } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('Forbidden'))
    const res = await DELETE(makeReq(), params())
    expect(res.status).toBe(403)
  })

  it('returns 403 when relationship is not active (revokedAt set)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('Relationship inactive'))
    const res = await DELETE(makeReq(), params())
    expect(res.status).toBe(403)
  })

  it('returns 404 when target not found for this trainer/client', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindFirst.mockResolvedValue(null)
    const res = await DELETE(makeReq(), params())
    expect(res.status).toBe(404)
  })

  it('returns 204 and deletes the target on success', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindFirst.mockResolvedValue(stubTarget)
    mockDelete.mockResolvedValue(stubTarget)
    const res = await DELETE(makeReq(), params())
    expect(res.status).toBe(204)
    expect(mockDelete).toHaveBeenCalledWith({ where: { id: TARGET_ID } })
  })
})
