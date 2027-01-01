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
   * The rep prescription in effect for this historical session, read from the
   * WorkoutSet records of that session. Used for REDUCE_WEIGHT and plateau
   * comparability guards: sessions with different prescriptions are incomparable.
   * Undefined means the field was not available (old data) — guards treat as no-check.
   */
  prescribedRepsMin?: number | null
  prescribedRepsMax?: number | null
  prescribedReps?: number | null
  /** The trackingType of the WorkoutExercise for this historical session. */
  prescribedTrackingType?: string | null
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
