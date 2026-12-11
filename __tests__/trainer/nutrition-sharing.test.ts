import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/trainer/clients/[clientId]/nutrition/route'
import { PATCH } from '@/app/api/training/nutrition-sharing/route'

const { findFirst, getDailyNutritionLog, upsert } = vi.hoisted(() => ({
  findFirst: vi.fn(), getDailyNutritionLog: vi.fn(), upsert: vi.fn(),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'signed-in-user' } } }) } }),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: { trainerClientRelationship: { findFirst }, trainerNutritionSharing: { upsert } },
}))
vi.mock('@/lib/nutrition/daily-log', () => ({ getDailyNutritionLog }))
beforeEach(() => vi.resetAllMocks())

function trainerRequest(date: string) {
  return GET(new NextRequest('http://localhost/nutrition?date=' + date), {
    params: Promise.resolve({ clientId: 'bob' }),
  })
}

it('blocks the food log without sharing on the active trainer-client relationship', async () => {
  findFirst.mockResolvedValue(null)
  expect((await trainerRequest('2026-12-11')).status).toBe(403)
  expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { trainerId: 'signed-in-user', clientId: 'bob', status: 'active', revokedAt: null, nutritionSharing: { isNot: null } },
  }))
  expect(getDailyNutritionLog).not.toHaveBeenCalled()
})

it('reads only the chosen client and date when sharing is enabled', async () => {
  findFirst.mockResolvedValue({ id: 'relationship' })
  getDailyNutritionLog.mockResolvedValue({ entries: [{ mealType: 'breakfast' }] })
  const result = await trainerRequest('2026-12-11')
  expect(result.status).toBe(200)
  expect(await result.json()).toEqual({ entries: [{ mealType: 'breakfast' }] })
  expect(getDailyNutritionLog).toHaveBeenCalledWith('bob', new Date('2026-12-11'))
})

it('only lets the client change sharing for their own active relationship', async () => {
  findFirst.mockResolvedValue(null)
  const id = '0d896202-1fad-4a73-8597-ade71f8e7d56'
  const result = await PATCH(new Request('http://localhost/nutrition-sharing', {
    method: 'PATCH',
    body: JSON.stringify({ id, shared: true }),
  }))
  expect(result.status).toBe(404)
  expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { id, clientId: 'signed-in-user', status: 'active', revokedAt: null },
  }))
  expect(upsert).not.toHaveBeenCalled()
})
