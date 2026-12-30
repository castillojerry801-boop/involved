import 'server-only'
import type { PrismaClient, PRMetric } from '@prisma/client'
import { estimated1RM, isValid1RMEstimate } from '@/lib/training/one-rm'

export async function deleteWorkoutWithReconciliation(
  workoutId: string,
  userId: string,
  db: PrismaClient,
): Promise<{ ok: boolean; error?: string }> {
  const workout = await db.workout.findFirst({
    where: { id: workoutId, userId },
    select: { id: true },
  })
  if (!workout) return { ok: false, error: 'Not found' }

  try {
    await db.$transaction(async (tx) => {
      // Discover affected PR pairs INSIDE the transaction to prevent races with
      // concurrent workout completions that may create new PRs between a pre-tx
      // findMany and the actual deletion.
      const toDelete = await tx.personalRecord.findMany({
        where: { workoutId, userId },
        select: { exerciseId: true, metric: true },
      })
      const affectedPairs = [
        ...new Map(
          toDelete.map(pr => [
            `${pr.exerciseId}:${pr.metric}`,
            { exerciseId: pr.exerciseId, metric: pr.metric as PRMetric },
          ])
        ).values(),
      ]

      await tx.personalRecord.deleteMany({ where: { workoutId, userId } })
      await tx.healthActivity.deleteMany({
        where: { userId, provider: 'manual', externalId: `involved:${workoutId}` },
      })
      await tx.workout.delete({ where: { id: workoutId } })

      for (const { exerciseId, metric } of affectedPairs) {
        if (metric === 'duration' || metric === 'distance') continue

        const sets = await tx.workoutSet.findMany({
          where: {
            completed: true,
            setType: { not: 'warmup' },
            workoutExercise: {
              exerciseId,
              workout: { userId, status: 'completed' },
            },
          },
          select: {
            actualWeightKg: true,
            actualReps: true,
            completedAt: true,
            workoutExercise: {
              select: {
                workout: { select: { id: true, completedAt: true, startedAt: true } },
              },
            },
          },
        })
        if (sets.length === 0) continue

        type S = (typeof sets)[number]

        function achievedAt(s: S): Date {
          return (
            s.completedAt ??
            s.workoutExercise.workout.completedAt ??
            s.workoutExercise.workout.startedAt ??
            new Date()
          )
        }

        let bestValue = 0
        let bestSet: S | null = null
        let bestWorkoutId: string | null = null

        if (metric === 'weight') {
          for (const s of sets) {
            const w = s.actualWeightKg !== null ? Number(s.actualWeightKg) : 0
            if (w > bestValue) {
              bestValue = w
              bestSet = s
              bestWorkoutId = s.workoutExercise.workout.id
            }
          }
        } else if (metric === 'estimated_1rm') {
          for (const s of sets) {
            const w = s.actualWeightKg !== null ? Number(s.actualWeightKg) : 0
            const r = s.actualReps ?? 0
            if (w <= 0 || !isValid1RMEstimate(r)) continue
            const e = estimated1RM(w, r)
            if (e > bestValue) {
              bestValue = e
              bestSet = s
              bestWorkoutId = s.workoutExercise.workout.id
            }
          }
        } else if (metric === 'reps') {
          for (const s of sets) {
            const w = s.actualWeightKg !== null ? Number(s.actualWeightKg) : 0
            if (w > 0) continue
            const r = s.actualReps ?? 0
            if (r > bestValue) {
              bestValue = r
              bestSet = s
              bestWorkoutId = s.workoutExercise.workout.id
            }
          }
        } else if (metric === 'volume_kg') {
          type WkEntry = { volume: number; wkId: string; wkAt: Date | null; wkStart: Date | null }
          const byWorkout = new Map<string, WkEntry>()
          for (const s of sets) {
            const w = s.actualWeightKg !== null ? Number(s.actualWeightKg) : 0
            const r = s.actualReps ?? 0
            if (w <= 0 || r <= 0) continue
            const wkId = s.workoutExercise.workout.id
            const e = byWorkout.get(wkId)
            if (e) {
              e.volume += w * r
            } else {
              byWorkout.set(wkId, {
                volume: w * r,
                wkId,
                wkAt: s.workoutExercise.workout.completedAt,
                wkStart: s.workoutExercise.workout.startedAt,
              })
            }
          }
          let best: WkEntry | null = null
          for (const e of byWorkout.values()) {
            if (!best || e.volume > best.volume) best = e
          }
          if (best && best.volume > 0) {
            bestValue = Math.round(best.volume * 100) / 100
            bestWorkoutId = best.wkId
            // For volume, achievedAt comes from the workout, not a single set
            const achievedDate = best.wkAt ?? best.wkStart ?? new Date()
            // Look up highest remaining PR for this metric
            const highestRemaining = await tx.personalRecord.findFirst({
              where: { userId, exerciseId, metric },
              orderBy: { value: 'desc' },
            })
            const remainingValue = highestRemaining ? Number(highestRemaining.value) : 0
            if (bestValue > remainingValue) {
              await tx.personalRecord.create({
                data: {
                  userId, exerciseId, metric: 'volume_kg',
                  value: bestValue, unit: 'kg',
                  achievedAt: achievedDate,
                  workoutId: bestWorkoutId,
                },
              })
            }
          }
          continue
        }

        if (bestValue <= 0 || !bestSet) continue

        // Compare best surviving set performance against the highest remaining PR.
        // Even if another PR still exists, a later workout may have a better
        // performance that never earned a PR (because an even better one existed
        // at the time). We must surface that now.
        const highestRemaining = await tx.personalRecord.findFirst({
          where: { userId, exerciseId, metric },
          orderBy: { value: 'desc' },
        })
        const remainingValue = highestRemaining ? Number(highestRemaining.value) : 0

        if (bestValue > remainingValue) {
          const unit = metric === 'reps' ? 'reps' : 'kg'
          await tx.personalRecord.create({
            data: {
              userId, exerciseId, metric,
              value: bestValue, unit,
              achievedAt: achievedAt(bestSet),
              workoutId: bestWorkoutId,
            },
          })
        }
      }
    })
  } catch (err) {
    if (err instanceof Error && err.message.includes('Not found')) {
      return { ok: false, error: 'Not found' }
    }
    throw err
  }

  return { ok: true }
}
