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

  // Find PRs that will be removed so we know which pairs need recalculation
  const deletedPRs = await db.personalRecord.findMany({
    where: { workoutId, userId },
    select: { exerciseId: true, metric: true },
  })
  const affectedPairs = [
    ...new Map(
      deletedPRs.map(pr => [
        `${pr.exerciseId}:${pr.metric}`,
        { exerciseId: pr.exerciseId, metric: pr.metric },
      ])
    ).values(),
  ]

  await db.$transaction(async (tx) => {
    await tx.personalRecord.deleteMany({ where: { workoutId, userId } })
    await tx.healthActivity.deleteMany({
      where: { userId, provider: 'manual', externalId: `involved:${workoutId}` },
    })
    await tx.workout.delete({ where: { id: workoutId } })

    for (const { exerciseId, metric } of affectedPairs) {
      if (metric === 'duration' || metric === 'distance') continue

      const still = await tx.personalRecord.findFirst({ where: { userId, exerciseId, metric } })
      if (still) continue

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
        return s.completedAt
          ?? s.workoutExercise.workout.completedAt
          ?? s.workoutExercise.workout.startedAt
          ?? new Date()
      }

      if (metric === 'weight') {
        let best: { value: number; set: S } | null = null
        for (const s of sets) {
          const w = s.actualWeightKg !== null ? Number(s.actualWeightKg) : 0
          if (w > 0 && (!best || w > best.value)) best = { value: w, set: s }
        }
        if (!best) continue
        await tx.personalRecord.create({
          data: {
            userId, exerciseId, metric: 'weight', value: best.value, unit: 'kg',
            achievedAt: achievedAt(best.set),
            workoutId: best.set.workoutExercise.workout.id,
          },
        })
      } else if (metric === 'estimated_1rm') {
        let best: { value: number; set: S } | null = null
        for (const s of sets) {
          const w = s.actualWeightKg !== null ? Number(s.actualWeightKg) : 0
          const r = s.actualReps ?? 0
          if (w <= 0 || !isValid1RMEstimate(r)) continue
          const e = estimated1RM(w, r)
          if (!best || e > best.value) best = { value: e, set: s }
        }
        if (!best) continue
        await tx.personalRecord.create({
          data: {
            userId, exerciseId, metric: 'estimated_1rm', value: best.value, unit: 'kg',
            achievedAt: achievedAt(best.set),
            workoutId: best.set.workoutExercise.workout.id,
          },
        })
      } else if (metric === 'reps') {
        let best: { value: number; set: S } | null = null
        for (const s of sets) {
          const w = s.actualWeightKg !== null ? Number(s.actualWeightKg) : 0
          if (w > 0) continue
          const r = s.actualReps ?? 0
          if (r > 0 && (!best || r > best.value)) best = { value: r, set: s }
        }
        if (!best) continue
        await tx.personalRecord.create({
          data: {
            userId, exerciseId, metric: 'reps', value: best.value, unit: 'reps',
            achievedAt: achievedAt(best.set),
            workoutId: best.set.workoutExercise.workout.id,
          },
        })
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
        if (byWorkout.size === 0) continue
        let best: WkEntry | null = null
        for (const e of byWorkout.values()) {
          if (!best || e.volume > best.volume) best = e
        }
        if (!best || best.volume <= 0) continue
        await tx.personalRecord.create({
          data: {
            userId, exerciseId, metric: 'volume_kg',
            value: Math.round(best.volume * 100) / 100,
            unit: 'kg',
            achievedAt: best.wkAt ?? best.wkStart ?? new Date(),
            workoutId: best.wkId,
          },
        })
      }
    }
  })

  return { ok: true }
}
