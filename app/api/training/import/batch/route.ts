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
 *   { batchId, imported, skipped, conflicts, prErrors, errors }
 *
 * Security:
 * - All writes scoped to authenticated user.
 * - importSourceId partial unique index prevents duplicate imports.
 * - No HealthActivity or notification events created for imported workouts.
 * - Raw workout notes are not logged.
 * - Cross-account access is prevented by userId scoping on ImportBatch.
 * - Exercise ownership validated: only public catalog or caller's own custom exercises.
 * - Imported dates are validated against the current date (no future-dated workouts).
 */

import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { reconcilePRsForImportedWorkout } from '@/lib/training/pr-reconciliation'
import type { ImportedWorkout } from '@/lib/importers/types'
import { isYmvId, isCustomExerciseId } from '@/lib/exercises/identity'
import { verifyYmvIds } from '@/lib/ymove/resolver'
import { workoutContentHash, workoutSourceId } from '@/lib/importers/fingerprint'

const MAX_WORKOUTS_PER_CHUNK = 25
const VALID_FORMATS = new Set(['hevy', 'strong', 'fitnotes'])
const VALID_TRACKING_TYPES = new Set(['strength', 'bodyweight', 'assisted', 'cardio', 'carry', 'isometric', 'intervals'])

// Terminal or rollback states — a batch in any of these cannot accept more workouts.
const FINALIZED_STATUSES = new Set(['completed', 'failed', 'rolled_back', 'rolling_back', 'rollback_partial'])

// Control-character stripping (keep printable ASCII and common Unicode; remove C0/C1 controls except tab/newline)
const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g

function sanitizeTitle(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return 'Imported Workout'
  return raw.replace(CONTROL_CHARS_RE, '').trim().slice(0, 200) || 'Imported Workout'
}

function inferTrackingType(sets: { weightKg: number | null; reps: number | null; distanceM: number | null; durationSecs: number | null }[]): string {
  const hasWeight   = sets.some(s => s.weightKg != null && s.weightKg > 0)
  const hasDistance = sets.some(s => s.distanceM != null && s.distanceM > 0)
  const hasDuration = sets.some(s => s.durationSecs != null && s.durationSecs > 0)
  const hasReps     = sets.some(s => s.reps != null && s.reps > 0)
  if (hasDistance) return 'cardio'
  if (hasDuration && !hasWeight && !hasReps) return 'isometric'
  return 'strength'
}

