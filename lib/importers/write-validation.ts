import type { ImportedWorkout } from './types'

export const MAX_BATCH_WORKOUTS = 5000
export const MAX_CHUNK_WORKOUTS = 25
export const VALID_FORMATS = new Set(['hevy', 'strong', 'fitnotes'])
export const VALID_TRACKING_TYPES = new Set(['strength', 'bodyweight', 'assisted', 'cardio', 'carry', 'isometric', 'intervals'])
const SET_TYPES = new Set(['warmup', 'working', 'drop', 'failure'])
export const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
export const isBatchId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max
const nullableText = (v: unknown, max: number) => v == null || (typeof v === 'string' && v.length <= max)
const numeric = (v: unknown, min: number, max: number, integer = false) =>
  v == null || (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max && (!integer || Number.isInteger(v)))

/** Reject malformed rows before opening a write transaction. No silent coercion. */
export function validateBatchPayload(value: unknown): string | null {
  if (!Array.isArray(value) || !value.length || value.length > MAX_CHUNK_WORKOUTS) return 'Invalid workout chunk size.'
  let setCount = 0
  for (const [i, w] of value.entries()) {
    const at = `workouts[${i}]`
    if (!isRecord(w)) return `${at} must be an object.`
    if (!text(w.sourceId, 32) || !text(w.rawSourceTimestamp, 200) || !text(w.title, 200)) return `${at}: invalid source identity or title.`
    if (!text(w.startedAt, 100) || !nullableText(w.endedAt, 100) || !nullableText(w.notes, 10000) || !numeric(w.durationSecs, 0, 86400, true)) return `${at}: invalid workout fields.`
    if (!Array.isArray(w.exercises) || w.exercises.length === 0 || w.exercises.length > 200) return `${at}: invalid exercise count.`
    for (const [j, ex] of w.exercises.entries()) {
      const ep = `${at}.exercises[${j}]`
      if (!isRecord(ex) || !text(ex.sourceName, 200) || !text(ex.resolvedExerciseId, 100)) return `${ep}: missing name or confirmed exercise ID.`
      if (ex.trackingType != null && (typeof ex.trackingType !== 'string' || !VALID_TRACKING_TYPES.has(ex.trackingType))) return `${ep}: invalid tracking type.`
      if (!Array.isArray(ex.sets) || !ex.sets.length || ex.sets.length > 1000) return `${ep}: invalid set count.`
      setCount += ex.sets.length
      if (setCount > 2000) return 'Too many sets in one chunk.'
      for (const [k, set] of ex.sets.entries()) {
        if (!isRecord(set) || set.order !== k + 1 || typeof set.setType !== 'string' || !SET_TYPES.has(set.setType) ||
          !numeric(set.reps, 0, 9999, true) || !numeric(set.durationSecs, 0, 86400, true) ||
          !numeric(set.weightKg, 0, 1000) || !numeric(set.distanceM, 0, 1000000) ||
          !numeric(set.rpe, 1, 10) || !nullableText(set.notes, 10000)) return `${ep}.sets[${k}]: invalid set fields.`
      }
    }
  }
  return null
}

/** FitNotes titles are derived, not source identity. */
export function identityName(format: string, w: Pick<ImportedWorkout, 'title'>): string {
  return format === 'fitnotes' ? '' : w.title
}
