import type { ImportedWorkout } from './types'
import { createHash } from 'node:crypto'

export function inferTrackingType(sets: ImportedWorkout['exercises'][number]['sets']) {
  if (sets.some(s => (s.distanceM ?? 0) > 0)) return 'cardio'
  if (sets.some(s => (s.durationSecs ?? 0) > 0) && !sets.some(s => (s.weightKg ?? 0) > 0 || (s.reps ?? 0) > 0)) return 'isometric'
  return 'strength'
}
const round2 = (v: number | null | undefined) => v == null ? null : Math.round(v * 100) / 100
export const cleanNotes = (v: string | null | undefined) => v?.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '') || null

export function actualSets(sets: ImportedWorkout['exercises'][number]['sets'], completedAt: Date) {
  return sets.map(s => ({
    setNumber: s.order,
    setType: s.setType,
    actualReps: s.reps ?? null,
    actualWeightKg: round2(s.weightKg),
    actualDurationSeconds: s.durationSecs ?? null,
    actualDistanceM: round2(s.distanceM),
    rpe: s.rpe == null ? null : Math.round(s.rpe),
    completed: true,
    completedAt,
  }))
}

export function persistedContent(w: ImportedWorkout) {
  const start = new Date(w.startedAt)
  return {
    startedAt: start,
    completedAt: w.endedAt ? new Date(w.endedAt) : start,
    durationSeconds: w.durationSecs ?? null,
    exercises: w.exercises.map((ex, order) => ({
      exerciseId: ex.resolvedExerciseId!,
      order,
      trackingType: (ex.trackingType ?? inferTrackingType(ex.sets)) as 'strength' | 'bodyweight' | 'assisted' | 'cardio' | 'carry' | 'isometric' | 'intervals',
      targetSets: ex.sets.length,
      sets: { create: actualSets(ex.sets, start) },
    })),
  }
}

export function storedContentHash(w: ImportedWorkout) {
  return createHash('sha256').update(JSON.stringify(persistedContent(w))).digest('hex').slice(0, 32)
}
export function requestHash(workouts: ImportedWorkout[]) {
  return createHash('sha256').update(JSON.stringify(workouts.map(w => [w.sourceId, storedContentHash(w), w.title, w.notes, w.exercises.map(e => e.sets.map(s => s.notes))]))).digest('hex')
}
