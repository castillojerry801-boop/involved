export type ImporterFormat = 'hevy' | 'strong' | 'fitnotes'

export type ImportedSetType = 'warmup' | 'working' | 'drop' | 'failure'

export interface ImportedSet {
  order: number
  weightKg: number | null
  reps: number | null
  durationSecs: number | null
  distanceM: number | null
  rpe: number | null
  notes: string | null
  setType: ImportedSetType
}

export interface ImportedExercise {
  sourceName: string
  resolvedExerciseId?: string
  trackingType?: string
  sets: ImportedSet[]
}

export interface ImportedWorkout {
  sourceId: string
  contentHash: string        // changes when any performance field changes; same sourceId + different hash = conflict
  rawSourceTimestamp: string // exact timestamp string from the CSV row (used for sourceId stability)
  title: string
  startedAt: Date
  endedAt: Date | null
  durationSecs: number | null
  notes: string | null
  exercises: ImportedExercise[]
}

export interface ParseResult {
  workouts: ImportedWorkout[]
  warnings: string[]
  errors: string[]
}

export interface ParseOptions {
  weightUnit: 'kg' | 'lbs'
  timezone: string
}

export function lbsToKg(lbs: number): number {
  return Math.round((lbs / 2.20462) * 100) / 100
}

export function milesToM(miles: number): number {
  return Math.round(miles * 1609.344)
}

export function kmToM(km: number): number {
  return Math.round(km * 1000)
}

// Field-length caps
export const MAX_STRING_LEN = 2000
export const MAX_NOTES_LEN = 10000
export const MAX_ROWS = 50_000

export function capString(s: string, max = MAX_STRING_LEN): string {
  return s.length > max ? s.slice(0, max) : s
}

// Numeric range guards
export function validWeight(n: number): boolean {
  return Number.isFinite(n) && n >= 0 && n <= 1000
}
export function validReps(n: number): boolean {
  return Number.isFinite(n) && n >= 0 && n <= 9999
}
export function validDuration(n: number): boolean {
  return Number.isFinite(n) && n >= 0 && n <= 86400
}
export function validRpe(n: number): boolean {
  return Number.isFinite(n) && n >= 1 && n <= 10
}
