/**
 * Deterministic, side-effect-free double-progression engine.
 *
 * Strategy: increase reps until all working sets hit the top of the rep range,
 * then increase weight and return to the bottom of the range.
 *
 * The engine never auto-applies a recommendation — callers decide what to do.
 */

import { getWeightIncrement } from './increments'
import { isPlateaued, PLATEAU_MIN_SESSIONS } from './plateau'
import type { ExerciseSession, ProgressionInput, ProgressionRecommendation } from './types'

// TrackingTypes that support rep-based double progression
const SUPPORTED_TYPES = new Set(['strength', 'bodyweight', 'assisted'])

function workingSets(session: ExerciseSession) {
  return session.sets.filter(s => s.setType === 'working')
}

// Rounds a weight to the nearest increment boundary.
function roundToIncrement(kg: number, increment: number): number {
  return Math.round(kg / increment) * increment
}

// Average of non-null working-set weights in a session.
function sessionAvgWeight(session: ExerciseSession): number | null {
  const weights = workingSets(session)
    .map(s => s.actualWeightKg)
    .filter((w): w is number => w != null)
  if (weights.length === 0) return null
  return weights.reduce((a, b) => a + b, 0) / weights.length
}

export function computeProgression(input: ProgressionInput): ProgressionRecommendation {
  const { sessions, targetRepsMin, targetRepsMax, targetReps, trackingType, equipment, paused } = input

  if (!SUPPORTED_TYPES.has(trackingType)) {
    return { state: 'UNSUPPORTED', message: 'Progression is not tracked for this exercise type.' }
  }

  if (paused) {
    return { state: 'PAUSED', message: 'Progression is paused for this exercise.' }
  }

  // Resolve effective rep range; prefer explicit range, fall back to fixed targetReps.
  const repsMin = targetRepsMin ?? targetReps
  const repsMax = targetRepsMax ?? targetReps

  // Keep only sessions that have at least one working set with recorded reps.
  const validSessions = sessions.filter(s => workingSets(s).some(ws => ws.actualReps != null))

  if (validSessions.length === 0 || repsMin == null || repsMax == null) {
    return {
      state: 'INSUFFICIENT_HISTORY',
      message: 'Not enough logged data to make a progression recommendation yet.',
    }
  }

  const lastSession = validSessions[0]
  const lastWorkingSets = workingSets(lastSession)
  const increment = getWeightIncrement(equipment)
  const lastWeight = sessionAvgWeight(lastSession)

  const allHitMax = lastWorkingSets.every(s => (s.actualReps ?? 0) >= repsMax)
  const allHitMin = lastWorkingSets.every(s => (s.actualReps ?? 0) >= repsMin)
  const allBelowMin = lastWorkingSets.every(s => (s.actualReps ?? 0) < repsMin)

  if (allHitMax) {
    const suggestedWeightKg = lastWeight != null
      ? roundToIncrement(lastWeight + increment, increment)
      : undefined
    return {
      state: 'INCREASE_WEIGHT',
      suggestedWeightKg,
      suggestedReps: repsMin,
      message: `All sets hit ${repsMax} reps — increase the weight.${
        suggestedWeightKg != null ? ` Suggested: ${suggestedWeightKg} kg` : ''
      }`,
    }
  }

  if (allBelowMin) {
    if (isPlateaued(validSessions, repsMin)) {
      return {
        state: 'PLATEAU',
        message: `Sets have been below ${repsMin} reps for ${PLATEAU_MIN_SESSIONS}+ sessions with no improvement. Consider reducing weight or deloading.`,
      }
    }
    const suggestedWeightKg = lastWeight != null
      ? Math.max(0, roundToIncrement(lastWeight - increment, increment))
      : undefined
    return {
      state: 'REDUCE_WEIGHT',
      suggestedWeightKg,
      message: `Sets are below the ${repsMin} rep minimum. Consider reducing the weight${
        suggestedWeightKg != null ? ` to ${suggestedWeightKg} kg` : ''
      }.`,
    }
  }

  if (allHitMin) {
    const minActualReps = Math.min(...lastWorkingSets.map(s => s.actualReps ?? 0))
    const suggestedReps = Math.min(minActualReps + 1, repsMax)
    return {
      state: 'INCREASE_REPS',
      suggestedReps,
      message: `You're hitting the minimum — aim for ${suggestedReps} reps across all sets next time.`,
    }
  }

  // Some sets above, some below — hold position
  return {
    state: 'MAINTAIN',
    message: `Work towards ${repsMin}–${repsMax} reps across all sets.`,
  }
}
