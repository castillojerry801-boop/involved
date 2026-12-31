import type { ExerciseSession } from './types'

export const PLATEAU_MIN_SESSIONS = 3

function workingReps(session: ExerciseSession): number[] {
  return session.sets
    .filter(s => s.setType === 'working')
    .map(s => s.actualReps ?? 0)
}

function isBelowRange(session: ExerciseSession, targetRepsMin: number): boolean {
  const reps = workingReps(session)
  return reps.length > 0 && reps.every(r => r < targetRepsMin)
}

// Returns true when the most recent PLATEAU_MIN_SESSIONS sessions are all below
// targetRepsMin AND the peak reps show no upward trend (newest <= oldest).
// sessions must be ordered most-recent first.
export function isPlateaued(sessions: ExerciseSession[], targetRepsMin: number): boolean {
  if (sessions.length < PLATEAU_MIN_SESSIONS) return false

  const recent = sessions.slice(0, PLATEAU_MIN_SESSIONS)
  if (!recent.every(s => isBelowRange(s, targetRepsMin))) return false

  const newestMax = Math.max(0, ...workingReps(recent[0]))
  const oldestMax = Math.max(0, ...workingReps(recent[PLATEAU_MIN_SESSIONS - 1]))
  return newestMax <= oldestMax
}
