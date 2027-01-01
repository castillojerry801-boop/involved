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
  /** False = set was not logged (uncompleted). Undefined treated as true for backward compat. */
  completed?: boolean
}

export interface ExerciseSession {
  workoutId: string
  completedAt: string   // ISO string
  sets: CompletedSet[]
  /**
   * The prescribed repsMin at query time (current value — per-session history is not stored).
   * Used for REDUCE_WEIGHT comparability guard. Limitation: changes to targetRepsMin between
   * historical sessions are undetectable without schema-level prescription history.
   */
  prescribedRepsMin?: number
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
  /**
   * Current prescribed weight from the uncompleted working sets (minimum when sets differ).
   * When provided, INCREASE_WEIGHT is suppressed if the suggested weight ≤ this value,
   * preventing a "recommendation" that is actually a reduction relative to the prescription.
   */
  currentPrescribedWeightKg?: number
}
