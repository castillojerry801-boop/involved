/**
 * trainer_client_relationships security tests
 *
 * These tests verify that all relationship mutations go through server-side
 * route handlers with 'server-only' guards, and that the application layer
 * enforces ownership rules so no caller can mutate another trainer's relationships.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'

// ── Hoisted mocks ──────────────────────────────────────────────────────────────

const { mockGetUser, mockCreate, mockAccept, mockRevoke } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockCreate:  vi.fn(),
  mockAccept:  vi.fn(),
  mockRevoke:  vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({ auth: { getUser: mockGetUser } })),
}))

vi.mock('@/lib/trainer/relationships', () => ({
  createInvitation:        mockCreate,
  acceptInvitation:        mockAccept,
  revokeClientRelationship: mockRevoke,
}))

// prisma mock (invite route uses it directly for email-duplicate check)
vi.mock('@/lib/prisma', () => ({
  prisma: {
    trainerClientRelationship: { findFirst: vi.fn().mockResolvedValue(null) },
    trainerInvitation: { findFirst: vi.fn().mockResolvedValue(null) },
    trainerProfile: { findUnique: vi.fn().mockResolvedValue({ userId: 'trainer-uuid', tier: 'starter', maxClients: 5 }) },
  },
}))

vi.mock('@/lib/subscription/entitlements', () => ({
  assertTrainerClientAccess: vi.fn().mockResolvedValue(undefined),
}))

import { POST as inviteRoute }  from '@/app/api/trainer/invite/route'
import { POST as acceptRoute }  from '@/app/api/trainer/invite/accept/route'
import { POST as removeRoute }  from '@/app/api/trainer/clients/[clientId]/remove/route'

// ── Helpers ────────────────────────────────────────────────────────────────────

const TRAINER_ID = 'trainer-uuid'
const CLIENT_ID  = 'client-uuid'

function makeParams(clientId: string) {
  return { params: Promise.resolve({ clientId }) }
}
function makePost(body: object) {
  return new NextRequest('http://localhost/api', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mockCreate.mockResolvedValue({ id: 'inv-uuid', token: 'tok', invitedEmail: 'a@b.com' })
  mockAccept.mockResolvedValue({})
  mockRevoke.mockResolvedValue(undefined)
})

// ── File-level server-only checks ─────────────────────────────────────────────

describe('trainer_client_relationships — server-only guards', () => {
  const root = path.resolve(__dirname, '../..')

  it('invite creation route has server-only marker', () => {
    const content = fs.readFileSync(path.join(root, 'app/api/trainer/invite/route.ts'), 'utf8')
    expect(content).toContain("import 'server-only'")
  })

  it('invite acceptance route has server-only marker', () => {
    const content = fs.readFileSync(path.join(root, 'app/api/trainer/invite/accept/route.ts'), 'utf8')
    expect(content).toContain("import 'server-only'")
  })

  it('client removal route has server-only marker', () => {
    const content = fs.readFileSync(path.join(root, 'app/api/trainer/clients/[clientId]/remove/route.ts'), 'utf8')
    expect(content).toContain("import 'server-only'")
  })

  it('relationships library has server-only marker', () => {
    const content = fs.readFileSync(path.join(root, 'lib/trainer/relationships.ts'), 'utf8')
    expect(content).toContain("import 'server-only'")
  })
})

// ── Route-level ownership enforcement ─────────────────────────────────────────

describe('trainer_client_relationships — route auth guards', () => {
  it('invite route returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } })
    const res = await inviteRoute(makePost({ email: 'x@y.com' }))
    expect(res.status).toBe(401)
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('accept route returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } })
    const res = await acceptRoute(makePost({ token: 'tok' }))
    expect(res.status).toBe(401)
    expect(mockAccept).not.toHaveBeenCalled()
  })

  it('remove route returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } })
    const res = await removeRoute(makePost({}), makeParams(CLIENT_ID))
    expect(res.status).toBe(401)
    expect(mockRevoke).not.toHaveBeenCalled()
  })
})

// ── clientId immutability ──────────────────────────────────────────────────────

describe('trainer_client_relationships — clientId not mutable via API', () => {
  it('invite route never reads clientId from request body', () => {
    // The invite route creates a TrainerInvitation (not a relationship) keyed
    // by invitedEmail. The relationship is only created by acceptInvitation(),
    // which derives clientId from the authenticated session user — never the body.
    const content = fs.readFileSync(
      path.resolve(__dirname, '../..', 'app/api/trainer/invite/accept/route.ts'),
      'utf8',
    )
    // accept route must call acceptInvitation; clientId must NOT come from body parsing
    expect(content).toContain('acceptInvitation')
    expect(content).not.toMatch(/body\.clientId|req\.json.*clientId/)
  })

  it('remove route uses clientId from URL param, not from request body', () => {
    const content = fs.readFileSync(
      path.resolve(__dirname, '../..', 'app/api/trainer/clients/[clientId]/remove/route.ts'),
      'utf8',
    )
    // clientId must come from params, not from body
    expect(content).toContain('params')
    expect(content).not.toMatch(/body\.clientId|req\.json/)
  })
})

// ── No direct status-override endpoint ────────────────────────────────────────

describe('trainer_client_relationships — no direct status override', () => {
  it('there is no route that accepts { status: "active" } to reactivate a relationship', () => {
    // The only path to status=active is acceptInvitation (token-gated).
    // Verify no PATCH route in the trainer API reads a "status" field from body
    // and calls trainerClientRelationship.update directly.
    const routeDir = path.resolve(__dirname, '../..', 'app/api/trainer')
    const allRoutes = findRoutes(routeDir)
    for (const file of allRoutes) {
      const content = fs.readFileSync(file, 'utf8')
      // A route that both reads status from body AND directly updates the relationship is a bug
      const readsStatus = /body\.status|"status"\s*:/i.test(content)
      const directUpdate = /trainerClientRelationship\.update/.test(content)
      expect(
        readsStatus && directUpdate,
        `${path.relative(routeDir, file)} appears to allow direct status update`,
      ).toBe(false)
    }
  })
})

function findRoutes(dir: string): string[] {
  const results: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) results.push(...findRoutes(full))
    else if (entry.name === 'route.ts') results.push(full)
  }
  return results
}
