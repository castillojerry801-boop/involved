import 'server-only'
import { NextRequest } from 'next/server'
import type { Prisma } from '@prisma/client'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { reconcilePRsForImportedWorkout } from '@/lib/training/pr-reconciliation'
import type { ImportedWorkout } from '@/lib/importers/types'
import { isYmvId, isCustomExerciseId, parseYmvId } from '@/lib/exercises/identity'
import { sourceCalendarDate } from '@/lib/importers/export-date'
import { getAthleticExercise } from '@/lib/exercises/athletic'
import { workoutSourceId } from '@/lib/importers/fingerprint'
import { isRecord, isBatchId, VALID_FORMATS, MAX_BATCH_WORKOUTS, validateBatchPayload, identityName } from '@/lib/importers/write-validation'
import { lockImportUser, IMPORT_TX_OPTIONS } from '@/lib/importers/batch-lock'
import { cleanNotes, persistedContent, requestHash, storedContentHash } from '@/lib/importers/persisted-content'

export const maxDuration = 60

async function validateOwnership(ids: string[], userId: string, tx: Prisma.TransactionClient) {
  const ymv = ids.filter(isYmvId).map(id => parseYmvId(id)!)
  const custom = ids.filter(isCustomExerciseId)
  if (ymv.length + custom.length + ids.filter(id => !!getAthleticExercise(id)).length !== ids.length) return false
  if (ymv.length) {
    const rows = await tx.ymoveExerciseCatalog.findMany({ where: { ymoveId: { in: ymv } }, select: { ymoveId: true } })
    if (rows.length !== ymv.length) return false
  }
  if (custom.length) {
    const rows = await tx.customExercise.findMany({ where: { id: { in: custom }, userId }, select: { id: true, userId: true } })
    if (rows.length !== custom.length || rows.some(r => r.userId !== userId)) return false
  }
  return true
}

const error = (message: string, status: number) => Response.json({ error: message }, { status })

/** Owner-scoped batch discovery also handles navigation away from the wizard. */
export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return error('Unauthorized', 401)
  const batches = await prisma.importBatch.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: { id: true, source: true, status: true, importedCount: true, skippedCount: true, totalWorkouts: true, createdAt: true },
  })
  return Response.json({ batches })
}