/** Clamp a numeric set field to a valid range, returning null for out-of-range values. */
function clampSetField(value: unknown, min: number, max: number): number | null {
  if (value == null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  if (n < min || n > max) return null
  return n
}

const VALID_SET_TYPES = new Set(['warm_up', 'working', 'drop_set', 'failure', 'warmup', 'drop', 'normal'])

/**
 * Pure synchronous validation of the full nested batch payload.
 * Returns an error message string if invalid, null if valid.
 * Must run before ANY database writes.
 */
function validateBatchPayload(workouts: unknown[]): string | null {
  for (let i = 0; i < workouts.length; i++) {
    const w = workouts[i]
    if (w === null || typeof w !== 'object' || Array.isArray(w)) {
      return `workouts[${i}] must be a workout object, got ${w === null ? 'null' : Array.isArray(w) ? 'array' : typeof w}.`
    }
    const wo = w as Record<string, unknown>
    if (typeof wo.sourceId !== 'string' || !wo.sourceId) {
      return `workouts[${i}].sourceId is required.`
    }
    if (!Array.isArray(wo.exercises) || (wo.exercises as unknown[]).length === 0) {
      return `workouts[${i}].exercises must be a non-empty array.`
    }
    const exercises = wo.exercises as unknown[]
    // Count non-skipped exercises
    const nonSkipped = exercises.filter(ex => {
      if (ex === null || typeof ex !== 'object') return false
      const e = ex as Record<string, unknown>
      return e.skipReason !== 'user_skipped' && typeof e.resolvedExerciseId === 'string'
    })
    // An empty exercises array or all-skipped workout would create an empty workout record
    if (nonSkipped.length === 0 && exercises.length > 0) {
      // All exercises are either unresolved-non-skipped or skipped → check for unresolved
      for (let ei = 0; ei < exercises.length; ei++) {
        const ex = exercises[ei]
        if (ex === null || typeof ex !== 'object') {
          return `workouts[${i}].exercises[${ei}] must be an object.`
        }
        const e = ex as Record<string, unknown>
        if (e.skipReason !== 'user_skipped' && typeof e.resolvedExerciseId !== 'string') {
          return `workouts[${i}].exercises[${ei}] has no resolvedExerciseId and is not marked as skipped.`
        }
      }
    }
    for (let ei = 0; ei < exercises.length; ei++) {
      const ex = exercises[ei]
      if (ex === null || typeof ex !== 'object') {
        return `workouts[${i}].exercises[${ei}] must be an object.`
      }
      const e = ex as Record<string, unknown>
      if (e.skipReason === 'user_skipped') continue  // skipped exercises need no set validation
      if (!Array.isArray(e.sets) || (e.sets as unknown[]).length === 0) {
        return `workouts[${i}].exercises[${ei}] must have at least one set.`
      }
      const sets = e.sets as unknown[]
      for (let si = 0; si < sets.length; si++) {
        const s = sets[si]
        if (s === null || typeof s !== 'object') {
          return `workouts[${i}].exercises[${ei}].sets[${si}] must be an object.`
        }
        const set = s as Record<string, unknown>
        // Sequential 1-based order
        const expectedOrder = si + 1
        if (set.order !== expectedOrder) {
          return `workouts[${i}].exercises[${ei}].sets[${si}].order must be ${expectedOrder}, got ${set.order}.`
        }
        // Valid set type
        if (typeof set.setType !== 'string' || !VALID_SET_TYPES.has(set.setType)) {
          return `workouts[${i}].exercises[${ei}].sets[${si}].setType "${set.setType}" is not valid.`
        }
        // Integer or null reps
        if (set.reps !== null && set.reps !== undefined && !Number.isInteger(set.reps)) {
          return `workouts[${i}].exercises[${ei}].sets[${si}].reps must be an integer or null.`
        }
        // Integer or null duration
        if (set.durationSecs !== null && set.durationSecs !== undefined && !Number.isInteger(set.durationSecs)) {
          return `workouts[${i}].exercises[${ei}].sets[${si}].durationSecs must be an integer or null.`
        }
        // Finite numeric or null weight
        if (set.weightKg !== null && set.weightKg !== undefined && !Number.isFinite(set.weightKg as number)) {
          return `workouts[${i}].exercises[${ei}].sets[${si}].weightKg must be a finite number or null.`
        }
        // Finite numeric or null distance
        if (set.distanceM !== null && set.distanceM !== undefined && !Number.isFinite(set.distanceM as number)) {
          return `workouts[${i}].exercises[${ei}].sets[${si}].distanceM must be a finite number or null.`
        }
      }
    }
  }
  return null
}

/**
 * Validate that all resolved exercise IDs in a batch belong to:
 *   (a) the public YMove catalog (ymv:-prefixed IDs), or
 *   (b) a custom exercise owned by the requesting user (bare UUID).
 *
 * Returns an error string if any exerciseId is invalid, otherwise null.
 */
async function validateExerciseOwnership(
  exerciseIds: string[],
  userId: string,
): Promise<string | null> {
  if (exerciseIds.length === 0) return null

  const ymvIds    = exerciseIds.filter(isYmvId)
  const customIds = exerciseIds.filter(isCustomExerciseId)
  const unknownIds = exerciseIds.filter(id => !isYmvId(id) && !isCustomExerciseId(id))

  if (unknownIds.length > 0) {
    return `Unrecognized exercise ID format: "${unknownIds[0]}".`
  }

  // Verify all ymv: IDs exist in the catalog (queries ymoveId, not id)
  if (ymvIds.length > 0) {
    const allFound = await verifyYmvIds(ymvIds, prisma)
    if (!allFound) {
      return 'One or more exercise IDs do not exist in the YMove catalog.'
    }
  }

  // Verify all custom IDs belong to the requesting user
  if (customIds.length > 0) {
    const found = await prisma.customExercise.findMany({
      where: { id: { in: customIds } },
      select: { id: true, userId: true },
    })
    const foundMap = new Map(found.map(e => [e.id, e.userId]))
    for (const id of customIds) {
      if (!foundMap.has(id)) {
        return `Custom exercise "${id}" does not exist.`
      }
      if (foundMap.get(id) !== userId) {
        return `Custom exercise "${id}" does not belong to the current user.`
      }
    }
  }

  return null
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

  // Full nested payload validation before any DB writes.
  const payloadError = validateBatchPayload(body.workouts as unknown[])
  if (payloadError) {
    return Response.json({ error: payloadError }, { status: 400 })
  }

  // Collect and validate all resolvedExerciseIds across the entire batch before writing anything.
  // An unresolved exercise (no resolvedExerciseId) is fine — those exercises are skipped below.
  const resolvedIds = (body.workouts as ImportedWorkout[])
    .flatMap(w => w.exercises.map(ex => ex.resolvedExerciseId))
    .filter((id): id is string => typeof id === 'string' && id.length > 0)

  const ownershipError = await validateExerciseOwnership([...new Set(resolvedIds)], user.id)
  if (ownershipError) {
    return Response.json({ error: ownershipError }, { status: 403 })
  }

  // Find or create the ImportBatch
  let batchId = typeof body.batchId === 'string' ? body.batchId : null
  if (batchId) {
    const existing = await prisma.importBatch.findFirst({
      where: { id: batchId, userId: user.id },
      select: { id: true, status: true },
    })
    if (!existing) return Response.json({ error: 'Batch not found.' }, { status: 404 })
    if (FINALIZED_STATUSES.has(existing.status)) {
      return Response.json({ error: 'Batch is already finalized.' }, { status: 409 })
    }
  } else {
    const batch = await prisma.importBatch.create({
      data: { userId: user.id, source: format, status: 'processing' },
      select: { id: true },
    })
    batchId = batch.id
  }

  const workouts = body.workouts as ImportedWorkout[]
  const now = new Date()
  let imported  = 0
  let skipped   = 0
  const conflicts:   string[] = []
  const prErrors:    string[] = []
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

    // Date validation: must be in the past, endedAt >= startedAt
    const completedAt = w.startedAt ? new Date(w.startedAt) : null
    if (!completedAt || isNaN(completedAt.getTime())) {
      batchErrors.push(`Workout "${w.title ?? w.sourceId}": invalid startedAt — skipped.`)
      skipped++
      continue
    }
    if (completedAt > now) {
      batchErrors.push(`Workout "${w.title ?? w.sourceId}": future-dated workout not allowed — skipped.`)
      skipped++
      continue
    }
    const endedAt = w.endedAt ? new Date(w.endedAt) : null
    if (endedAt && (isNaN(endedAt.getTime()) || endedAt < completedAt)) {
      batchErrors.push(`Workout "${w.title ?? w.sourceId}": endedAt must be >= startedAt — skipped.`)
      skipped++
      continue
    }

    // Recompute sourceId server-side from the same inputs the client used.
    // If the client's submitted sourceId doesn't match, it was manipulated — reject it.
    const serverSourceId = workoutSourceId({
      source: format,
      rawSourceTimestamp: typeof w.rawSourceTimestamp === 'string' ? w.rawSourceTimestamp : '',
      name: w.title ?? '',
    })
    if (w.sourceId !== serverSourceId) {
      batchErrors.push(`Workout "${w.title ?? w.sourceId}": sourceId mismatch — skipped.`)
      skipped++
      continue
    }

    // Recompute content hash server-side (float fields normalized to 2dp).
    const serverContentHash = workoutContentHash({
      rawSourceTimestamp: typeof w.rawSourceTimestamp === 'string' ? w.rawSourceTimestamp : '',
      name: w.title ?? '',
      exercises: w.exercises,
    })

    // Conflict detection: check if a workout with this sourceId already exists for this user.
    // Same sourceId + same contentHash → true duplicate, skip silently.
    // Same sourceId + different contentHash → data changed, flag as conflict for user review.
    const existing = await prisma.workout.findFirst({
      where: { userId: user.id, importSourceId: serverSourceId },
      select: { id: true, importContentHash: true },
    })
    if (existing) {
      if (existing.importContentHash && serverContentHash !== existing.importContentHash) {
        conflicts.push(w.sourceId)
      }
      skipped++
      continue
    }

    const title = sanitizeTitle(w.title)

    try {
      const created = await prisma.workout.create({
        data: {
          userId:            user.id,
          importBatchId:     batchId,
          importSourceId:    serverSourceId,
          importContentHash: serverContentHash,
          title,
          notes:           w.notes ? w.notes.slice(0, 10000).replace(CONTROL_CHARS_RE, '') : null,
          scheduledDate:   completedAt,
          status:          'completed',
          source:          'imported',
          startedAt:       completedAt,
          completedAt:     endedAt ?? completedAt,
          durationSeconds: w.durationSecs != null ? Math.max(0, Math.round(w.durationSecs)) : null,
          exercises: {
            create: w.exercises
              .filter(ex => ex.resolvedExerciseId)   // skip unresolved exercises
              .map((ex, exIdx) => {
                const trackingType = VALID_TRACKING_TYPES.has(ex.trackingType ?? '')
                  ? ex.trackingType!
                  : inferTrackingType(ex.sets)

                return {
                  exerciseId:   ex.resolvedExerciseId!,
                  order:        exIdx,
                  trackingType: trackingType as 'strength' | 'bodyweight' | 'assisted' | 'cardio' | 'carry' | 'isometric' | 'intervals',
                  targetSets:   ex.sets.length,
                  sets: {
                    create: ex.sets.map((s, sIdx) => ({
                      setNumber:             s.order ?? sIdx + 1,
                      setType:               (s.setType as 'warmup' | 'working' | 'drop' | 'failure') ?? 'working',
                      actualReps:            clampSetField(s.reps, 0, 9999),
                      actualWeightKg:        clampSetField(s.weightKg, 0, 1000),
                      actualDurationSeconds: clampSetField(s.durationSecs, 0, 86400),
                      actualDistanceM:       clampSetField(s.distanceM, 0, 1_000_000),
                      rpe:                   clampSetField(s.rpe, 1, 10) != null ? Math.round(clampSetField(s.rpe, 1, 10)!) : null,
                      completed:             true,
                      completedAt:           completedAt,
                    })),
                  },
                }
              }),
          },
        },
        select: { id: true, completedAt: true },
      })

      // PR reconciliation — runs after workout is committed.
      // Failures are collected but must never abort the import.
      try {
        await reconcilePRsForImportedWorkout(
          created.id,
          created.completedAt ?? completedAt,
          user.id,
          prisma,
        )
      } catch (prErr) {
        prErrors.push(
          `Workout "${title}" (${created.id}): PR reconciliation failed — ${prErr instanceof Error ? prErr.message : 'unknown error'}`
        )
      }

      imported++
    } catch (err: unknown) {
      // P2002: unique constraint (import dedup) — race between two concurrent imports.
      // Look up the existing workout's contentHash: same hash = true duplicate (skip);
      // different hash = data changed (conflict requiring user review).
      if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
        const raceExisting = await prisma.workout.findFirst({
          where: { userId: user.id, importSourceId: serverSourceId },
          select: { importContentHash: true },
        })
        if (raceExisting?.importContentHash && raceExisting.importContentHash !== serverContentHash) {
          conflicts.push(serverSourceId)
        }
        skipped++
      } else {
        batchErrors.push(`Workout "${w.title ?? w.sourceId}": import failed.`)
        skipped++
      }
    }
  }

  // Update batch counters atomically.
  await prisma.importBatch.update({
    where: { id: batchId },
    data: {
      importedCount: { increment: imported },
      skippedCount:  { increment: skipped },
      errorCount:    { increment: batchErrors.length + conflicts.length },
      errors:        batchErrors.length ? batchErrors : undefined,
    },
  })

  return Response.json({ batchId, imported, skipped, conflicts, prErrors, errors: batchErrors }, { status: 201 })
}
