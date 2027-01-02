import type { ImportedWorkout } from './types'

export interface ExerciseResolution {
  action: 'confirmed' | 'skipped' | 'created'
  resolvedExerciseId?: string
  resolvedName?: string
  trackingType?: string
}

export function applyResolutions<T extends ImportedWorkout>(workouts: T[], resolutions: ReadonlyMap<string, ExerciseResolution>): T[] {
  return workouts.map(w => ({
    ...w,
    exercises: w.exercises.map(ex => {
      const res = resolutions.get(ex.sourceName)
      return res ? { ...ex, resolvedExerciseId: res.action === 'skipped' ? undefined : res.resolvedExerciseId,
        resolvedName: res.action === 'skipped' ? undefined : res.resolvedName,
        trackingType: res.trackingType ?? ex.trackingType } : ex
    }),
  }))
}

/** Renumber source set indexes (0-indexed, warmup labels, gaps) in export order. */
export function makeChunks<T extends ImportedWorkout>(workouts: T[]): T[][] {
  const chunks: T[][] = []
  let chunk: T[] = [], sets = 0, bytes = 0
  for (const w of workouts) {
    const exercises = w.exercises.filter(ex => ex.resolvedExerciseId).map(ex => ({
      ...ex,
      sets: ex.sets.map((s, i) => ({ ...s, order: i + 1 })),
    }))
    if (!exercises.length) continue
    const count = exercises.reduce((n, ex) => n + ex.sets.length, 0)
    const size = new TextEncoder().encode(JSON.stringify({ ...w, exercises })).length
    if (size > 2_000_000 || count > 2000) throw new Error("One workout is too large to import. Split the workout in your export.")
    if (chunk.length && (chunk.length >= 5 || sets + count > 1000 || bytes + size > 2_000_000)) {
      chunks.push(chunk); chunk = []; sets = 0; bytes = 0
    }
    chunk.push({ ...w, exercises }); sets += count; bytes += size
  }
  if (chunk.length) chunks.push(chunk)
  return chunks
}

export type RecoveryBatch = {
  id: string
  source: string
  status: string
  importedCount: number
  skippedCount: number
  totalWorkouts: number
  errorCount?: number
  createdAt?: string
  _count?: { workouts: number }
}

export function canFinalize(batch: RecoveryBatch) {
  return batch.status === 'processing' && batch.importedCount + batch.skippedCount === batch.totalWorkouts
}
