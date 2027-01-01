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

/**
 * Returns true when EVERY working set in the session was actually completed
 * (logged) with non-null actual reps AND weight. A session is not considered
 * complete if any working set is missing logged data — even one uncompleted
 * working set invalidates the session for progression purposes.
 * `completed !== false` treats undefined as true for backward compatibility
 * with test fixtures that predate the `completed` field.
 */
export function isSessionComplete(session: ExerciseSession): boolean {
  const working = session.sets.filter(s => s.setType === 'working')
  if (working.length === 0) return false
  return working.every(
    s => s.completed !== false && s.actualReps !== null && s.actualWeightKg !== null,
  )
}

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
// Only considers sets where completed !== false to exclude pre-populated draft weights.
function sessionWorkingWeight(session: ExerciseSession): number | 'mixed' | null {
  const weights = workingSets(session)
    .filter(s => s.completed !== false)
    .map(s => s.actualWeightKg)
    .filter((w): w is number => w != null)
  if (weights.length === 0) return null
  const first = weights[0]
  if (weights.some(w => Math.abs(w - first) > 0.01)) return 'mixed'
  return first
}

export function computeProgression(input: ProgressionInput): ProgressionRecommendation {
  const { sessions, targetRepsMin, targetRepsMax, targetReps, trackingType, equipment, paused, customIncrementKg, currentPrescribedWeightKg } = input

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

  // Deduplicate by workoutId: each workout counts as exactly one session.
  // Prevents two workoutExercise rows for the same workout (e.g. exercise added
  // twice) from being counted as two separate sessions.
  const seenWorkoutIds = new Set<string>()
  const uniqueSessions = validSessions.filter(s => {
    if (seenWorkoutIds.has(s.workoutId)) return false
    seenWorkoutIds.add(s.workoutId)
    return true
  })

  const lastSession = uniqueSessions[0]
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

    // 10% cap also applies relative to the current prescription.
    // If the suggested weight exceeds 10% above the current prescribed weight,
    // the jump from the user's actual starting point would be too large.
    if (
      suggestedWeightKg != null &&
      currentPrescribedWeightKg != null &&
      currentPrescribedWeightKg > 0 &&
      suggestedWeightKg > currentPrescribedWeightKg * 1.10
    ) {
      return {
        state: 'MAINTAIN',
        message: 'Suggested increase exceeds 10% of the current prescription.',
      }
    }

    // Guard: if the suggested weight is at or below the current prescription,
    // the "increase" would actually be a reduction or no-op. Maintain instead.
    if (
      suggestedWeightKg != null &&
      currentPrescribedWeightKg != null &&
      suggestedWeightKg <= currentPrescribedWeightKg
    ) {
      return {
        state: 'MAINTAIN',
        message: 'The suggested increase is at or below the current prescription. Maintain or adjust manually.',
      }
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
    if (isPlateaued(uniqueSessions, repsMin)) {
      return {
        state: 'PLATEAU',
        message: `Sets have been below ${repsMin} reps for ${PLATEAU_MIN_SESSIONS}+ sessions with no improvement. Consider reducing weight or deloading.`,
      }
    }

    // Require 2 consecutive sessions below minimum before recommending weight reduction.
    const prevSession = uniqueSessions[1]
    const prevBelowMin = prevSession != null
      && workingSets(prevSession).filter(s => s.completed !== false).every(s => (s.actualReps ?? 0) < repsMin)

    if (prevBelowMin) {
      // Prescription comparability guard: both sessions should have been under the
      // same rep prescription. Per-session prescription history is not stored in the
      // DB so we compare the prescribedRepsMin attached at query time (current value).
      // Limitation: undetectable if targetRepsMin changed between these sessions.
      const lastPresMin = lastSession.prescribedRepsMin
      const prevPresMin = prevSession.prescribedRepsMin
      const samePrescription =
        (lastPresMin == null && prevPresMin == null) ||
        (lastPresMin != null && prevPresMin != null && lastPresMin === prevPresMin)

      if (!samePrescription) {
        return {
          state: 'MAINTAIN',
          message: `Sets are below the ${repsMin} rep minimum. Maintain weight until prescription consistency is established.`,
        }
      }

      // Both sessions must have used the same working weight to be comparable.
      // Different weights mean different loading contexts — not directly comparable.
      const prevWeight = sessionWorkingWeight(prevSession)
      if (prevWeight === 'mixed' || prevWeight !== lastWeight) {
        return {
          state: 'MAINTAIN',
          message: 'Working weights differ across consecutive sessions. Maintain current weight.',
        }
      }

      const suggestedWeightKg = lastWeight != null
        ? Math.max(0, roundToIncrement(lastWeight - increment, increment))
        : undefined

      // Guard: if the suggested reduction is at or above the current prescription,
      // the prescription is already at or below it — no change needed.
      if (suggestedWeightKg != null && currentPrescribedWeightKg != null && suggestedWeightKg >= currentPrescribedWeightKg) {
        return {
          state: 'MAINTAIN',
          message: 'Suggested reduction is at or above the current prescription. Maintain or reduce manually.',
        }
      }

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
