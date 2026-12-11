/**
 * Trainer ↔ client messaging tests
 *
 * Covers:
 * - Trainer GET: 401 without auth
 * - Trainer GET: 403 when no active relationship
 * - Trainer GET: 200 returns messages + myId; creates thread lazily
 * - Trainer GET: does NOT modify readAt (ack is a separate POST)
 * - Trainer GET: pagination (hasMore, before cursor)
 * - Trainer POST: 400 when body is empty
 * - Trainer POST: 201 creates message in thread
 * - Client GET: 401 without auth
 * - Client GET: 404 when no active trainer
 * - Client GET: 200 returns messages + myId
 * - Client GET: does NOT modify readAt (ack is a separate POST)
 * - Client GET: pagination (hasMore, before cursor)
 * - Client POST: 201 creates message
 * - Trainer ack: 401, 403, 400, marks only thread-scoped client messages
 * - Client ack: 401, 404, 400, marks only thread-scoped trainer messages
 * - Thread dedup: second request reuses same thread (no duplicate)
 * - Security: unrelated user cannot read a trainer–client thread
 * - Security: unrelated user cannot post to trainer–client messages endpoint
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const {
  mockGetUser,
  mockFindUniqueThread,
  mockUpsertThread,
  mockFindManyMessages,
  mockUpdateManyMessages,
  mockCreateMessage,
  mockCountMessages,
  mockFindFirstRel,
  mockAssertTrainerClientAccess,
} = vi.hoisted(() => ({
  mockGetUser:                  vi.fn(),
  mockFindUniqueThread:         vi.fn(),
  mockUpsertThread:             vi.fn(),
  mockFindManyMessages:         vi.fn(),
  mockUpdateManyMessages:       vi.fn(),
  mockCreateMessage:            vi.fn(),
  mockCountMessages:            vi.fn(),
  mockFindFirstRel:             vi.fn(),
  mockAssertTrainerClientAccess: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({ auth: { getUser: mockGetUser } })),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    trainerClientThread: {
      findUnique: mockFindUniqueThread,
      upsert:     mockUpsertThread,
    },
    trainerClientMessage: {
      findMany:    mockFindManyMessages,
      updateMany:  mockUpdateManyMessages,
      create:      mockCreateMessage,
      count:       mockCountMessages,
    },
    trainerClientRelationship: {
      findFirst: mockFindFirstRel,
    },
  },
}))

vi.mock('@/lib/subscription/entitlements', () => ({
  assertTrainerClientAccess: mockAssertTrainerClientAccess,
}))

import { GET as trainerGET, POST as trainerPOST } from '@/app/api/trainer/clients/[clientId]/messages/route'
import { GET as clientGET, POST as clientPOST }   from '@/app/api/training/messages/route'
import { POST as trainerACK } from '@/app/api/trainer/clients/[clientId]/messages/ack/route'
import { POST as clientACK }   from '@/app/api/training/messages/ack/route'

// ── Fixtures ──────────────────────────────────────────────────────────────────

const TRAINER_ID = 'trainer-uuid'
const CLIENT_ID  = 'client-uuid'
const OTHER_ID   = 'other-uuid'
const THREAD_ID  = 'thread-uuid'

const THREAD   = { id: THREAD_ID, trainerId: TRAINER_ID, clientId: CLIENT_ID }
const MESSAGE1 = { id: 'msg-1', threadId: THREAD_ID, senderId: CLIENT_ID,  body: 'What weight on incline?', readAt: null, createdAt: new Date().toISOString() }
const MESSAGE2 = { id: 'msg-2', threadId: THREAD_ID, senderId: TRAINER_ID, body: 'Start with 135 lb.',      readAt: null, createdAt: new Date().toISOString() }

function trainerRequest(body?: unknown, clientId = CLIENT_ID) {
  return new Request(`http://localhost/api/trainer/clients/${clientId}/messages`, {
    method:  body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}

function clientRequest(body?: unknown) {
  return new Request('http://localhost/api/training/messages', {
    method:  body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}

function trainerParams(clientId = CLIENT_ID) {
  return { params: Promise.resolve({ clientId }) }
}

function trainerAckRequest(messageIds: unknown = ['msg-1'], clientId = CLIENT_ID) {
  return new Request(`http://localhost/api/trainer/clients/${clientId}/messages/ack`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ messageIds }),
  })
}

function clientAckRequest(messageIds: unknown = ['msg-2']) {
  return new Request('http://localhost/api/training/messages/ack', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ messageIds }),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mockUpsertThread.mockResolvedValue(THREAD)
  mockFindUniqueThread.mockResolvedValue(THREAD)
  mockFindManyMessages.mockResolvedValue([MESSAGE1, MESSAGE2])
  mockUpdateManyMessages.mockResolvedValue({ count: 1 })
  mockCreateMessage.mockResolvedValue({ ...MESSAGE1, id: 'msg-new' })
  mockFindFirstRel.mockResolvedValue({ trainerId: TRAINER_ID })
  mockAssertTrainerClientAccess.mockResolvedValue(undefined)
})

// ── Trainer GET ───────────────────────────────────────────────────────────────

describe('trainer GET /api/trainer/clients/[clientId]/messages', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await trainerGET(trainerRequest() as never, trainerParams())
    expect(res.status).toBe(401)
  })

  it('returns 403 when no active trainer-client relationship', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('UNAUTHORIZED'))
    const res = await trainerGET(trainerRequest() as never, trainerParams())
    expect(res.status).toBe(403)
  })

  it('returns 200 with messages and myId', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerGET(trainerRequest() as never, trainerParams())
    expect(res.status).toBe(200)
    const body = await res.json() as { messages: unknown[]; myId: string }
    expect(body.messages).toHaveLength(2)
    expect(body.myId).toBe(TRAINER_ID)
  })

  it('creates thread lazily via upsert', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    await trainerGET(trainerRequest() as never, trainerParams())
    expect(mockUpsertThread).toHaveBeenCalledWith(
      expect.objectContaining({
        where:  { trainerId_clientId: { trainerId: TRAINER_ID, clientId: CLIENT_ID } },
        create: { trainerId: TRAINER_ID, clientId: CLIENT_ID },
      })
    )
  })

  it('does NOT modify readAt — ack is a separate call', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    await trainerGET(trainerRequest() as never, trainerParams())
    expect(mockUpdateManyMessages).not.toHaveBeenCalled()
  })

  it('fetches newest-first (desc) with take 101', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    await trainerGET(trainerRequest() as never, trainerParams())
    expect(mockFindManyMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { createdAt: 'desc' },
        take:    101,
      })
    )
  })

  it('returns hasMore=false when ≤100 messages', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerGET(trainerRequest() as never, trainerParams())
    const body = await res.json() as { hasMore: boolean }
    expect(body.hasMore).toBe(false)
  })

  it('returns hasMore=true and slices to 100 when findMany returns 101', async () => {
    const many = Array.from({ length: 101 }, (_, i) => ({ ...MESSAGE1, id: `msg-${i}` }))
    mockFindManyMessages.mockResolvedValue(many)
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerGET(trainerRequest() as never, trainerParams())
    const body = await res.json() as { messages: unknown[]; hasMore: boolean }
    expect(body.hasMore).toBe(true)
    expect(body.messages).toHaveLength(100)
  })

  it('passes ?before cursor as createdAt lt filter', async () => {
    const before = new Date('2026-01-01T12:00:00Z').toISOString()
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const url = `http://localhost/api/trainer/clients/${CLIENT_ID}/messages?before=${encodeURIComponent(before)}`
    const req = new Request(url, { method: 'GET', headers: { 'Content-Type': 'application/json' } })
    await trainerGET(req as never, trainerParams())
    expect(mockFindManyMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          createdAt: { lt: new Date(before) },
        }),
      })
    )
  })
})

// ── Trainer POST ──────────────────────────────────────────────────────────────

describe('trainer POST /api/trainer/clients/[clientId]/messages', () => {
  it('returns 400 when body is missing', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerPOST(trainerRequest({ body: '' }) as never, trainerParams())
    expect(res.status).toBe(400)
  })

  it('returns 400 when body is whitespace only', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerPOST(trainerRequest({ body: '   ' }) as never, trainerParams())
    expect(res.status).toBe(400)
  })

  it('returns 201 and creates message', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerPOST(trainerRequest({ body: 'Start with 135 lb.' }) as never, trainerParams())
    expect(res.status).toBe(201)
    expect(mockCreateMessage).toHaveBeenCalledWith({
      data: { threadId: THREAD_ID, senderId: TRAINER_ID, body: 'Start with 135 lb.' },
    })
  })

  it('403 when unrelated user tries to post to trainer endpoint', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: OTHER_ID } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('UNAUTHORIZED'))
    const res = await trainerPOST(trainerRequest({ body: 'hack' }) as never, trainerParams())
    expect(res.status).toBe(403)
  })
})

// ── Client GET ────────────────────────────────────────────────────────────────

describe('client GET /api/training/messages', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await clientGET(clientRequest() as never)
    expect(res.status).toBe(401)
  })

  it('returns 404 when no active trainer', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(null)
    const res = await clientGET(clientRequest() as never)
    expect(res.status).toBe(404)
  })

  it('returns 200 with messages and myId', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const res = await clientGET(clientRequest() as never)
    expect(res.status).toBe(200)
    const body = await res.json() as { messages: unknown[]; myId: string }
    expect(body.messages).toHaveLength(2)
    expect(body.myId).toBe(CLIENT_ID)
  })

  it('does NOT modify readAt — ack is a separate call', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    await clientGET(clientRequest() as never)
    expect(mockUpdateManyMessages).not.toHaveBeenCalled()
  })

  it('fetches newest-first (desc) with take 101', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    await clientGET(clientRequest() as never)
    expect(mockFindManyMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { createdAt: 'desc' },
        take:    101,
      })
    )
  })

  it('returns hasMore=false when ≤100 messages', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const res = await clientGET(clientRequest() as never)
    const body = await res.json() as { hasMore: boolean }
    expect(body.hasMore).toBe(false)
  })

  it('returns hasMore=true and slices to 100 when findMany returns 101', async () => {
    const many = Array.from({ length: 101 }, (_, i) => ({ ...MESSAGE2, id: `msg-${i}` }))
    mockFindManyMessages.mockResolvedValue(many)
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const res = await clientGET(clientRequest() as never)
    const body = await res.json() as { messages: unknown[]; hasMore: boolean }
    expect(body.hasMore).toBe(true)
    expect(body.messages).toHaveLength(100)
  })

  it('passes ?before cursor as createdAt lt filter', async () => {
    const before = new Date('2026-01-01T12:00:00Z').toISOString()
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const url = `http://localhost/api/training/messages?before=${encodeURIComponent(before)}`
    const req = new Request(url, { method: 'GET', headers: { 'Content-Type': 'application/json' } })
    await clientGET(req as never)
    expect(mockFindManyMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          createdAt: { lt: new Date(before) },
        }),
      })
    )
  })
})

// ── Client POST ───────────────────────────────────────────────────────────────

describe('client POST /api/training/messages', () => {
  it('returns 404 when client has no active trainer', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(null)
    const res = await clientPOST(clientRequest({ body: 'hi' }) as never)
    expect(res.status).toBe(404)
  })

  it('returns 201 and creates message in correct thread', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const res = await clientPOST(clientRequest({ body: 'What weight should I start with on incline?' }) as never)
    expect(res.status).toBe(201)
    expect(mockCreateMessage).toHaveBeenCalledWith({
      data: { threadId: THREAD_ID, senderId: CLIENT_ID, body: 'What weight should I start with on incline?' },
    })
  })
})

// ── Trainer ACK ───────────────────────────────────────────────────────────────

describe('trainer POST /api/trainer/clients/[clientId]/messages/ack', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await trainerACK(trainerAckRequest() as never, trainerParams())
    expect(res.status).toBe(401)
  })

  it('returns 403 when no active relationship', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('UNAUTHORIZED'))
    const res = await trainerACK(trainerAckRequest() as never, trainerParams())
    expect(res.status).toBe(403)
  })

  it('returns 400 when messageIds is missing', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const req = new Request(`http://localhost/api/trainer/clients/${CLIENT_ID}/messages/ack`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    const res = await trainerACK(req as never, trainerParams())
    expect(res.status).toBe(400)
  })

  it('returns 400 when messageIds is an empty array', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerACK(trainerAckRequest([]) as never, trainerParams())
    expect(res.status).toBe(400)
  })

  it('returns 400 when messageIds contains non-strings', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerACK(trainerAckRequest([123]) as never, trainerParams())
    expect(res.status).toBe(400)
  })

  it('returns acknowledged: 0 when thread does not exist', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindUniqueThread.mockResolvedValue(null)
    const res = await trainerACK(trainerAckRequest() as never, trainerParams())
    expect(res.status).toBe(200)
    const body = await res.json() as { acknowledged: number }
    expect(body.acknowledged).toBe(0)
    expect(mockUpdateManyMessages).not.toHaveBeenCalled()
  })

  it('calls updateMany scoped to thread + client sender + null readAt', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    await trainerACK(trainerAckRequest(['msg-1']) as never, trainerParams())
    expect(mockUpdateManyMessages).toHaveBeenCalledWith({
      where: {
        id:       { in: ['msg-1'] },
        threadId: THREAD_ID,
        senderId: CLIENT_ID,
        readAt:   null,
      },
      data: { readAt: expect.any(Date) },
    })
  })

  it('returns { acknowledged: N } from updateMany count', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockUpdateManyMessages.mockResolvedValue({ count: 2 })
    const res = await trainerACK(trainerAckRequest(['msg-1', 'msg-3']) as never, trainerParams())
    const body = await res.json() as { acknowledged: number }
    expect(body.acknowledged).toBe(2)
  })
})

// ── Client ACK ────────────────────────────────────────────────────────────────

describe('client POST /api/training/messages/ack', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await clientACK(clientAckRequest() as never)
    expect(res.status).toBe(401)
  })

  it('returns 404 when client has no active trainer', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(null)
    const res = await clientACK(clientAckRequest() as never)
    expect(res.status).toBe(404)
  })

  it('returns 400 when messageIds is missing', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const req = new Request('http://localhost/api/training/messages/ack', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    const res = await clientACK(req as never)
    expect(res.status).toBe(400)
  })

  it('returns 400 when messageIds is an empty array', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const res = await clientACK(clientAckRequest([]) as never)
    expect(res.status).toBe(400)
  })

  it('returns 400 when messageIds contains non-strings', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const res = await clientACK(clientAckRequest([true, false]) as never)
    expect(res.status).toBe(400)
  })

  it('returns acknowledged: 0 when thread does not exist', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindUniqueThread.mockResolvedValue(null)
    const res = await clientACK(clientAckRequest() as never)
    expect(res.status).toBe(200)
    const body = await res.json() as { acknowledged: number }
    expect(body.acknowledged).toBe(0)
    expect(mockUpdateManyMessages).not.toHaveBeenCalled()
  })

  it('calls updateMany scoped to thread + trainer sender + null readAt', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    await clientACK(clientAckRequest(['msg-2']) as never)
    expect(mockUpdateManyMessages).toHaveBeenCalledWith({
      where: {
        id:       { in: ['msg-2'] },
        threadId: THREAD_ID,
        senderId: TRAINER_ID,
        readAt:   null,
      },
      data: { readAt: expect.any(Date) },
    })
  })

  it('returns { acknowledged: N } from updateMany count', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockUpdateManyMessages.mockResolvedValue({ count: 3 })
    const res = await clientACK(clientAckRequest(['msg-2', 'msg-4', 'msg-6']) as never)
    const body = await res.json() as { acknowledged: number }
    expect(body.acknowledged).toBe(3)
  })
})

// ── Thread dedup ──────────────────────────────────────────────────────────────

describe('thread dedup: same thread on repeated opens', () => {
  it('upsert returns same thread when called twice', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    await trainerGET(trainerRequest() as never, trainerParams())
    await trainerGET(trainerRequest() as never, trainerParams())
    const calls = mockUpsertThread.mock.calls
    expect(calls).toHaveLength(2)
    expect(calls[0][0].where).toEqual(calls[1][0].where)
  })
})

// ── Security ──────────────────────────────────────────────────────────────────

describe('security: unrelated account cannot read or write thread', () => {
  it('trainer endpoint rejects unrelated account (403)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: OTHER_ID } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('UNAUTHORIZED'))
    const res = await trainerGET(trainerRequest() as never, trainerParams())
    expect(res.status).toBe(403)
  })

  it('client endpoint rejects user with no trainer (404)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: OTHER_ID } } })
    mockFindFirstRel.mockResolvedValue(null)
    const res = await clientGET(clientRequest() as never)
    expect(res.status).toBe(404)
  })

  it('client POST blocked when no trainer relationship', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: OTHER_ID } } })
    mockFindFirstRel.mockResolvedValue(null)
    const res = await clientPOST(clientRequest({ body: 'infiltrate' }) as never)
    expect(res.status).toBe(404)
  })

  it('trainer ack rejects unrelated account (403)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: OTHER_ID } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('UNAUTHORIZED'))
    const res = await trainerACK(trainerAckRequest() as never, trainerParams())
    expect(res.status).toBe(403)
  })

  it('client ack rejects account with no trainer (404)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: OTHER_ID } } })
    mockFindFirstRel.mockResolvedValue(null)
    const res = await clientACK(clientAckRequest() as never)
    expect(res.status).toBe(404)
  })
})

// ── Ended / revoked relationships ─────────────────────────────────────────────

describe('ended or revoked relationship', () => {
  it('client GET returns 404 when relationship status is ended', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(null)
    const res = await clientGET(clientRequest() as never)
    expect(res.status).toBe(404)
  })

  it('client POST returns 404 when relationship has been revoked', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindFirstRel.mockResolvedValue(null)
    const res = await clientPOST(clientRequest({ body: 'hi' }) as never)
    expect(res.status).toBe(404)
  })

  it('trainer GET returns 403 when relationship has been revoked', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('UNAUTHORIZED'))
    const res = await trainerGET(trainerRequest() as never, trainerParams())
    expect(res.status).toBe(403)
  })

  it('trainer POST returns 403 when relationship has been revoked', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockAssertTrainerClientAccess.mockRejectedValue(new Error('UNAUTHORIZED'))
    const res = await trainerPOST(trainerRequest({ body: 'msg' }) as never, trainerParams())
    expect(res.status).toBe(403)
  })
})

// ── GET/POST read-state isolation ─────────────────────────────────────────────
//
// The unread badge counts use prisma.trainerClientMessage.count() — they never
// call the GET /messages route, so opening a page with a badge cannot trigger
// Seen. The explicit ack routes are the only way to mark messages as read.
// Neither GET nor POST should ever call updateMany.

describe('read-state isolation: only the ack route may call updateMany', () => {
  it('client GET never calls updateMany', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    await clientGET(clientRequest() as never)
    expect(mockUpdateManyMessages).not.toHaveBeenCalled()
  })

  it('trainer GET never calls updateMany', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    await trainerGET(trainerRequest() as never, trainerParams())
    expect(mockUpdateManyMessages).not.toHaveBeenCalled()
  })

  it('client POST never calls updateMany', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    await clientPOST(clientRequest({ body: 'What weight on incline?' }) as never)
    expect(mockUpdateManyMessages).not.toHaveBeenCalled()
  })

  it('trainer POST never calls updateMany', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    await trainerPOST(trainerRequest({ body: 'Start light.' }) as never, trainerParams())
    expect(mockUpdateManyMessages).not.toHaveBeenCalled()
  })

  it('trainer ack does not mark trainer-sent messages (senderId filter)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    await trainerACK(trainerAckRequest(['msg-1']) as never, trainerParams())
    const call = mockUpdateManyMessages.mock.calls[0][0]
    // The ack only targets client-sent messages
    expect(call.where.senderId).toBe(CLIENT_ID)
    expect(call.where.senderId).not.toBe(TRAINER_ID)
  })

  it('client ack does not mark client-sent messages (senderId filter)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    await clientACK(clientAckRequest(['msg-2']) as never)
    const call = mockUpdateManyMessages.mock.calls[0][0]
    // The ack only targets trainer-sent messages
    expect(call.where.senderId).toBe(TRAINER_ID)
    expect(call.where.senderId).not.toBe(CLIENT_ID)
  })

  it('ack is idempotent: readAt:null guard prevents double-marking', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    // updateMany with readAt:null means already-read messages are skipped by the DB
    await clientACK(clientAckRequest(['msg-2']) as never)
    expect(mockUpdateManyMessages).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ readAt: null }) })
    )
  })
})

// ── Viewport-scoped ack: only provided IDs are marked ────────────────────────
//
// The client uses IntersectionObserver to populate a seenMsgIds set; only IDs
// in that set are sent to the ack endpoint. The server enforces the same
// property: it only marks the IDs explicitly provided, never scanning the
// thread for all unread. These tests document and guard that guarantee.
// (Browser-side IntersectionObserver behaviour cannot be exercised in vitest
// without a full DOM environment; API-level scoping is what's verified here.)

describe('viewport-scoped ack: server marks only the IDs provided', () => {
  it('trainer ack does not mark messages absent from the provided ID list', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    // msg-1 was visible; msg-out-of-viewport was loaded but never seen
    await trainerACK(trainerAckRequest(['msg-1']) as never, trainerParams())
    const call = mockUpdateManyMessages.mock.calls[0][0]
    expect(call.where.id).toEqual({ in: ['msg-1'] })
    expect(mockUpdateManyMessages).toHaveBeenCalledTimes(1)
  })

  it('client ack does not mark messages absent from the provided ID list', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    await clientACK(clientAckRequest(['msg-2']) as never)
    const call = mockUpdateManyMessages.mock.calls[0][0]
    expect(call.where.id).toEqual({ in: ['msg-2'] })
    expect(mockUpdateManyMessages).toHaveBeenCalledTimes(1)
  })

  it('ack with multiple viewport-visible IDs marks all of them in one request', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const visibleIds = ['msg-10', 'msg-11', 'msg-12']
    await clientACK(clientAckRequest(visibleIds) as never)
    expect(mockUpdateManyMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: visibleIds } }),
      })
    )
    expect(mockUpdateManyMessages).toHaveBeenCalledTimes(1)
  })

  it('cross-thread ID is a no-op: threadId scope prevents it from matching', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    // The route looks up the thread by trainerId+clientId, then scopes
    // updateMany to that threadId — a foreign-thread ID won't match
    mockUpdateManyMessages.mockResolvedValue({ count: 0 })
    const res = await clientACK(clientAckRequest(['msg-other-thread']) as never)
    const body = await res.json() as { acknowledged: number }
    expect(body.acknowledged).toBe(0)
  })

  it('providing zero intersecting IDs (empty seenMsgIds) is rejected 400 at the API level', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    // The UI's ack() returns early when seenMsgIds is empty, so this request
    // would never be made in practice; but the API enforces it defensively
    const res = await clientACK(clientAckRequest([]) as never)
    expect(res.status).toBe(400)
    expect(mockUpdateManyMessages).not.toHaveBeenCalled()
  })

  it('repeated ack calls for the same IDs are idempotent (retry-safe)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    // Simulate the client retrying after a network failure: the same IDs are
    // sent again; the DB-level readAt:null guard means only the first call
    // actually updates — subsequent calls match 0 rows and return acknowledged: 0
    mockUpdateManyMessages.mockResolvedValueOnce({ count: 1 })
    mockUpdateManyMessages.mockResolvedValueOnce({ count: 0 })

    const first  = await clientACK(clientAckRequest(['msg-2']) as never)
    const second = await clientACK(clientAckRequest(['msg-2']) as never)

    expect((await first.json() as { acknowledged: number }).acknowledged).toBe(1)
    expect((await second.json() as { acknowledged: number }).acknowledged).toBe(0)
    expect(mockUpdateManyMessages).toHaveBeenCalledTimes(2)
  })
})
