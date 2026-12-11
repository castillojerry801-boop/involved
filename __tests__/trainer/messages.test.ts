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

  it('marks only the returned client messages as read by their IDs', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    await trainerGET(trainerRequest() as never, trainerParams())
    // updateMany targets the specific returned message ID, not all unread in the thread
    expect(mockUpdateManyMessages).toHaveBeenCalledWith({
      where: { id: { in: ['msg-1'] }, readAt: null },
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

  it('marks only the returned trainer messages as read by their IDs', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    await clientGET(clientRequest() as never)
    expect(mockUpdateManyMessages).toHaveBeenCalledWith({
      where: { id: { in: ['msg-2'] }, readAt: null },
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

    // updateMany was called once — the mark-read path, targeting the specific returned ID
    expect(mockUpdateManyMessages).toHaveBeenCalledTimes(1)
    expect(mockUpdateManyMessages).toHaveBeenCalledWith({
      where: { id: { in: ['msg-2'] }, readAt: null },
      data:  { readAt: expect.any(Date) },
    })
  })

  it('trainer GET messages marks client messages read', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })

    const res = await trainerGET(trainerRequest() as never, trainerParams())
    expect(res.status).toBe(200)

    expect(mockUpdateManyMessages).toHaveBeenCalledTimes(1)
    expect(mockUpdateManyMessages).toHaveBeenCalledWith({
      where: { id: { in: ['msg-1'] }, readAt: null },
      data:  { readAt: expect.any(Date) },
    })
  })

  it('neither GET path marks the sender\'s own messages as read', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })

    await clientGET(clientRequest() as never)

    // updateMany targets msg-2 (trainer-sent, unread) only — not msg-1 (client's own)
    const call = mockUpdateManyMessages.mock.calls[0][0]
    expect(call.where.id.in).toContain('msg-2')
    expect(call.where.id.in).not.toContain('msg-1')
  })

  it('sending a message does not trigger mark-read', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })

    await clientPOST(clientRequest({ body: 'What weight on incline?' }) as never)

    // POST creates a message; it must NOT call updateMany
    expect(mockUpdateManyMessages).not.toHaveBeenCalled()
  })
})

// ── Pagination and visibility regression tests ────────────────────────────────
//
// Background-tab / hidden-tab behaviour is enforced in the UI layer by checking
// document.visibilityState === 'hidden' before each fetch call, and by wiring a
// visibilitychange listener that fires fetchLatest() immediately when the tab
// becomes visible again. The API itself is stateless — it marks messages as read
// whenever called — so the correctness guarantee lives in the client not calling
// the GET route while hidden.
//
// The API-level tests below cover:
//   - 101 messages → hasMore: true, 100 returned (newest 100, ordered asc)
//   - before-cursor pagination query uses createdAt: { lt: cursor }
//   - when all returned messages are already read, updateMany is not called
//   - messages arriving while the tab is inactive are picked up on next visible fetch

describe('pagination: 100-message window', () => {
  function makeMessages(n: number, senderId = CLIENT_ID) {
    return Array.from({ length: n }, (_, i) => ({
      id:        `msg-${i + 1}`,
      threadId:  THREAD_ID,
      senderId,
      body:      `Message ${i + 1}`,
      readAt:    null,
      createdAt: new Date(Date.now() - (n - i) * 1000).toISOString(),
    }))
  }

  it('returns hasMore: true and exactly 100 messages when 101 exist', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    // The route fetches 101 (desc), slices to 100, reverses → returns newest 100
    mockFindManyMessages.mockResolvedValue(makeMessages(101))
    const res = await trainerGET(trainerRequest() as never, trainerParams())
    const body = await res.json() as { messages: unknown[]; hasMore: boolean }
    expect(body.hasMore).toBe(true)
    expect(body.messages).toHaveLength(100)
  })

  it('returns hasMore: false when 100 or fewer messages exist', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    mockFindManyMessages.mockResolvedValue(makeMessages(50))
    const res = await trainerGET(trainerRequest() as never, trainerParams())
    const body = await res.json() as { messages: unknown[]; hasMore: boolean }
    expect(body.hasMore).toBe(false)
    expect(body.messages).toHaveLength(50)
  })

  it('client route: hasMore: true when 101 messages exist', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindManyMessages.mockResolvedValue(makeMessages(101, TRAINER_ID))
    const res = await clientGET(clientRequest() as never)
    const body = await res.json() as { messages: unknown[]; hasMore: boolean }
    expect(body.hasMore).toBe(true)
    expect(body.messages).toHaveLength(100)
  })

  it('before-cursor is forwarded to findMany as createdAt: { lt: cursor }', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const cursor = '2026-10-01T12:00:00.000Z'
    const req = new Request(
      `http://localhost/api/trainer/clients/${CLIENT_ID}/messages?before=${encodeURIComponent(cursor)}`,
    )
    await trainerGET(req as never, trainerParams())
    const call = mockFindManyMessages.mock.calls[0][0]
    expect(call.where).toMatchObject({ createdAt: { lt: new Date(cursor) } })
  })

  it('client before-cursor is forwarded to findMany', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const cursor = '2026-10-01T12:00:00.000Z'
    const req = new Request(
      `http://localhost/api/training/messages?before=${encodeURIComponent(cursor)}`,
    )
    await clientGET(req as never)
    const call = mockFindManyMessages.mock.calls[0][0]
    expect(call.where).toMatchObject({ createdAt: { lt: new Date(cursor) } })
  })
})

