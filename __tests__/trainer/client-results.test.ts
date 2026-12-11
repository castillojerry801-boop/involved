import { it, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/trainer/clients/[clientId]/route'

const { access, workouts, catalog, records } = vi.hoisted(() => ({
  access: vi.fn(), workouts: vi.fn(), catalog: vi.fn(), records: vi.fn(),
}))
vi.mock('@/lib/subscription/entitlements', () => ({ assertTrainerClientAccess: access }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'trainer' } } }) } }),
}))
vi.mock('@/lib/prisma', () => {
  const empty = { findMany: async () => [] }
  return { prisma: {
    profile: { findUnique: async () => ({ id: 'bob' }) },
    workout: { findMany: workouts }, personalRecord: { findMany: records },
    ymoveExerciseCatalog: { findMany: catalog },
    trainerClientThread: { findUnique: async () => null }, vTrainerDraft: { count: async () => 0 },
    goal: empty, program: empty, trainerNote: empty, trainerClientTarget: empty,
  } }
})

function request() {
  return GET(new NextRequest('http://localhost/api/trainer/clients/bob'), {
    params: Promise.resolve({ clientId: 'bob' }),
  })
}
it('requires an active relationship before reading results', async () => {
  access.mockRejectedValueOnce(new Error('inactive'))
  const calls = workouts.mock.calls.length
  expect((await request()).status).toBe(403)
  expect(access).toHaveBeenCalledWith('trainer', 'bob')
  expect(workouts).toHaveBeenCalledTimes(calls)
})
it('resolves YMove names once and keeps targets separate from completed values', async () => {
  const ymoveId = 'de7f1e4f-cb03-446d-b768-4a93baae1ab2'
  const exerciseId = 'ymv:' + ymoveId
  catalog.mockResolvedValue([{ ymoveId, name: 'Barbell Bench Press' }])
  records.mockResolvedValue([{ workoutId: 'w', exerciseId, metric: 'weight', value: 68.04 }])
  const sets = [
    { completed: true, targetWeightKg: '61.24', actualWeightKg: '68.04' },
    { completed: false, targetWeightKg: '61.24', actualWeightKg: null },
  ]
  workouts.mockResolvedValueOnce([{
    title: 'Monday', programDay: { program: { userId: 'bob', name: 'Chest' } },
    exercises: [{ exerciseId, sets }],
  }]).mockResolvedValueOnce([])
  const result = await (await request()).json()
  expect(result.recentWorkouts[0]).toMatchObject({
    programName: 'Chest', totalSets: 1, exercises: [{ name: 'Barbell Bench Press', sets }],
  })
  expect(result.personalRecords[0].name).toBe('Barbell Bench Press')
  expect(catalog).toHaveBeenCalledTimes(1)
})
