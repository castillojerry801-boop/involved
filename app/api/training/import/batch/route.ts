/**
 * POST /api/training/import/batch
 *
 * Imports up to 25 completed workouts from a parsed CSV export.
 * Creates an ImportBatch record, then creates each workout with exercises and
 * sets marked as completed. Runs PR reconciliation per workout.
 *
 * Body: {
 *   format:       "hevy" | "strong" | "fitnotes"
 *   weightUnit:   "kg" | "lbs"
 *   timezone:     string
 *   batchId?:     string   — existing batch to continue (subsequent chunks)
 *   workouts:     ImportedWorkout[]
 * }
 *
 * Returns:
 *   { batchId, imported, skipped, errors }
 *
 * Security:
 * - All writes scoped to authenticated user.
 * - importSourceId partial unique index prevents duplicate imports.
 * - No HealthActivity or notification events created for imported workouts.
 * - Raw workout notes are not logged.
 * - Cross-account access is prevented by userId scoping on ImportBatch.
 */

import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { reconcilePRsForImportedWorkout } from '@/lib/training/pr-reconciliation'
import type { ImportedWorkout } from '@/lib/importers/types'

const MAX_WORKOUTS_PER_CHUNK = 25
const VALID_FORMATS = new Set(['hevy', 'strong', 'fitnotes'])
const VALID_TRACKING_TYPES = new Set(['strength', 'bodyweight', 'assisted', 'cardio', 'carry', 'isometric', 'intervals'])

function inferTrackingType(sets: { weightKg: number | null; reps: number | null; distanceM: number | null; durationSecs: number | null }[]): string {
  const hasWeight   = sets.some(s => s.weightKg != null && s.weightKg > 0)
  const hasDistance = sets.some(s => s.distanceM != null && s.distanceM > 0)
  const hasDuration = sets.some(s => s.durationSecs != null && s.durationSecs > 0)
  const hasReps     = sets.some(s => s.reps != null && s.reps > 0)
  if (hasDistance) return 'cardio'
  if (hasDuration && !hasWeight && !hasReps) return 'isometric'
  return 'strength'
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  let body: {
    format?: unknown
    batchId?: unknown
    workouts?: unknown
  }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 })
  }

  const format = body.format as string
  if (!VALID_FORMATS.has(format)) {
    return Response.json({ error: 'format must be one of: hevy, strong, fitnotes.' }, { status: 400 })
  }

  if (!Array.isArray(body.workouts)) {
    return Response.json({ error: 'workouts must be an array.' }, { status: 400 })
  }
  if (body.workouts.length > MAX_WORKOUTS_PER_CHUNK) {
    return Response.json({ error: `Send at most ${MAX_WORKOUTS_PER_CHUNK} workouts per request.` }, { status: 400 })
  }

  // Find or create the ImportBatch
  let batchId = typeof body.batchId === 'string' ? body.batchId : null
  if (batchId) {
    const existing = await prisma.importBatch.findFirst({
      where: { id: batchId, userId: user.id },
      select: { id: true, status: true },
    })
    if (!existing) return Response.json({ error: 'Batch not found.' }, { status: 404 })
    if (existing.status === 'completed' || existing.status === 'rolled_back') {
      return Response.json({ error: 'Batch is already finalized.' }, { status: 409 })
    }
  } else {
    const batch = await prisma.importBatch.create({
      data: { userId: user.id, source: format, status: 'in_progress' },
      select: { id: true },
    })
    batchId = batch.id
  }

  const workouts = body.workouts as ImportedWorkout[]
  let imported = 0
  let skipped  = 0
  const batchErrors: string[] = []

  for (const w of workouts) {
    // Basic shape validation
    if (!w || typeof w !== 'object' || typeof w.sourceId !== 'string' || !w.sourceId) {
      batchErrors.push('Invalid workout record — skipped.')
      skipped++
      continue
    }
    if (!Array.isArray(w.exercises)) {
      batchErrors.push(`Workout "${w.title ?? w.sourceId}": missing exercises — skipped.`)
      skipped++
      continue
    }

    try {
      // Idempotent dedup: importSourceId partial unique index will reject duplicate inserts
      const completedAt = w.startedAt ? new Date(w.startedAt) : new Date()

      const created = await prisma.workout.create({
        data: {
          userId:        user.id,
          importBatchId: batchId,
          importSourceId: w.sourceId,
          title:         (w.title ?? 'Imported Workout').slice(0, 200),
          notes:         w.notes ? w.notes.slice(0, 10000) : null,
          scheduledDate: completedAt,
          status:        'completed',
          source:        'imported',
          startedAt:     completedAt,
          completedAt:   w.endedAt ? new Date(w.endedAt) : completedAt,
          durationSeconds: w.durationSecs ?? null,
          exercises: {
            create: w.exercises.map((ex, exIdx) => {
              const trackingType = VALID_TRACKING_TYPES.has(ex.trackingType ?? '')
                ? ex.trackingType!
                : inferTrackingType(ex.sets)

              return {
                exerciseId:  ex.resolvedExerciseId ?? 'unknown',
                order:       exIdx,
                trackingType: trackingType as 'strength' | 'bodyweight' | 'assisted' | 'cardio' | 'carry' | 'isometric' | 'intervals',
                targetSets:  ex.sets.length,
                sets: {
                  create: ex.sets.map((s, sIdx) => ({
                    setNumber:            s.order ?? sIdx + 1,
                    setType:              (s.setType as 'warmup' | 'working' | 'drop' | 'failure') ?? 'working',
                    actualReps:           s.reps,
                    actualWeightKg:       s.weightKg,
                    actualDurationSeconds: s.durationSecs,
                    actualDistanceM:      s.distanceM,
                    rpe:                  s.rpe != null ? Math.round(s.rpe) : null,
                    completed:            true,
                    completedAt:          completedAt,
                  })),
                },
              }
            }),
          },
        },
        select: { id: true, completedAt: true },
      })

      // PR reconciliation — runs after workout is committed, no Apple Health events
      try {
        await reconcilePRsForImportedWorkout(
          created.id,
          created.completedAt ?? completedAt,
          user.id,
          prisma,
        )
      } catch {
        // PR reconciliation failure must not abort the import
      }

      imported++
    } catch (err: unknown) {
      // P2002: unique constraint (import dedup)
      if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
        skipped++
      } else {
        batchErrors.push(`Workout "${w.title ?? w.sourceId}": ${err instanceof Error ? err.message : 'unknown error'}`)
        skipped++
      }
    }
  }

  // Update batch counters
  await prisma.importBatch.update({
    where: { id: batchId },
    data: {
      importedCount: { increment: imported },
      skippedCount:  { increment: skipped },
      errorCount:    { increment: batchErrors.length },
      errors:        batchErrors.length ? batchErrors : undefined,
    },
  })

  return Response.json({ batchId, imported, skipped, errors: batchErrors }, { status: 201 })
}