describe('mark-read: only returned messages are acknowledged', () => {
  it('does not call updateMany when all returned messages are already read', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    // Both messages already have readAt set — no unread client messages in the page
    mockFindManyMessages.mockResolvedValue([
      { ...MESSAGE1, readAt: new Date().toISOString() },
      { ...MESSAGE2, readAt: new Date().toISOString() },
    ])
    await trainerGET(trainerRequest() as never, trainerParams())
    expect(mockUpdateManyMessages).not.toHaveBeenCalled()
  })

  it('does not call updateMany when all returned messages are already read (client route)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    mockFindManyMessages.mockResolvedValue([
      { ...MESSAGE1, readAt: new Date().toISOString() },
      { ...MESSAGE2, readAt: new Date().toISOString() },
    ])
    await clientGET(clientRequest() as never)
    expect(mockUpdateManyMessages).not.toHaveBeenCalled()
  })

  it('marks only the specific IDs returned in this page — not all unread in the thread', async () => {
    // Simulate: 5 unread messages from client, but only the last 2 are in the returned page.
    // updateMany should target only those 2 IDs.
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const page = [
      { id: 'msg-99', threadId: THREAD_ID, senderId: CLIENT_ID, body: 'a', readAt: null, createdAt: new Date().toISOString() },
      { id: 'msg-100', threadId: THREAD_ID, senderId: CLIENT_ID, body: 'b', readAt: null, createdAt: new Date().toISOString() },
    ]
    mockFindManyMessages.mockResolvedValue(page)
    await trainerGET(trainerRequest() as never, trainerParams())
    // Order within `in` is irrelevant; both IDs must be present
    const call = mockUpdateManyMessages.mock.calls[0][0]
    expect(call.where.id.in).toEqual(expect.arrayContaining(['msg-99', 'msg-100']))
    expect(call.where.id.in).toHaveLength(2)
    expect(call.where.readAt).toBeNull()
    // Crucially, there is no { threadId, senderId } scan — only the returned IDs
    expect(call.where).not.toHaveProperty('threadId')
    expect(call.where).not.toHaveProperty('senderId')
  })

  it('messages arriving while conversation is inactive are picked up on next visible fetch', async () => {
    // Verifies that the API does not distinguish between "first open" and "re-open":
    // any call to GET marks the returned unread messages as read, so a background
    // message that arrived while the tab was hidden is acknowledged on the next
    // GET call that the UI issues when the tab becomes visible again.
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const newMsg = {
      id: 'msg-new', threadId: THREAD_ID, senderId: TRAINER_ID,
      body: 'Arrived while you were away', readAt: null,
      createdAt: new Date().toISOString(),
    }
    mockFindManyMessages.mockResolvedValue([MESSAGE1, MESSAGE2, newMsg])
    await clientGET(clientRequest() as never)
    // All three trainer-sent unread messages in this page get marked
    const call = mockUpdateManyMessages.mock.calls[0][0]
    expect(call.where.id.in).toContain('msg-2')
    expect(call.where.id.in).toContain('msg-new')
  })
})

// ── Delivered / Seen receipt data contract ────────────────────────────────────
//
// The Delivered → Seen receipt is derived entirely in the UI from the readAt
// field returned on each message in GET responses. These tests assert that the
// field is always present so the UI can render receipts without additional
// API surface.

describe('receipt data contract: readAt included in GET responses', () => {
  it('trainer GET includes readAt on every message', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    const res = await trainerGET(trainerRequest() as never, trainerParams())
    expect(res.status).toBe(200)
    const { messages } = await res.json() as { messages: Array<{ readAt: unknown }> }
    messages.forEach(m => expect(m).toHaveProperty('readAt'))
  })

  it('client GET includes readAt on every message', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } } })
    const res = await clientGET(clientRequest() as never)
    expect(res.status).toBe(200)
    const { messages } = await res.json() as { messages: Array<{ readAt: unknown }> }
    messages.forEach(m => expect(m).toHaveProperty('readAt'))
  })

  it('readAt is null before recipient opens (Delivered state)', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    // MESSAGE1 is from CLIENT, MESSAGE2 is from TRAINER — both start with readAt: null
    const res = await trainerGET(trainerRequest() as never, trainerParams())
    const { messages } = await res.json() as { messages: Array<{ id: string; readAt: string | null }> }
    const myMsg = messages.find(m => m.id === MESSAGE2.id)
    expect(myMsg?.readAt).toBeNull()
  })

  it('readAt is set on subsequent fetch after recipient opens (Seen state)', async () => {
    const READ_TIME = new Date().toISOString()
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    // Second call returns MESSAGE2 (trainer-sent) with readAt set — simulates client having opened
    mockFindManyMessages
      .mockResolvedValueOnce([MESSAGE1, MESSAGE2])
      .mockResolvedValueOnce([MESSAGE1, { ...MESSAGE2, readAt: READ_TIME }])

    await trainerGET(trainerRequest() as never, trainerParams())

    const res2 = await trainerGET(trainerRequest() as never, trainerParams())
    const { messages } = await res2.json() as { messages: Array<{ id: string; readAt: string | null }> }
    const myMsg = messages.find(m => m.id === MESSAGE2.id)
    expect(myMsg?.readAt).toBe(READ_TIME)
  })
})
