import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse as hevy } from '@/lib/importers/hevy'
import { parse as strong } from '@/lib/importers/strong'
import { parse as fitnotes } from '@/lib/importers/fitnotes'
import { applyResolutions, makeChunks } from '@/lib/importers/wizard-logic'
import { workoutSourceId } from '@/lib/importers/fingerprint'

const h = vi.hoisted(() => ({
  user: 'user-1' as string | null,
  db: {} as any,
  reconcile: vi.fn(),
  delete: vi.fn(),
}))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: h.user ? { id: h.user } : null } }) } }),
}))
vi.mock('@/lib/prisma', () => ({ prisma: h.db }))
vi.mock('@/lib/training/pr-reconciliation', () => ({ reconcilePRsForImportedWorkout: h.reconcile }))
vi.mock('@/lib/training/delete-workout', () => ({ deleteWorkoutInTransaction: h.delete }))
import { POST, GET as LIST } from '@/app/api/training/import/batch/route'
import { GET, PATCH, DELETE } from '@/app/api/training/import/batch/[batchId]/route'

const ID = '11111111-1111-4111-8111-111111111111'
const ID2 = '22222222-2222-4222-8222-222222222222'
const YMV = 'ymv:550e8400-e29b-41d4-a716-446655440000'
const CUSTOM = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890'
const base = {
  rawSourceTimestamp: '2024-06-01 09:00:00', title: 'Push Day',
  startedAt: '2024-06-01T09:00:00Z', endedAt: null, durationSecs: null, notes: null,
  sourceId: workoutSourceId({ source: 'hevy', rawSourceTimestamp: '2024-06-01 09:00:00', name: 'Push Day' }),
  contentHash: 'not-trusted',
  exercises: [{
    sourceName: 'Bench Press', resolvedExerciseId: YMV, trackingType: 'strength',
    sets: [{ order: 1, weightKg: 100, reps: 8, durationSecs: null, distanceM: null, rpe: 8, notes: 'test note', setType: 'working' }],
  }],
}
let batches: Map<string, any>, workouts: any[], tail: Promise<void>, serial = 0
const req = (method: string, body?: unknown) => new NextRequest('http://localhost/api/training/import/batch', {
  method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
})
const params = (id = ID) => ({ params: Promise.resolve({ batchId: id }) })
const init = (count = 1, id = ID, format = 'hevy') => POST(req('POST', { batchId: id, format, initialize: true, totalWorkouts: count }))
const chunk = (ws: unknown[] = [base], index = 0, id = ID, format = 'hevy') => POST(req('POST', { batchId: id, format, chunkIndex: index, workouts: ws }))
const finish = (id = ID) => PATCH(req('PATCH', { status: 'completed' }), params(id))
const undo = (id = ID) => DELETE(req('DELETE'), params(id))

/**
 * Stateful transaction double. Models commit/rollback and serialized owner
 * mutations; asserts real handlers use transaction-scoped reads/writes.
 * A real PostgreSQL concurrency run is still required before release.
 */
beforeEach(() => {
  h.user = 'user-1'
  batches = new Map(); workouts = []; tail = Promise.resolve(); serial = 0
  h.reconcile.mockReset().mockResolvedValue({ prCount: 1 })
  h.delete.mockReset().mockImplementation(async (id: string, user: string) => {
    workouts = workouts.filter(w => w.id !== id || w.userId !== user)
  })
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ id: 'user-1' }]),
    ymoveExerciseCatalog: { findMany: vi.fn().mockImplementation(async ({ where }) => where.ymoveId.in.filter((id: string) => id === YMV.slice(4)).map((ymoveId: string) => ({ ymoveId }))) },
    customExercise: { findMany: vi.fn().mockImplementation(async ({ where }) => where.userId === 'user-1' && where.id.in.includes(CUSTOM) ? [{ id: CUSTOM, userId: 'user-1' }] : []) },
    importBatch: {
      findFirst: vi.fn().mockImplementation(async ({ where }) => {
        const b = batches.get(where.id)
        return b?.userId === where.userId ? { ...b, _count: { workouts: workouts.filter(w => w.importBatchId === b.id).length } } : null
      }),
      findMany: vi.fn().mockImplementation(async ({ where }) => [...batches.values()].filter(b => b.userId === where.userId)),
      create: vi.fn().mockImplementation(async ({ data }) => {
        if (batches.has(data.id)) throw Error('duplicate')
        const b = { ...data, importedCount: 0, skippedCount: 0, errorCount: 0, nextChunk: 0, lastChunkHash: null, lastChunkResult: null }
        batches.set(b.id, b); return b
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const b = batches.get(where.id)
        for (const [key, value] of Object.entries(data)) {
          b[key] = value && typeof value === 'object' && 'increment' in value ? b[key] + (value as any).increment : value
        }
        return { ...b }
      }),
    },
    workout: {
      findFirst: vi.fn().mockImplementation(async ({ where }) => workouts.find(w => w.userId === where.userId && w.importSourceId === where.importSourceId) ?? null),
      create: vi.fn().mockImplementation(async ({ data }) => { const w = { ...data, id: 'w-' + ++serial }; workouts.push(w); return w }),
      findMany: vi.fn().mockImplementation(async ({ where, take }) => workouts.filter(w => w.userId === where.userId && w.importBatchId === where.importBatchId).slice(0, take)),
      count: vi.fn().mockImplementation(async ({ where }) => workouts.filter(w => w.userId === where.userId && w.importBatchId === where.importBatchId).length),
    },
  }
  Object.assign(h.db, {
    importBatch: tx.importBatch,
    $transaction: vi.fn().mockImplementation(async (fn: (tx: any) => Promise<any>) => {
      const prior = tail; let done!: () => void
      tail = new Promise(resolve => { done = resolve }); await prior
      const snapshot = structuredClone({ batches, workouts })
      try { return await fn(tx) }
      catch (err) { batches = snapshot.batches; workouts = snapshot.workouts; throw err }
      finally { done() }
    }),
  })
})

