import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { deleteWorkoutInTransaction } from '@/lib/training/delete-workout'
import { lockImportUser, IMPORT_TX_OPTIONS } from '@/lib/importers/batch-lock'
import { isBatchId, isRecord } from '@/lib/importers/write-validation'

export const maxDuration = 60
type Params = { params: Promise<{ batchId: string }> }
const error = (message: string, status: number) => Response.json({ error: message }, { status })

export async function GET(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return error('Unauthorized', 401)
  const { batchId } = await params
  if (!isBatchId(batchId)) return error('Batch not found.', 404)
  const batch = await prisma.importBatch.findFirst({
    where: { id: batchId, userId: user.id },
    select: { id: true, source: true, status: true, totalWorkouts: true, importedCount: true, skippedCount: true, errorCount: true, createdAt: true, completedAt: true, nextChunk: true, _count: { select: { workouts: true } } },
  })
  return batch ? Response.json({ batch }) : error('Batch not found.', 404)
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return error('Unauthorized', 401)
  const { batchId } = await params
  if (!isBatchId(batchId)) return error('Batch not found.', 404)
  let body: unknown
  try { body = await req.json() } catch { return error('Invalid JSON.', 400) }
  if (!isRecord(body) || body.status !== 'completed') return error('Only completion is accepted.', 400)
  try {
    return await prisma.$transaction(async tx => {
      await lockImportUser(tx, user.id)
      const batch = await tx.importBatch.findFirst({ where: { id: batchId, userId: user.id } })
      if (!batch) return error('Batch not found.', 404)
      if (batch.status === 'completed') return Response.json({ batch }) // lost-response retry
      if (batch.status !== 'processing') return error('Batch is not processing.', 409)
      if (batch.importedCount + batch.skippedCount !== batch.totalWorkouts) return error('Some workouts are still unprocessed.', 409)
      const updated = await tx.importBatch.update({ where: { id: batchId }, data: { status: 'completed', completedAt: new Date() } })
      return Response.json({ batch: updated })
    }, IMPORT_TX_OPTIONS)
  } catch { return error('Could not confirm import completion. Retry or review your batch.', 503) }
}

/**
 * First persist rollback intent under the same lock as import/finalization.
 * Then delete at most five workouts in an atomic transaction. Concurrent
 * undo requests serialize and re-read the remaining rows instead of sharing
 * a stale snapshot; retries following a failed/terminated request are safe.
 */
export async function DELETE(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return error('Unauthorized', 401)
  const { batchId } = await params
  if (!isBatchId(batchId)) return error('Batch not found.', 404)
  try {
    const claim = await prisma.$transaction(async tx => {
      await lockImportUser(tx, user.id)
      const batch = await tx.importBatch.findFirst({ where: { id: batchId, userId: user.id } })
      if (!batch) return 'missing'
      if (batch.status === 'rolled_back') return 'done'
      if (!['processing', 'completed', 'failed', 'rolling_back', 'rollback_partial'].includes(batch.status)) return 'invalid'
      await tx.importBatch.update({ where: { id: batchId }, data: { status: 'rolling_back' } })
      return 'claimed'
    }, IMPORT_TX_OPTIONS)
    if (claim === 'missing') return error('Batch not found.', 404)
    if (claim === 'invalid') return error('Batch cannot be undone.', 409)
    if (claim === 'done') return Response.json({ batchId, deleted: 0, remaining: 0, status: 'rolled_back' })
    return await prisma.$transaction(async tx => {
      await lockImportUser(tx, user.id)
      const batch = await tx.importBatch.findFirst({ where: { id: batchId, userId: user.id } })
      if (!batch) return error('Batch not found.', 404)
      if (batch.status === 'rolled_back') return Response.json({ batchId, deleted: 0, remaining: 0, status: 'rolled_back' })
      if (batch.status !== 'rolling_back' && batch.status !== 'rollback_partial') return error('Batch cannot be undone.', 409)
      const where = { importBatchId: batchId, userId: user.id }
      const workouts = await tx.workout.findMany({ where, select: { id: true }, take: 5, orderBy: { id: 'asc' } })
      for (const w of workouts) await deleteWorkoutInTransaction(w.id, user.id, tx)
      const remaining = await tx.workout.count({ where })
      const status = remaining ? 'rolling_back' : 'rolled_back'
      await tx.importBatch.update({ where: { id: batchId }, data: { status, ...(remaining ? {} : { completedAt: new Date() }) } })
      return Response.json({ batchId, deleted: workouts.length, remaining, status })
    }, IMPORT_TX_OPTIONS)
  } catch {
    // Rollback intent remains persisted (if claimed); no partial transaction
    // deletions can survive. Another DELETE continues with remaining rows.
    return error('Undo could not finish. Retry to remove the remaining imported workouts.', 503)
  }
}
