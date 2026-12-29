import { groupId, nextInGroup } from './groups'
import type { LiveActivityState } from '@/lib/native/workout-live-activity'

// Minimal workout/exercise shapes used by state computation.

export interface LASet {
  id: string
  setNumber: number
  targetReps: number | null
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetWeightKg: number | null
  targetDurationSeconds: number | null
  restSeconds?: number | null
  completed: boolean
}

export interface LAExercise {
  sequencingGroup?: string | null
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

// ── Target analysis ───────────────────────────────────────────────────────────

function isStrengthLike(trackingType: string): boolean {
  return ['strength', 'bodyweight', 'assisted', 'carry', 'isometric'].includes(trackingType)
}

/** Returns true when the target is a single unambiguous value (not a range, not absent). */
export function hasSpecificTarget(set: LASet): boolean {
  if (set.targetDurationSeconds) return true
  if (set.targetRepsMin != null && set.targetRepsMax != null && set.targetRepsMin !== set.targetRepsMax) return false
  return targetRepsValue(set) > 0
}

/** The specific rep/duration count to log — 0 if not specific. */
function targetRepsValue(set: LASet): number {
  if (set.targetReps != null) return set.targetReps
  if (set.targetRepsMin != null && set.targetRepsMin === set.targetRepsMax) return set.targetRepsMin
  return 0
}

/** e.g. "10 × 60 kg", "30 s", "8 reps". Empty if no specific target. */
export function computeLogDescription(set: LASet): string {
  if (!hasSpecificTarget(set)) return ''
  if (set.targetDurationSeconds) return `${set.targetDurationSeconds} s`
  const reps   = targetRepsValue(set)
  const weight = set.targetWeightKg
  if (reps && weight) return `${reps} × ${weight} kg`
  if (reps)           return `${reps} reps`
  return ''
}

/** e.g. "8–12 reps · 60 kg" or "30 sec" */
export function formatPrescribed(set: LASet): string {
  const repPart = set.targetRepsMin
    ? set.targetRepsMax && set.targetRepsMax !== set.targetRepsMin
      ? `${set.targetRepsMin}–${set.targetRepsMax} reps`
      : `${set.targetRepsMin} reps`
    : set.targetReps
      ? `${set.targetReps} reps`
      : ''

  const weightPart = set.targetWeightKg ? `${set.targetWeightKg} kg` : ''
  const durPart    = set.targetDurationSeconds ? `${set.targetDurationSeconds} s` : ''

  if (durPart) return durPart
  return [repPart, weightPart].filter(Boolean).join(' · ')
}

// ── Set finders ───────────────────────────────────────────────────────────────

interface SetInfo {
  exerciseName: string
  exerciseId: string        // workoutExercise.id
  set: LASet
  totalSets: number
  restSeconds: number
}

/** First uncompleted strength-like set across all exercises. */
export function findCurrentSet(exercises: LAExercise[]): SetInfo | null {
  for (const ex of exercises) {
    if (!isStrengthLike(ex.trackingType)) continue
    if(groupId(ex)){
      const open = nextInGroup(exercises.filter(e=>isStrengthLike(e.trackingType)),ex)?.next
      if(open && open.row.id!==ex.id) continue
    }
    const nextSet = ex.sets.find(s => !s.completed)
    if (!nextSet) continue
    return {
      exerciseName: ex.exercise?.name ?? ex.exerciseId,
      exerciseId:   ex.id,
      set:          nextSet,
      totalSets:    ex.sets.length,
      restSeconds:  nextSet.restSeconds ?? ex.restSeconds ?? 90,
    }
  }
  return null
}

/**
 * First uncompleted strength-like set that comes AFTER a given
 * (workoutExerciseId, setNumber) pair. Used to build resting state.
 */
export function findNextSet(
  exercises: LAExercise[],
  workoutExerciseId: string,
  justCompletedSetNumber: number,
): SetInfo | null {
  const exIdx = exercises.findIndex(e => e.id === workoutExerciseId)
  if (exIdx < 0) return null

  const ex = exercises[exIdx]
  if (!isStrengthLike(ex.trackingType)) return null

  if(groupId(ex)){
    const members=exercises.filter(item=>groupId(item)===groupId(ex))
      .map(item=>item.id!==ex.id?item:{...item,sets:item.sets.map(s=>s.setNumber===justCompletedSetNumber?{...s,completed:true}:s)})
    const next=findCurrentSet(members)
    if(next) return next
  }
  // More sets in the same exercise
  const nextInSame = ex.sets.find(
    s => s.setNumber > justCompletedSetNumber && !s.completed,
  )
  if (nextInSame) {
    return {
      exerciseName: ex.exercise?.name ?? ex.exerciseId,
      exerciseId:   ex.id,
      set:          nextInSame,
      totalSets:    ex.sets.length,
      restSeconds:  nextInSame.restSeconds ?? ex.restSeconds ?? 90,
    }
  }

  // First uncompleted set of any subsequent exercise
  for (let i = exIdx + 1; i < exercises.length; i++) {
    const next = exercises[i]
    if (!isStrengthLike(next.trackingType)) continue
    const firstSet = next.sets.find(s => !s.completed)
    if (!firstSet) continue
    return {
      exerciseName: next.exercise?.name ?? next.exerciseId,
      exerciseId:   next.id,
      set:          firstSet,
      totalSets:    next.sets.length,
      restSeconds:  firstSet.restSeconds ?? next.restSeconds ?? 90,
    }
  }

  return null
}

// ── State builders ────────────────────────────────────────────────────────────

function setInfoToState(
  workout: LAWorkout,
  info: SetInfo,
  restSeconds?: number,
): Omit<LiveActivityState, 'workoutId' | 'workoutTitle' | 'restEndsAt' | 'isResting' | 'isFinished'> {
  const specific  = hasSpecificTarget(info.set)
  const hasPendingId = !info.set.id.startsWith('pending-')
  const canLog    = specific && hasPendingId

  return {
    exerciseName:          info.exerciseName,
    setNumber:             info.set.setNumber,
    totalSets:             info.totalSets,
    prescribedDisplay:     formatPrescribed(info.set),
    logDescription:        canLog ? computeLogDescription(info.set) : '',
    workoutExerciseId:     info.exerciseId,
    currentSetId:          hasPendingId ? info.set.id : '',
    hasSpecificTarget:     canLog,
    actualReps:            canLog ? targetRepsValue(info.set) : 0,
    actualWeightKg:        canLog ? (info.set.targetWeightKg ?? 0) : 0,
    actualDurationSeconds: canLog ? (info.set.targetDurationSeconds ?? 0) : 0,
    restSeconds:           restSeconds ?? info.restSeconds,
  }
}

/** Active-set state: the first uncompleted set, not resting. */
export function buildActiveSetState(
  workout: LAWorkout,
  exercises: LAExercise[],
): LiveActivityState | null {
  const current = findCurrentSet(exercises)
  if (!current) return null

  return {
    workoutId:   workout.id,
    workoutTitle: workout.title,
    ...setInfoToState(workout, current),
    isResting:   false,
    isFinished:  false,
  }
}

/**
 * Resting state: ALL action fields describe the NEXT SET (not the
 * just-completed one) so the button is actionable as soon as rest expires.
 */
export function buildRestingState(
  workout: LAWorkout,
  exercises: LAExercise[],
  workoutExerciseId: string,
  justCompletedSetNumber: number,
  restEndsAt: number,          // ms since epoch
  restSeconds: number,
): LiveActivityState {
  const next = findNextSet(exercises, workoutExerciseId, justCompletedSetNumber)

  if (!next) {
    // Last set of the workout — resting with no next action
    return {
      workoutId:    workout.id,
      workoutTitle: workout.title,
      exerciseName: '',
      setNumber:    1,
      totalSets:    1,
      prescribedDisplay:     '',
      logDescription:        '',
      workoutExerciseId:     workoutExerciseId,
      currentSetId:          '',
      hasSpecificTarget:     false,
      actualReps:            0,
      actualWeightKg:        0,
      actualDurationSeconds: 0,
      restSeconds,
      restEndsAt,
      isResting:  true,
      isFinished: false,
    }
  }

  return {
    workoutId:   workout.id,
    workoutTitle: workout.title,
    ...setInfoToState(workout, next),
    restEndsAt,
    isResting:  true,
    isFinished: false,
  }
}
