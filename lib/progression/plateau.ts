import { effectiveRepRange } from './types'
import type { ExerciseSession } from './types'

export const PLATEAU_MIN_SESSIONS = 3

// Working-set reps with null reps excluded (incomplete sets are skipped, not treated as 0).
function workingReps(session: ExerciseSession): number[] {
  return session.sets
    .filter(s => s.setType === 'working' && s.actualReps != null)
    .map(s => s.actualReps!)
}

// Returns the uniform working weight for a session, or null if:
//   - no working sets have both a non-null weight and non-null reps, OR
//   - working sets use different weights (mixed scheme).
function sessionWorkingWeight(session: ExerciseSession): number | null {
  const weights = session.sets
    .filter(s => s.setType === 'working' && s.actualWeightKg != null && s.actualReps != null)
    .map(s => s.actualWeightKg!)
  if (weights.length === 0) return null
  const first = weights[0]
  return weights.every(w => Math.abs(w - first) < 0.01) ? first : null
}

function isBelowRange(session: ExerciseSession, targetRepsMin: number): boolean {
  const reps = workingReps(session)
  return reps.length > 0 && reps.every(r => r < targetRepsMin)
}

// Returns true when the most recent PLATEAU_MIN_SESSIONS sessions with distinct
// workoutIds are all below targetRepsMin AND the peak reps show no upward trend
// (newest <= oldest) AND all sessions used the same working weight.
// sessions must be ordered most-recent first.
export function isPlateaued(sessions: ExerciseSession[], targetRepsMin: number): boolean {
  // Deduplicate by workoutId, keeping the most-recent occurrence (first in array).
  const seen = new Set<string>()
  const unique = sessions.filter(s => {
    if (seen.has(s.workoutId)) return false
    seen.add(s.workoutId)
    return true
  })

  if (unique.length < PLATEAU_MIN_SESSIONS) return false

  const recent = unique.slice(0, PLATEAU_MIN_SESSIONS)
  if (!recent.every(s => isBelowRange(s, targetRepsMin))) return false

  // All recent sessions must have used the same working weight.
  const weights = recent.map(sessionWorkingWeight)
  if (weights.some(w => w == null)) return false
  const refWeight = weights[0]!
  if (weights.some(w => Math.abs(w! - refWeight) > 0.01)) return false

  // Prescription comparability: normalize fixed reps to [N, N] ranges.
  // All null = old data (backward-compatible). Any null among known = incomparable.
  // All must share the same effective range for the sessions to be comparable.
  const prescRanges = recent.map(effectiveRepRange)
  const allUnknown = prescRanges.every(r => r === null)
  if (!allUnknown) {
    if (prescRanges.some(r => r === null)) return false
    const first = prescRanges[0]!
    if (prescRanges.some(r => r![0] !== first[0] || r![1] !== first[1])) return false
  }

  const newestMax = Math.max(0, ...workingReps(recent[0]))
  const oldestMax = Math.max(0, ...workingReps(recent[PLATEAU_MIN_SESSIONS - 1]))
  return newestMax <= oldestMax
}