/**
 * Initialize with a client-generated ID before any workout writes. Then process
 * ordered chunks atomically. The last receipt permits a lost-response retry
 * without changing counts, and the owner lock serializes every mutation.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return error('Unauthorized', 401)
  let body: unknown
  try { body = await req.json() } catch { return error('Invalid JSON.', 400) }
  if (!isRecord(body) || !isBatchId(body.batchId) || typeof body.format !== 'string' || !VALID_FORMATS.has(body.format)) return error('Invalid batch ID or format.', 400)
  const batchId = body.batchId
  const format = body.format

  if (body.initialize === true) {
    const total = body.totalWorkouts
    if (typeof total !== 'number' || !Number.isInteger(total) || total < 1 || total > MAX_BATCH_WORKOUTS) return error('Invalid total workout count.', 400)
    try {
      return await prisma.$transaction(async tx => {
        await lockImportUser(tx, user.id)
        const existing = await tx.importBatch.findFirst({ where: { id: batchId, userId: user.id } })
        if (existing) {
          if (existing.source !== format || existing.totalWorkouts !== total || existing.status !== 'processing') return error('Batch cannot be restarted.', 409)
          return Response.json({ batchId, nextChunk: existing.nextChunk })
        }
        await tx.importBatch.create({ data: { id: batchId, userId: user.id, source: format, status: 'processing', totalWorkouts: total } })
        return Response.json({ batchId, nextChunk: 0 }, { status: 201 })
      }, IMPORT_TX_OPTIONS)
    } catch { return error('Could not initialize import. Check your recent imports before retrying.', 503) }
  }

  const index = body.chunkIndex
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= MAX_BATCH_WORKOUTS) return error('Invalid chunk index.', 400)
  const validation = validateBatchPayload(body.workouts)
  if (validation) return error(validation, 400)
  const workouts = body.workouts as ImportedWorkout[]
  const now = new Date()
  for (const w of workouts) {
    const start = new Date(w.startedAt), end = w.endedAt ? new Date(w.endedAt) : start
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start > now || end > now || end < start) return error('Invalid or future workout date.', 400)
    if (w.sourceId !== workoutSourceId({ source: format, rawSourceTimestamp: w.rawSourceTimestamp, name: identityName(format, w) })) return error('Source identity mismatch.', 400)
  }
  for (const w of workouts) for (const ex of w.exercises) {
    const original = getAthleticExercise(ex.resolvedExerciseId!)
    if (original?.trackingType) ex.trackingType = original.trackingType
  }
  const hash = requestHash(workouts)
  try {
    return await prisma.$transaction(async tx => {
      await lockImportUser(tx, user.id)
      const batch = await tx.importBatch.findFirst({ where: { id: batchId, userId: user.id } })
      if (!batch) return error('Batch not found.', 404)
      if (batch.source !== format || batch.status !== 'processing') return error('Batch is not accepting workouts.', 409)
      if (index === batch.nextChunk - 1 && hash === batch.lastChunkHash && batch.lastChunkResult) {
        return Response.json(batch.lastChunkResult)
      }
      if (index !== batch.nextChunk) return error('Unexpected chunk index. Review this import before retrying.', 409)
      if (batch.importedCount + batch.skippedCount + workouts.length > batch.totalWorkouts) return error('Chunk exceeds declared workout count.', 400)
      const ids = [...new Set(workouts.flatMap(w => w.exercises.map(ex => ex.resolvedExerciseId!)))]
      if (!await validateOwnership(ids, user.id, tx)) return error('One or more exercise IDs are not available to this account.', 403)

      let imported = 0, skipped = 0
      const conflicts: string[] = []
      for (const w of workouts) {
        const contentHash = storedContentHash(w)
        const existing = await tx.workout.findFirst({
          where: { userId: user.id, importSourceId: w.sourceId },
          select: { importContentHash: true },
        })
        if (existing) {
          if (existing.importContentHash !== contentHash) conflicts.push(w.sourceId)
          skipped++
          continue
        }
        const content = persistedContent(w)
        // The model has no set-note field: preserve notes in the workout note
        // with exercise/set labels instead of silently losing them.
        const notes = [cleanNotes(w.notes), ...w.exercises.flatMap(ex => ex.sets.flatMap(s =>
          s.notes ? [`${ex.sourceName} — set ${s.order}: ${cleanNotes(s.notes)}`] : []))].filter(Boolean).join('\n')
        const created = await tx.workout.create({
          data: {
            userId: user.id, importBatchId: batchId, importSourceId: w.sourceId, importContentHash: contentHash,
            title: cleanNotes(w.title)?.trim() || 'Imported Workout',
            notes: notes || null,
            scheduledDate: sourceCalendarDate(w.rawSourceTimestamp, content.startedAt),
            status: 'completed', source: 'imported',
            ...content,
            exercises: { create: content.exercises },
          },
          select: { id: true, completedAt: true },
        })
        // Atomic with history: if PR reconciliation fails, the entire chunk
        // is rolled back, including the receipt and counters.
        await reconcilePRsForImportedWorkout(created.id, created.completedAt ?? content.completedAt, user.id, tx)
        imported++
      }
      const result = { batchId, imported, skipped, conflicts, prErrors: [], errors: [] }
      await tx.importBatch.update({
        where: { id: batchId },
        data: {
          importedCount: { increment: imported }, skippedCount: { increment: skipped },
          errorCount: { increment: conflicts.length }, nextChunk: { increment: 1 },
          lastChunkHash: hash, lastChunkResult: result,
        },
      })
      return Response.json(result, { status: 201 })
    }, IMPORT_TX_OPTIONS)
  } catch {
    // A failed transaction does not leave a partially committed chunk.
    // If the response was lost after commit, replay returns the saved receipt.
    return error('This chunk could not be confirmed. Check the saved batch or retry the same chunk.', 503)
  }
}
