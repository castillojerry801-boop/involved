/**
 * GET /api/trainer/clients — unread messages, pending check-in, next check-in date
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const {
  mockGetUser,
  mockGetEntitlement,
  mockFindManyRel,
  mockWorkoutCount,
  mockFindUniqueThread,
  mockMessageCount,
  mockCheckInFindFirst,
} = vi.hoisted(() => ({
  mockGetUser:            vi.fn(),
  mockGetEntitlement:     vi.fn(),
  mockFindManyRel:        vi.fn(),
  mockWorkoutCount:       vi.fn(),
  mockFindUniqueThread:   vi.fn(),
  mockMessageCount:       vi.fn(),
  mockCheckInFindFirst:   vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({ auth: { getUser: mockGetUser } })),
}))

vi.mock('@/lib/subscription/entitlements', () => ({
  getUserEntitlement: mockGetEntitlement,
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    trainerClientRelationship: { findMany: mockFindManyRel },
    workout:                   { count: mockWorkoutCount },
    trainerClientThread:       { findUnique: mockFindUniqueThread },
    trainerClientMessage:      { count: mockMessageCount },
    checkIn:                   { findFirst: mockCheckInFindFirst },
  },
}))

const TRAINER_ID = 'trainer-001'
const CLIENT_ID  = 'client-001'
const REL_ID     = 'rel-001'

const baseRel = {
  id: REL_ID, trainerId: TRAINER_ID, clientId: CLIENT_ID, acceptedAt: new Date(),
  client: {
    id: CLIENT_ID, displayName: 'Carl', avatarUrl: null, fitnessLevel: 'intermediate',
    goals: [], workouts: [], personalRecords: [], weeklyTargets: [],
  },
}

function setupAuth() {
  mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
  mockGetEntitlement.mockResolvedValue({ isTrainer: true })
  mockFindManyRel.mockResolvedValue([baseRel])
  mockWorkoutCount.mockResolvedValue(0)
}

import { GET } from '@/app/api/trainer/clients/route'
import { NextRequest } from 'next/server'

function req() { return new NextRequest('http://localhost/api/trainer/clients') }

describe('GET /api/trainer/clients — engagement fields', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFindUniqueThread.mockResolvedValue(null)
    mockCheckInFindFirst.mockResolvedValue(null)
  })

  it('returns unreadMessages: 0 when no thread exists', async () => {
    setupAuth()
    const res = await GET(req())
    const { clients } = await res.json() as { clients: { unreadMessages: number }[] }
    expect(clients[0].unreadMessages).toBe(0)
  })

  it('returns unreadMessages: 2 when thread has 2 unread client messages', async () => {
    setupAuth()
    mockFindUniqueThread.mockResolvedValue({ id: 'thread-1' })
    mockMessageCount.mockResolvedValue(2)
    const res = await GET(req())
    const { clients } = await res.json() as { clients: { unreadMessages: number }[] }
    expect(clients[0].unreadMessages).toBe(2)
  })

  it('returns pendingCheckIn: true when a submitted check-in exists', async () => {
    setupAuth()
    // First call = pendingCi (submitted), second = nextCi (null)
    mockCheckInFindFirst
      .mockResolvedValueOnce({ id: 'ci-1' })
      .mockResolvedValueOnce(null)
    const res = await GET(req())
    const { clients } = await res.json() as { clients: { pendingCheckIn: boolean }[] }
    expect(clients[0].pendingCheckIn).toBe(true)
  })

  it('returns nextCheckInDate as ISO string when scheduled check-in exists', async () => {
    setupAuth()
    // First call = pendingCi (null), second = nextCi
    mockCheckInFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ dueDate: new Date('2026-12-25') })
    const res = await GET(req())
    const { clients } = await res.json() as { clients: { nextCheckInDate: string | null }[] }
    expect(clients[0].nextCheckInDate).toBe('2026-12-25')
    expect(mockCheckInFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: 'scheduled', schedule: { pausedAt: null } }),
    }))
  })
})
