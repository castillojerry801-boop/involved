/**
 * Trainer ↔ client messaging tests
 *
 * Covers:
 * - Trainer GET: 401 without auth
 * - Trainer GET: 403 when no active relationship
 * - Trainer GET: 200 returns messages + myId; creates thread lazily
 * - Trainer GET: marks client messages as read
 * - Trainer POST: 400 when body is empty
 * - Trainer POST: 201 creates message in thread
 * - Client GET: 401 without auth
 * - Client GET: 404 when no active trainer
 * - Client GET: 200 returns messages + myId
 * - Client GET: marks trainer messages as read
 * - Client POST: 201 creates message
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

beforeEach(() => {
  vi.clearAllMocks()
  mockUpsertThread.mockResolvedValue(THREAD)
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

  it('marks client messages as read on trainer open', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    await trainerGET(trainerRequest() as never, trainerParams())
    expect(mockUpdateManyMessages).toHaveBeenCalledWith({
      where: { threadId: THREAD_ID, senderId: CLIENT_ID, readAt: null },
      data:  { readAt: expect.any(Date) },
    })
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

  it('marks trainer messages as read on client open', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    await clientGET(clientRequest() as never)
    expect(mockUpdateManyMessages).toHaveBeenCalledWith({
      where: { threadId: THREAD_ID, senderId: TRAINER_ID, readAt: null },
      data:  { readAt: expect.any(Date) },
    })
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

// ── Thread dedup ──────────────────────────────────────────────────────────────

describe('thread dedup: same thread on repeated opens', () => {
  it('upsert returns same thread when called twice', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    await trainerGET(trainerRequest() as never, trainerParams())
    await trainerGET(trainerRequest() as never, trainerParams())
    // Both calls upsert with the same where clause — only one row in DB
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
})

// ── Ended / revoked relationships ─────────────────────────────────────────────

describe('ended or revoked relationship', () => {
  it('client GET returns 404 when relationship status is ended', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    // The findFirst query filters for status='active' AND revokedAt=null;
    // any other status (ended, paused) or a non-null revokedAt returns null.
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

// ── Unread isolation: overview vs messages-open path ─────────────────────────
//
// The Training page (server component) derives the unread badge count via a
// direct prisma.trainerClientMessage.count() call — it never calls the GET
// /api/training/messages route. Opening the page therefore cannot mark messages
// as read. Only explicitly opening /training/messages (which calls the GET
// route) triggers the updateMany that marks trainer messages as read.
//
// Similarly the trainer client detail API uses count() for the tab badge, not
// updateMany. Only opening the Messages tab (which calls GET
// /api/trainer/clients/[clientId]/messages) triggers the mark-read path.

describe('unread isolation: count path vs mark-read path', () => {
  it('client GET messages marks trainer messages read; count calls do not', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })

    // Simulate the mark-read call that happens when Bob opens /training/messages
    const res = await clientGET(clientRequest() as never)
    expect(res.status).toBe(200)

    // updateMany was called once — the mark-read path
    expect(mockUpdateManyMessages).toHaveBeenCalledTimes(1)
    expect(mockUpdateManyMessages).toHaveBeenCalledWith({
      where: { threadId: THREAD_ID, senderId: TRAINER_ID, readAt: null },
      data:  { readAt: expect.any(Date) },
    })
  })

  it('trainer GET messages marks client messages read', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })

    const res = await trainerGET(trainerRequest() as never, trainerParams())
    expect(res.status).toBe(200)

    expect(mockUpdateManyMessages).toHaveBeenCalledTimes(1)
    expect(mockUpdateManyMessages).toHaveBeenCalledWith({
      where: { threadId: THREAD_ID, senderId: CLIENT_ID, readAt: null },
      data:  { readAt: expect.any(Date) },
    })
  })

  it('neither GET path marks the sender\'s own messages as read', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })

    await clientGET(clientRequest() as never)

    // updateMany targets trainer (senderId=TRAINER_ID) messages only, not Bob's own messages
    const call = mockUpdateManyMessages.mock.calls[0][0]
    expect(call.where.senderId).toBe(TRAINER_ID)
    expect(call.where.senderId).not.toBe(CLIENT_ID)
  })

  it('sending a message does not trigger mark-read', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })

    await clientPOST(clientRequest({ body: 'What weight on incline?' }) as never)

    // POST creates a message; it must NOT call updateMany
    expect(mockUpdateManyMessages).not.toHaveBeenCalled()
  })
})
