import { describe, test, expect } from 'vitest'
import { isPlateaued, PLATEAU_MIN_SESSIONS } from '@/lib/progression/plateau'
import type { ExerciseSession } from '@/lib/progression/types'

function session(reps: number[], completedAt = '2026-01-01T00:00:00Z'): ExerciseSession {
  return {
    workoutId:   'w1',
    completedAt,
    sets: reps.map((actualReps, i) => ({
      setNumber: i + 1,
      setType:   'working',
      actualReps,
      actualWeightKg: 60,
    })),
  }
}

describe('isPlateaued', () => {
  test(`requires at least ${PLATEAU_MIN_SESSIONS} sessions`, () => {
    const sessions = [session([6, 6]), session([6, 6])]
    expect(isPlateaued(sessions, 8)).toBe(false)
  })

  test('returns false when any recent session is at or above targetRepsMin', () => {
    // Most recent session hit target
    const sessions = [session([8, 8]), session([6, 6]), session([6, 6])]
    expect(isPlateaued(sessions, 8)).toBe(false)
  })

  test('returns false when reps are trending upward', () => {
    // Newest (index 0) has more reps than oldest (index 2) → upward trend
    const sessions = [session([7, 7]), session([6, 6]), session([5, 5])]
    expect(isPlateaued(sessions, 8)).toBe(false)
  })

  test('returns true when 3+ sessions all below min with no upward trend', () => {
    // Reps flat or declining: 7, 7, 7 (all < 8, newest == oldest)
    const sessions = [session([7, 7]), session([7, 7]), session([7, 7])]
    expect(isPlateaued(sessions, 8)).toBe(true)
  })

  test('returns true when reps are declining (stuck and getting worse)', () => {
    const sessions = [session([5, 5]), session([6, 6]), session([7, 7])]
    expect(isPlateaued(sessions, 8)).toBe(true)
  })

  test('uses only the first PLATEAU_MIN_SESSIONS sessions (most recent)', () => {
    // The 4th session (oldest here) has high reps — should not matter
    const sessions = [
      session([7, 7]),
      session([7, 7]),
      session([7, 7]),
      session([10, 10]),  // older, should be ignored
    ]
    expect(isPlateaued(sessions, 8)).toBe(true)
  })

  test('ignores non-working sets', () => {
    const s: ExerciseSession = {
      workoutId:   'w1',
      completedAt: '2026-01-01T00:00:00Z',
      sets: [
        { setNumber: 1, setType: 'warmup',  actualReps: 15, actualWeightKg: 30 },
        { setNumber: 2, setType: 'working', actualReps: 7,  actualWeightKg: 60 },
      ],
    }
    const sessions = [s, s, s]
    // Warmup hit 15 reps (> 8) but should be ignored; working sets at 7 < 8 → plateau
    expect(isPlateaued(sessions, 8)).toBe(true)
  })

  test('returns false when session has no working sets', () => {
    const noWorking: ExerciseSession = {
      workoutId:   'w1',
      completedAt: '2026-01-01T00:00:00Z',
      sets: [{ setNumber: 1, setType: 'warmup', actualReps: 7, actualWeightKg: 30 }],
    }
    const sessions = [noWorking, noWorking, noWorking]
    expect(isPlateaued(sessions, 8)).toBe(false)
  })
})
