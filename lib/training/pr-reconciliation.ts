/**
 * Bulk PR calculation for imported historical workouts.
 *
 * Rules:
 * - Warmup sets never earn PRs.
 * - Only checks against the current all-time best at the time of import
 *   (not the historical best at the workout date).
 * - Does not create HealthActivity or notification events.
 * - Runs as individual creates per PR type for each qualifying set.
 *   Volume PR is per-workout-exercise, not per-set.
 */

import 'server-only'
import type { PrismaClient, Prisma, PRMetric } from '@prisma/client'
import { estimated1RM, isValid1RMEstimate } from '@/lib/training/one-rm'

interface SetRow {
  id: string
  setType: string
  actualWeightKg: { toNumber(): number } | number | null
  actualReps: number | null
  workoutExerciseId: string
  completedAt: Date | null
}

interface ExerciseRow {
  id: string
  exerciseId: string
  sets: SetRow[]
}

export async function reconcilePRsForImportedWorkout(
  workoutId: string,
  workoutCompletedAt: Date,
  userId: string,
  db: PrismaClient | Prisma.TransactionClient,
): Promise<{ prCount: number }> {
  const exercises = await db.workoutExercise.findMany({
    where: { workoutId },
    select: {
      id: true,
      exerciseId: true,
      sets: {
        where: { completed: true, setType: { not: 'warmup' } },
        select: {
          id: true,
          setType: true,
          actualWeightKg: true,
          actualReps: true,
          workoutExerciseId: true,
          completedAt: true,
        },
      },
    },
  })

  let prCount = 0

  // FitNotes may contain multiple blocks of the same exercise in one workout.
  const grouped = new Map<string, (typeof exercises)[number]['sets']>()
  for (const exercise of exercises) {
    grouped.set(exercise.exerciseId, [...(grouped.get(exercise.exerciseId) ?? []), ...exercise.sets])
  }
  for (const [exerciseId, sets] of grouped) {
    if (!sets.length) continue

    // Fetch existing all-time bests for this exercise once
    const existingBests = await db.personalRecord.groupBy({
      by: ['metric'],
      where: { userId, exerciseId },
      _max: { value: true },
    })
    const bests: Partial<Record<PRMetric, number>> = {}
    for (const row of existingBests) {
      bests[row.metric as PRMetric] = row._max.value ? Number(row._max.value) : 0
    }

    // Per-set PRs
    for (const set of sets) {
      const weight = set.actualWeightKg != null
        ? (typeof set.actualWeightKg === 'number' ? set.actualWeightKg : set.actualWeightKg.toNumber())
        : null
      const reps = set.actualReps ?? null
      const achievedAt = set.completedAt ?? workoutCompletedAt

      // Weight PR
      if (weight && weight > 0) {
        if (weight > (bests.weight ?? 0)) {
          bests.weight = weight
          await db.personalRecord.create({
            data: {
              userId, exerciseId, metric: 'weight',
              value: weight, unit: 'kg',
              achievedAt, workoutId, workoutSetId: set.id,
            },
          })
          prCount++
        }
      }

      // Estimated 1RM PR
      if (weight && weight > 0 && reps && isValid1RMEstimate(reps)) {
        const e1rm = estimated1RM(weight, reps)
        if (e1rm > (bests.estimated_1rm ?? 0)) {
          bests.estimated_1rm = e1rm
          await db.personalRecord.create({
            data: {
              userId, exerciseId, metric: 'estimated_1rm',
              value: e1rm, unit: 'kg',
              achievedAt, workoutId,
            },
          })
          prCount++
        }
      }

      // Bodyweight reps PR (no weight, positive reps)
      if ((!weight || weight === 0) && reps && reps > 0) {
        if (reps > (bests.reps ?? 0)) {
          bests.reps = reps
          await db.personalRecord.create({
            data: {
              userId, exerciseId, metric: 'reps',
              value: reps, unit: 'reps',
              achievedAt, workoutId, workoutSetId: set.id,
            },
          })
          prCount++
        }
      }
    }

    // Session volume PR (aggregate all qualifying sets for this exercise)
    const sessionVolume = sets.reduce((sum, s) => {
      const w = s.actualWeightKg != null
        ? (typeof s.actualWeightKg === 'number' ? s.actualWeightKg : s.actualWeightKg.toNumber())
        : 0
      const r = s.actualReps ?? 0
      return sum + w * r
    }, 0)

    if (sessionVolume > 0 && sessionVolume > (bests.volume_kg ?? 0)) {
      await db.personalRecord.create({
        data: {
          userId, exerciseId, metric: 'volume_kg',
          value: Math.round(sessionVolume * 100) / 100, unit: 'kg',
          achievedAt: workoutCompletedAt, workoutId,
        },
      })
      prCount++
    }
  }

  return { prCount }
}
