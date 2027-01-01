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

// Only strength (barbell / cable / machine / dumbbell) supports weight-based
// double progression. Bodyweight and assisted use a different progression
// model (band changes, assist changes) that this engine does not handle.
const SUPPORTED_TYPES = new Set(['strength'])

function workingSets(session: ExerciseSession) {
  return session.sets.filter(s => s.setType === 'working')
}

// Rounds a weight to the nearest increment boundary.
function roundToIncrement(kg: number, increment: number): number {
  return Math.round(kg / increment) * increment
}

// Returns the uniform working weight for a session.
//   - 'mixed': working sets used different non-null weights (can't determine a single value)
//   - null: no working sets have a non-null weight
//   - number: all non-null working-set weights are the same
function sessionWorkingWeight(session: ExerciseSession): number | 'mixed' | null {
  const weights = workingSets(session)
    .map(s => s.actualWeightKg)
    .filter((w): w is number => w != null)
  if (weights.length === 0) return null
  const first = weights[0]
  if (weights.some(w => Math.abs(w - first) > 0.01)) return 'mixed'
  return first
}

export function computeProgression(input: ProgressionInput): ProgressionRecommendation {
  const { sessions, targetRepsMin, targetRepsMax, targetReps, trackingType, equipment, paused, customIncrementKg } = input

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

  // If the last session used different weights across working sets, the engine
  // cannot determine a single current weight to base a recommendation on.
  const weightResult = sessionWorkingWeight(lastSession)
  if (weightResult === 'mixed') {
    return { state: 'UNSUPPORTED', message: 'Progression is not tracked for exercises with varying set weights.' }
  }
  const lastWeight = weightResult // number | null

  const increment = getWeightIncrement(equipment, customIncrementKg)

  const allHitMax   = lastWorkingSets.every(s => (s.actualReps ?? 0) >= repsMax)
  const allHitMin   = lastWorkingSets.every(s => (s.actualReps ?? 0) >= repsMin)
  const allBelowMin = lastWorkingSets.every(s => (s.actualReps ?? 0) < repsMin)

  if (allHitMax) {
    let suggestedWeightKg: number | undefined

    if (lastWeight != null) {
      if (!Number.isFinite(lastWeight) || lastWeight <= 0) {
        return {
          state: 'MAINTAIN',
          message: 'Cannot determine a safe weight increase without a valid current weight.',
        }
      }
      const rawProposed = roundToIncrement(lastWeight + increment, increment)
      // 10% safeguard: applies to all positive working weights.
      // If even one increment would exceed the 10% cap, return MAINTAIN rather
      // than inventing fractional increments that don't exist on real equipment.
      if (rawProposed > lastWeight * 1.10) {
        return {
          state: 'MAINTAIN',
          message: 'The smallest available increment exceeds the 10% safety limit. Maintain current weight until ready to progress.',
        }
      }
      suggestedWeightKg = rawProposed
    }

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

    // Require 2 consecutive sessions below minimum before recommending weight reduction.
    const prevSession = validSessions[1]
    const prevBelowMin = prevSession != null
      && workingSets(prevSession).every(s => (s.actualReps ?? 0) < repsMin)

    if (prevBelowMin) {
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

    // Only 1 session below minimum — hold position and reassess next session.
    return {
      state: 'MAINTAIN',
      message: `Sets dipped below ${repsMin} reps. Stay at this weight and aim for ${repsMin}–${repsMax} reps next session.`,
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
