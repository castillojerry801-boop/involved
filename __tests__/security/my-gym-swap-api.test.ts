import { beforeEach, describe, expect, it, vi } from 'vitest'
const f = vi.hoisted(() => ({
  getUser: vi.fn(), findFirst: vi.fn(), catalog: vi.fn(), profile: vi.fn(),
  prefs: vi.fn(), verifyYmv: vi.fn(), resolve: vi.fn(), verifiedCustom: vi.fn(),
  transaction: vi.fn(), remove: vi.fn(), create: vi.fn(), grouped: vi.fn(),
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: f.getUser } }) }))
vi.mock('@/lib/prisma', () => ({ prisma: {
  workoutExercise: { findFirst: f.findFirst }, equipmentProfile: { findFirst: f.profile },
  ymoveExerciseCatalog: { findMany: f.catalog }, $transaction: f.transaction,
}}))
vi.mock('@/lib/ymove/resolver', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/ymove/resolver')>(),
  verifyYmvIds: f.verifyYmv, resolveExerciseMeta: f.resolve,
}))
vi.mock('@/lib/training/custom-exercises', () => ({ verifyCustomExerciseIds: f.verifiedCustom }))
vi.mock('@/lib/training/exercise-queries', () => ({ getUserPreferenceMap: f.prefs }))
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/workouts/[id]/exercises/[exerciseId]/alternatives/route'
import { PATCH } from '@/app/api/workouts/[id]/exercises/[exerciseId]/route'
import { recordedSetWhere } from '@/lib/training/swap-guard'

const params = { params: Promise.resolve({ id: 'workout-1', exerciseId: 'row-1' }) }
const query = () => new NextRequest('http://localhost/api/workouts/workout-1/exercises/row-1/alternatives')
const swap = () => new NextRequest('http://localhost/api/workouts/workout-1/exercises/row-1', {
  method: 'PATCH', body: JSON.stringify({ newExerciseId: 'ymv:22222222-2222-4222-8222-222222222222', expectedExerciseId: 'ymv:11111111-1111-4111-8111-111111111111' }),
})
const row = { id: 'row-1', exerciseId: 'ymv:11111111-1111-4111-8111-111111111111', trackingType: 'strength', order: 2, targetSets: 1, restSeconds: 90,
  workout: { status: 'in_progress', exercises: [{ exerciseId: 'ymv:11111111-1111-4111-8111-111111111111' }], programDayId: null }, sets: [] }
const meta = { id: 'ymv:11111111-1111-4111-8111-111111111111', name: 'Barbell Bench Press', bodyPart: 'chest', target: 'chest', equipment: 'barbell', secondaryMuscles: [], instructions: [], description: '' }
beforeEach(() => {
  vi.resetAllMocks()
  f.getUser.mockResolvedValue({ data: { user: { id: 'owner' } } })
  f.findFirst.mockResolvedValue(row)
  f.resolve.mockResolvedValue(meta)
  f.catalog.mockResolvedValue([])
  f.profile.mockResolvedValue({ name: 'Home', items: [{ equipment: 'dumbbell' }] })
  f.prefs.mockResolvedValue(new Map())
  f.verifiedCustom.mockResolvedValue(true); f.verifyYmv.mockResolvedValue(true)
  f.remove.mockResolvedValue({ count: 1 }); f.create.mockResolvedValue({ id: 'new-row' })
  f.transaction.mockImplementation(async fn => fn({
    workoutExercise: { findFirst: f.findFirst, deleteMany: f.remove, create: f.create },
    programExercise: { findFirst: f.grouped },
  }))
})
describe('owner-scoped quick alternatives', () => {
  it('requires an authenticated account', async () => {
    f.getUser.mockResolvedValueOnce({ data: { user: null } })
    expect((await GET(query(), params)).status).toBe(401)
    expect(f.findFirst).not.toHaveBeenCalled()
  })
  it('filters by workout and account, returning not found if not owned', async () => {
    f.findFirst.mockResolvedValueOnce(null)
    expect((await GET(query(), params)).status).toBe(404)
    expect(f.findFirst.mock.calls[0][0].where).toEqual({id:'row-1',workoutId:'workout-1',workout:{userId:'owner'}})
  })
  it('does not offer quick swaps for a saved standalone group', async () => {
    f.findFirst.mockResolvedValueOnce({...row,sequencingGroup:'fit-manual'})
    const response = await GET(query(), params)
    expect(response.status).toBe(200)
    expect((await response.json()).substitutes).toEqual([])
    expect(f.profile).not.toHaveBeenCalled()
  })
  it('rejects recorded sets before loading any recommendations', async () => {
    f.findFirst.mockResolvedValueOnce({...row,sets:[{id:'logged'}]})
    expect((await GET(query(), params)).status).toBe(409)
    expect(f.profile).not.toHaveBeenCalled()
    expect(f.findFirst.mock.calls[0][0].include.sets.where).toEqual(recordedSetWhere)
  })
})
describe('safe replacement', () => {
  it('does not replace when workout is not owned', async () => {
    f.findFirst.mockResolvedValueOnce(null)
    expect((await PATCH(swap(), params)).status).toBe(404)
    expect(f.transaction).not.toHaveBeenCalled()
  })
  it('atomically replaces only unlogged sets and drops old weight', async () => {
    f.findFirst.mockResolvedValueOnce(row).mockResolvedValueOnce({...row,sets:[{setNumber:1,setType:'working',targetReps:10,targetWeightKg:100}]})
    expect((await PATCH(swap(), params)).status).toBe(200)
    expect(f.transaction.mock.calls[0][1]).toEqual({isolationLevel:'Serializable'})
    expect(f.remove.mock.calls[0][0].where).toMatchObject({sets:{none:recordedSetWhere},workout:{userId:'owner',status:{in:['planned','in_progress']}}})
    expect(f.create.mock.calls[0][0].data).toMatchObject({exerciseId:'ymv:22222222-2222-4222-8222-222222222222',order:2,sets:{create:[{setNumber:1,targetReps:10}]}})
    expect(f.create.mock.calls[0][0].data.sets.create[0]).not.toHaveProperty('targetWeightKg')
  })
  it('never creates a new row if a concurrent set prevents deletion', async () => {
    f.remove.mockResolvedValueOnce({count:0})
    expect((await PATCH(swap(), params)).status).toBe(409)
    expect(f.create).not.toHaveBeenCalled()
  })
  it('refuses to break a saved standalone superset', async () => {
    f.findFirst.mockResolvedValueOnce(row).mockResolvedValueOnce({...row,sequencingGroup:'fit-manual'})
    expect((await PATCH(swap(), params)).status).toBe(409)
    expect(f.remove).not.toHaveBeenCalled()
  })
  it('refuses to break program supersets', async () => {
    f.findFirst.mockResolvedValueOnce(row).mockResolvedValueOnce({...row,workout:{...row.workout,programDayId:'day'}})
    f.grouped.mockResolvedValueOnce({id:'group'})
    expect((await PATCH(swap(), params)).status).toBe(409)
    expect(f.remove).not.toHaveBeenCalled()
  })
})