it('requires authentication for every mutation and read', async () => {
  h.user = null
  for (const result of await Promise.all([init(), chunk(), finish(), undo(), GET(req('GET'), params()), LIST()])) expect(result.status).toBe(401)
})
it('initializes without writing workouts and permits an initialization retry', async () => {
  expect((await init()).status).toBe(201)
  expect((await init()).status).toBe(200)
  expect(workouts).toHaveLength(0)
  expect(batches.size).toBe(1)
})
it('rejects a different declared total or format on restart', async () => {
  await init(); expect((await init(2)).status).toBe(409); expect((await init(1, ID, 'strong')).status).toBe(409)
})
it('rejects cross-user access to read, write, finalize or undo', async () => {
  await init(); h.user = 'user-2'
  expect((await GET(req('GET'), params())).status).toBe(404)
  expect((await chunk()).status).toBe(404)
  expect((await finish()).status).toBe(404)
  expect((await undo()).status).toBe(404)
  expect((await (await LIST()).json()).batches).toEqual([])
})
it.each([null, [], {}, { ...base, exercises: [] }, { ...base, exercises: [null] },
  { ...base, exercises: [...base.exercises, { ...base.exercises[0], resolvedExerciseId: undefined }] },
  { ...base, notes: {} }, { ...base, rawSourceTimestamp: '' }, { ...base, title: [] },
  { ...base, exercises: [{ ...base.exercises[0], sets: [] }] },
  ...[{ reps: 8.5 }, { reps: -1 }, { weightKg: '100' }, { weightKg: 1001 }, { distanceM: -1 },
      { order: 2 }, { setType: 'warm_up' }, { rpe: 11 }, { durationSecs: 0.5 }, { notes: 123 }]
    .map(change => ({ ...base, exercises: [{ ...base.exercises[0], sets: [{ ...base.exercises[0].sets[0], ...change }] }] })),
])('rejects malformed nested payload %# before a transaction', async (bad) => {
  await init(); h.db.$transaction.mockClear()
  expect((await chunk([bad])).status).toBe(400)
  expect(h.db.$transaction).not.toHaveBeenCalled()
  expect(workouts).toHaveLength(0)
})
it('does not accept an uninitialized batch', async () => expect((await chunk()).status).toBe(404))
it('rejects identity mismatch and future dates before writing', async () => {
  await init()
  expect((await chunk([{ ...base, sourceId: 'bad' }])).status).toBe(400)
  expect((await chunk([{ ...base, startedAt: '2099-01-01T00:00:00Z' }])).status).toBe(400)
  expect(workouts).toHaveLength(0)
})
it.each(['unknown', 'ymv:11111111-1111-4111-8111-111111111111', ID2])('rejects unknown or foreign exercise %s', async id => {
  await init(); expect((await chunk([{ ...base, exercises: [{ ...base.exercises[0], resolvedExerciseId: id }] }])).status).toBe(403)
})
it('accepts owned custom exercise', async () => {
  await init(); expect((await chunk([{ ...base, exercises: [{ ...base.exercises[0], resolvedExerciseId: CUSTOM }] }])).status).toBe(201)
})
it('stores actuals, set notes and server content hash, without fabricated targets', async () => {
  await init(); expect((await chunk()).status).toBe(201)
  expect(workouts[0].importContentHash).toMatch(/^[0-9a-f]{32}$/)
  expect(workouts[0].notes).toContain('Bench Press — set 1: test note')
  expect(workouts[0].exercises.create[0].sets.create[0]).toMatchObject({ actualWeightKg: 100, actualReps: 8, completed: true })
  expect(workouts[0].exercises.create[0].sets.create[0]).not.toHaveProperty('targetReps')
})
it('replays an identical lost-response chunk exactly once', async () => {
  await init()
  const first = await (await chunk()).json(), second = await (await chunk()).json()
  expect(second).toEqual(first); expect(workouts).toHaveLength(1)
  expect(batches.get(ID).importedCount).toBe(1); expect(h.reconcile).toHaveBeenCalledTimes(1)
})
it('rejects changed replay, skipped chunk and over-declared count', async () => {
  await init()
  expect((await chunk([base], 1)).status).toBe(409)
  expect((await chunk([base, base])).status).toBe(400)
  await chunk()
  expect((await chunk([{ ...base, exercises: [{ ...base.exercises[0], trackingType: 'carry' }] }])).status).toBe(409)
})
it('deduplicates across batches and detects a changed exercise mapping', async () => {
  await init(); await chunk(); await finish()
  await init(1, ID2)
  const r = await (await chunk([base], 0, ID2)).json()
  expect(r).toMatchObject({ imported: 0, skipped: 1, conflicts: [] })
  const id3 = '33333333-3333-4333-8333-333333333333'
  await init(1, id3)
  const conflict = await (await chunk([{ ...base, exercises: [{ ...base.exercises[0], resolvedExerciseId: CUSTOM }] }], 0, id3)).json()
  expect(conflict.conflicts).toEqual([base.sourceId]); expect(workouts).toHaveLength(1)
})
it('rolls back the entire chunk and counters when PR reconciliation fails', async () => {
  await init(); h.reconcile.mockRejectedValueOnce(Error('PR error'))
  expect((await chunk()).status).toBe(503)
  expect(workouts).toHaveLength(0); expect(batches.get(ID).nextChunk).toBe(0)
  expect((await chunk()).status).toBe(201)
})
it('refuses premature finalization and makes completion retryable', async () => {
  await init(); expect((await finish()).status).toBe(409)
  await chunk(); expect((await finish()).status).toBe(200); expect((await finish()).status).toBe(200)
  expect((await chunk()).status).toBe(409)
})
it('prevents writes after rollback and preserves an unrelated workout', async () => {
  await init(); await chunk()
  workouts.push({ id: 'regular', userId: 'user-1' })
  expect((await undo()).status).toBe(200)
  expect(workouts.map(w => w.id)).toEqual(['regular'])
  expect((await chunk()).status).toBe(409); expect((await finish()).status).toBe(409)
  expect((await undo()).status).toBe(200)
})
it('undo is bounded, resumable, and concurrent requests do not double-delete', async () => {
  await init(6)
  const list = Array.from({ length: 6 }, (_, i) => {
    const rawSourceTimestamp = '2024-06-0' + (i + 1) + ' 09:00:00'
    return { ...base, rawSourceTimestamp, sourceId: workoutSourceId({ source: 'hevy', rawSourceTimestamp, name: base.title }) }
  })
  await chunk(list)
  const [a, b] = await Promise.all([undo(), undo()])
  expect(a.status).toBe(200); expect(b.status).toBe(200)
  expect(h.delete).toHaveBeenCalledTimes(6); expect(workouts).toHaveLength(0)
  expect(batches.get(ID).status).toBe('rolled_back')
})
it('rollback failure preserves intent and retries safely', async () => {
  await init(); await chunk()
  h.delete.mockRejectedValueOnce(Error('DB failure'))
  expect((await undo()).status).toBe(503)
  expect(batches.get(ID).status).toBe('rolling_back'); expect(workouts).toHaveLength(1)
  expect((await chunk()).status).toBe(409)
  expect((await undo()).status).toBe(200); expect(workouts).toHaveLength(0)
})
it('serializes an overlapping chunk and undo', async () => {
  await init()
  await Promise.all([chunk(), undo()])
  expect(workouts).toHaveLength(0); expect(batches.get(ID).status).toBe('rolled_back')
})
it.each([['hevy', hevy], ['strong', strong], ['fitnotes', fitnotes]] as const)('imports actual parsed %s fixture, finalizes and undoes via handlers', async (format, parse) => {
  const csv = readFileSync(join(__dirname, 'fixtures', format + '-sample.csv'), 'utf8')
  const parsed = parse(csv, { weightUnit: 'kg', timezone: 'UTC' })
  expect(parsed.errors).toEqual([])
  const map = new Map(parsed.workouts.flatMap(w => w.exercises.map(e => [e.sourceName, { action: 'confirmed' as const, resolvedExerciseId: YMV }] as const)))
  const chunks = makeChunks(applyResolutions(parsed.workouts, map))
  await init(chunks.flat().length, ID, format)
  for (let i = 0; i < chunks.length; i++) expect((await chunk(chunks[i], i, ID, format)).status).toBe(201)
  expect(workouts.length).toBe(parsed.workouts.length)
  expect((await finish()).status).toBe(200)
  expect((await GET(req('GET'), params())).status).toBe(200)
  expect((await undo()).status).toBe(200); expect(workouts).toHaveLength(0)
})
