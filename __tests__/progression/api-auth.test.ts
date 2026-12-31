import { describe, test, expect, vi, beforeEach } from 'vitest'

// Mock Supabase server client
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}))

// Mock Prisma
vi.mock('@/lib/prisma', () => ({
  prisma: {
    progressionConfig: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
    workoutExercise: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  },
}))

import { createClient } from '@/lib/supabase/server'
import { GET as progressionGET } from '@/app/api/training/progression/route'
import { GET as configGET, PATCH as configPATCH } from '@/app/api/training/progression/config/route'

const mockCreateClient = vi.mocked(createClient)

function makeRequest(url: string, init?: RequestInit): Request {
  return new Request(url, init)
}

function unauthenticatedClient() {
  mockCreateClient.mockResolvedValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) },
  } as never)
}

function authenticatedClient(userId = 'user-123') {
  mockCreateClient.mockResolvedValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: userId } } }) },
  } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
})

// ─── /api/training/progression ───────────────────────────────────────────────

describe('GET /api/training/progression — auth guard', () => {
  test('returns 401 when unauthenticated', async () => {
    unauthenticatedClient()
    const req = new Request('http://localhost/api/training/progression?exerciseId=bench-press')
    const res = await progressionGET(req as never)
    expect(res.status).toBe(401)
  })

  test('returns 400 when exerciseId is missing', async () => {
    authenticatedClient()
    const req = new Request('http://localhost/api/training/progression')
    const res = await progressionGET(req as never)
    expect(res.status).toBe(400)
  })

  test('returns recommendation for authenticated user', async () => {
    authenticatedClient()
    const req = new Request('http://localhost/api/training/progression?exerciseId=bench-press')
    const res = await progressionGET(req as never)
    expect(res.status).toBe(200)
    const body = await res.json() as { recommendation: { state: string } }
    expect(body.recommendation).toBeDefined()
    expect(body.recommendation.state).toBe('INSUFFICIENT_HISTORY')
  })
})

// ─── /api/training/progression/config ────────────────────────────────────────

describe('GET /api/training/progression/config — auth guard', () => {
  test('returns 401 when unauthenticated', async () => {
    unauthenticatedClient()
    const res = await configGET()
    expect(res.status).toBe(401)
  })

  test('returns default config for authenticated user with no saved config', async () => {
    authenticatedClient()
    const res = await configGET()
    expect(res.status).toBe(200)
    const body = await res.json() as { paused: boolean; pausedExerciseIds: string[] }
    expect(body.paused).toBe(false)
    expect(body.pausedExerciseIds).toEqual([])
  })
})

describe('PATCH /api/training/progression/config — auth guard', () => {
  test('returns 401 when unauthenticated', async () => {
    unauthenticatedClient()
    const req = makeRequest('http://localhost/api/training/progression/config', {
      method: 'PATCH',
      body: JSON.stringify({ paused: true }),
    })
    const res = await configPATCH(req as never)
    expect(res.status).toBe(401)
  })

  test('returns 400 for invalid paused type', async () => {
    authenticatedClient()
    const req = makeRequest('http://localhost/api/training/progression/config', {
      method: 'PATCH',
      body: JSON.stringify({ paused: 'yes' }),
    })
    const res = await configPATCH(req as never)
    expect(res.status).toBe(400)
  })

  test('returns 400 for invalid pausedExerciseIds type', async () => {
    authenticatedClient()
    const req = makeRequest('http://localhost/api/training/progression/config', {
      method: 'PATCH',
      body: JSON.stringify({ pausedExerciseIds: 'bench-press' }),
    })
    const res = await configPATCH(req as never)
    expect(res.status).toBe(400)
  })

  test('returns 400 for out-of-range defaultIncrementKg', async () => {
    authenticatedClient()
    const req = makeRequest('http://localhost/api/training/progression/config', {
      method: 'PATCH',
      body: JSON.stringify({ defaultIncrementKg: 999 }),
    })
    const res = await configPATCH(req as never)
    expect(res.status).toBe(400)
  })
})

// ─── Cross-user isolation ────────────────────────────────────────────────────

describe('Cross-user isolation', () => {
  test('progression query is scoped to the authenticated user via Prisma where clause', async () => {
    const { prisma } = await import('@/lib/prisma')
    authenticatedClient('user-abc')

    const req = new Request('http://localhost/api/training/progression?exerciseId=squat')
    await progressionGET(req as never)

    const findManyCall = vi.mocked(prisma.workoutExercise.findMany).mock.calls[0]?.[0]
    expect(findManyCall?.where?.workout?.userId).toBe('user-abc')
  })

  test('config GET is scoped to the authenticated user', async () => {
    const { prisma } = await import('@/lib/prisma')
    authenticatedClient('user-xyz')

    await configGET()

    const findUniqueCall = vi.mocked(prisma.progressionConfig.findUnique).mock.calls[0]?.[0]
    expect(findUniqueCall?.where?.userId).toBe('user-xyz')
  })
})
