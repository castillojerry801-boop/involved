import { getExerciseById } from '@/lib/exercises'
import { replacementTrackingType } from '@/lib/training/exercise-alternatives'

const VALID_TRACKING_TYPES = new Set([
  'strength', 'bodyweight', 'assisted', 'cardio', 'carry', 'isometric', 'intervals',
])

const LEGACY_TRACKING_MAP: Record<string, string> = {
  reps:     'strength',
  weight:   'strength',
  time:     'isometric',
  duration: 'isometric',
  distance: 'cardio',
}

export function resolveTrackingType(raw: string | undefined, exerciseId: string): string {
  if (raw && VALID_TRACKING_TYPES.has(raw)) return raw

  const meta = getExerciseById(exerciseId)
  if (meta) {
    const inferred = replacementTrackingType({name: meta.name ?? '', bodyPart: meta.bodyPart ?? '', equipment: meta.equipment ?? ''})
    if (inferred !== 'strength') return inferred
  }

  if (raw && LEGACY_TRACKING_MAP[raw]) return LEGACY_TRACKING_MAP[raw]

  return 'strength'
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalizeExerciseDays(days: any[]) {
  return days.map((day: Record<string, unknown>) => ({
    ...day,
    exercises: ((day.exercises as Record<string, unknown>[]) ?? []).map(ex => ({
      ...ex,
      trackingType: resolveTrackingType(
        ex.trackingType as string | undefined,
        ex.exerciseId as string,
      ),
    })),
  }))
}
