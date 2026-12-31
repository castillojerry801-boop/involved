export type ProgressionState =
  | 'INCREASE_WEIGHT'
  | 'INCREASE_REPS'
  | 'MAINTAIN'
  | 'REDUCE_WEIGHT'
  | 'PLATEAU'
  | 'INSUFFICIENT_HISTORY'
  | 'PAUSED'
  | 'UNSUPPORTED'

export interface ProgressionRecommendation {
  state: ProgressionState
  suggestedWeightKg?: number
  suggestedReps?: number
  message: string
}

export interface CompletedSet {
  setNumber: number
  setType: string
  actualReps: number | null
  actualWeightKg: number | null
}

export interface ExerciseSession {
  workoutId: string
  completedAt: string   // ISO string
  sets: CompletedSet[]
}

export interface ProgressionInput {
  sessions: ExerciseSession[]       // most-recent first; bounded to last 10 / 180 days
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetReps: number | null         // fallback when no range defined
  trackingType: string
  equipment: string
  paused: boolean                   // global or exercise-specific pause
  customIncrementKg?: number        // overrides equipment-based increment when set
}
