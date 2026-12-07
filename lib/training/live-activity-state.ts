import type { LiveActivityState } from '@/lib/native/workout-live-activity'

// Minimal workout/exercise shapes needed for state computation.
// These align with the data the workout page fetches.

export interface LASet {
  id: string
  setNumber: number
  targetReps: number | null
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetWeightKg: number | null
  targetDurationSeconds: number | null
  completed: boolean
}

export interface LAExercise {
  id: string
  exerciseId: string
  trackingType: string
  restSeconds: number | null
  sets: LASet[]
  exercise: { id: string; name: string } | null
}

export interface LAWorkout {
  id: string
  title: string
  exercises: LAExercise[]
}

export function formatPrescribed(set: LASet): string {
  const repPart = set.targetRepsMin
    ? set.targetRepsMax
      ? `${set.targetRepsMin}–${set.targetRepsMax} reps`
      : `${set.targetRepsMin} reps`
    : set.targetReps
      ? `${set.targetReps} reps`
      : ''

  const weightPart = set.targetWeightKg ? `${set.targetWeightKg} kg` : ''
  const durPart    = set.targetDurationSeconds ? `${set.targetDurationSeconds}s` : ''

  if (durPart) return durPart
  return [repPart, weightPart].filter(Boolean).join(' · ')
}

function isStrengthLike(trackingType: string): boolean {
  return ['strength', 'bodyweight', 'assisted', 'carry', 'isometric'].includes(trackingType)
}

interface NextSetInfo {
  exerciseName: string
  workoutExerciseId: string
  setNumber: number
  totalSets: number
  prescribedDisplay: string
  currentSetId: string
  actualReps: number
  actualWeightKg: number
  actualDurationSeconds: number
  restSeconds: number
}

// Find the first uncompleted strength-like set across all exercises.
export function findCurrentSet(exercises: LAExercise[]): NextSetInfo | null {
  for (const ex of exercises) {
    if (!isStrengthLike(ex.trackingType)) continue
    const nextSet = ex.sets.find(s => !s.completed)
    if (!nextSet) continue
    return {
      exerciseName:          ex.exercise?.name ?? ex.exerciseId,
      workoutExerciseId:     ex.id,
      setNumber:             nextSet.setNumber,
      totalSets:             ex.sets.length,
      prescribedDisplay:     formatPrescribed(nextSet),
      currentSetId:          nextSet.id.startsWith('pending-') ? '' : nextSet.id,
      actualReps:            nextSet.targetReps ?? nextSet.targetRepsMin ?? 0,
      actualWeightKg:        nextSet.targetWeightKg ?? 0,
      actualDurationSeconds: nextSet.targetDurationSeconds ?? 0,
      restSeconds:           ex.restSeconds ?? 90,
    }
  }
  return null
}

// Find what comes AFTER a given exercise+set completes.
export function findNextInfo(
  exercises: LAExercise[],
  workoutExerciseId: string,
  justCompletedSetNumber: number,
): { nextExerciseName: string; nextSetLabel: string } {
  const exIdx = exercises.findIndex(e => e.id === workoutExerciseId)
  if (exIdx < 0) return { nextExerciseName: '', nextSetLabel: '' }

  const ex = exercises[exIdx]
  if (!isStrengthLike(ex.trackingType)) return { nextExerciseName: '', nextSetLabel: '' }

  // More sets remaining in this exercise?
  const nextInSame = ex.sets.find(s => s.setNumber > justCompletedSetNumber && !s.completed)
  if (nextInSame) {
    return {
      nextExerciseName: ex.exercise?.name ?? ex.exerciseId,
      nextSetLabel:     `Set ${nextInSame.setNumber} of ${ex.sets.length}`,
    }
  }

  // Find next non-cardio exercise with uncompleted sets
  for (let i = exIdx + 1; i < exercises.length; i++) {
    const next = exercises[i]
    if (!isStrengthLike(next.trackingType)) continue
    const firstSet = next.sets.find(s => !s.completed)
    if (!firstSet) continue
    return {
      nextExerciseName: next.exercise?.name ?? next.exerciseId,
      nextSetLabel:     `Set ${firstSet.setNumber} of ${next.sets.length}`,
    }
  }

  return { nextExerciseName: '', nextSetLabel: '' }
}

// Build the full Live Activity state for the "active set" phase.
export function buildActiveSetState(
  workout: LAWorkout,
  exercises: LAExercise[],
): LiveActivityState | null {
  const current = findCurrentSet(exercises)
  if (!current) return null

  const { nextExerciseName, nextSetLabel } = findNextInfo(
    exercises,
    current.workoutExerciseId,
    current.setNumber,
  )

  return {
    workoutId:             workout.id,
    workoutTitle:          workout.title,
    exerciseName:          current.exerciseName,
    setNumber:             current.setNumber,
    totalSets:             current.totalSets,
    prescribedDisplay:     current.prescribedDisplay,
    workoutExerciseId:     current.workoutExerciseId,
    currentSetId:          current.currentSetId,
    actualReps:            current.actualReps,
    actualWeightKg:        current.actualWeightKg,
    actualDurationSeconds: current.actualDurationSeconds,
    restSeconds:           current.restSeconds,
    nextExerciseName,
    nextSetLabel,
    isResting:             false,
    isFinished:            false,
  }
}

// Build the Live Activity state for the "resting" phase after a set completes.
export function buildRestingState(
  workout: LAWorkout,
  workoutExerciseId: string,
  justCompletedSetNumber: number,
  restEndsAt: number,          // ms since epoch
  restSeconds: number,
  currentEx: { name: string; totalSets: number; workoutExerciseId: string; prescribedDisplay: string; currentSetId: string; actualReps: number; actualWeightKg: number; actualDurationSeconds: number },
): LiveActivityState {
  const { nextExerciseName, nextSetLabel } = findNextInfo(
    workout.exercises,
    workoutExerciseId,
    justCompletedSetNumber,
  )

  return {
    workoutId:             workout.id,
    workoutTitle:          workout.title,
    exerciseName:          currentEx.name,
    setNumber:             justCompletedSetNumber,
    totalSets:             currentEx.totalSets,
    prescribedDisplay:     currentEx.prescribedDisplay,
    workoutExerciseId:     currentEx.workoutExerciseId,
    currentSetId:          currentEx.currentSetId,
    actualReps:            currentEx.actualReps,
    actualWeightKg:        currentEx.actualWeightKg,
    actualDurationSeconds: currentEx.actualDurationSeconds,
    restSeconds,
    nextExerciseName,
    nextSetLabel,
    restEndsAt,
    isResting:             true,
    isFinished:            false,
  }
}
