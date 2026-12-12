import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { nextDueDateAfter, parseCalendarDate } from '@/lib/checkins/schedule'
import { POST as submit } from '@/app/api/training/checkins/route'
import { PATCH as review } from '@/app/api/trainer/clients/[clientId]/checkins/[checkInId]/route'
import { PATCH as reschedule } from '@/app/api/trainer/clients/[clientId]/checkins/schedule/route'

const mocks = vi.hoisted(() => ({
  access: vi.fn(), active: vi.fn(), checkIn: vi.fn(), schedule: vi.fn(),
  updateSchedule: vi.fn(), updateMany: vi.fn(), upsert: vi.fn(), findPending: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'actor' } } }) } }),
}))
vi.mock('@/lib/subscription/entitlements', () => ({ assertTrainerClientAccess: mocks.access }))
vi.mock('@/lib/prisma', () => {
  const prisma = {
    trainerClientRelationship: { findFirst: mocks.active, findUnique: mocks.active },
    checkIn: { findUnique: mocks.checkIn, findFirst: mocks.findPending, updateMany: mocks.updateMany, upsert: mocks.upsert },
    checkInSchedule: { findUnique: mocks.schedule, update: mocks.updateSchedule },
    $transaction: <T,>(run: (db: unknown) => T) => run(prisma),
  }
  return { prisma }
})

const dueDate = new Date('2026-12-12')
const schedule = { id: 'schedule', cadence: 'biweekly', pausedAt: null, nextDueDate: dueDate }
const params = { params: Promise.resolve({ clientId: 'client', checkInId: 'entry' }) }
function request(method: string, body: object) {
  return new NextRequest('http://localhost/checkins', { method, body: JSON.stringify(body) })
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.active.mockResolvedValue({ id: 'active' })
  mocks.schedule.mockResolvedValue(schedule)
  mocks.updateSchedule.mockResolvedValue(schedule)
  mocks.checkIn.mockResolvedValue({ id: 'entry', trainerId: 'actor', clientId: 'client', relationshipId: 'active', dueDate, schedule })
  mocks.upsert.mockResolvedValue({ id: 'next', status: 'scheduled' })
})

it('handles month-end dates and rejects invalid dates', () => {
  expect(nextDueDateAfter(new Date('2027-01-31'), 'monthly')?.toISOString().slice(0, 10)).toBe('2027-02-28')
  expect(parseCalendarDate('2027-02-29')).toBeNull()
  expect(nextDueDateAfter(dueDate, 'one_time')).toBeNull()
})

it('submits only a scheduled, unpaused entry on the active relationship', async () => {
  mocks.updateMany.mockResolvedValue({ count: 0 })
  expect((await submit(request('POST', { checkInId: 'old' }))).status).toBe(409)
  expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: 'old', clientId: 'actor', relationshipId: 'active', status: 'scheduled', schedule: { pausedAt: null } },
  }))
})

it('blocks a trainer with no active relationship before reading the entry', async () => {
  mocks.access.mockRejectedValueOnce(new Error('Forbidden'))
  expect((await review(request('PATCH', { reviewed: true }), params)).status).toBe(403)
  expect(mocks.checkIn).not.toHaveBeenCalled()
})

it('reviews once and schedules one check-in two weeks after the due date', async () => {
  mocks.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 })
  expect((await review(request('PATCH', { reviewed: true }), params)).status).toBe(200)
  expect((await review(request('PATCH', { reviewed: true }), params)).status).toBe(409)
  expect(mocks.upsert).toHaveBeenCalledTimes(1)
  expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
    where: { scheduleId_dueDate: { scheduleId: 'schedule', dueDate: new Date('2026-12-26') } },
  }))
})

it('reschedules pending entries while keeping submitted and reviewed history', async () => {
  mocks.checkIn.mockResolvedValue(null)
  expect((await reschedule(request('PATCH', { nextDueDate: '2026-12-20' }), params)).status).toBe(200)
  expect(mocks.updateMany).toHaveBeenCalledWith({
    where: { scheduleId: 'schedule', status: 'scheduled', id: { not: 'next' } },
    data: { status: 'skipped' },
  })
})
