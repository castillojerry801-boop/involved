import { describe, test, expect } from 'vitest'
import { isPlateaued, PLATEAU_MIN_SESSIONS } from '@/lib/progression/plateau'
import type { ExerciseSession } from '@/lib/progression/types'

function session(
  reps: number[],
  completedAt = '2026-01-01T00:00:00Z',
  workoutId?: string,
  weightKg = 60,
): ExerciseSession {
  return {
    workoutId: workoutId ?? completedAt,
    completedAt,
    sets: reps.map((actualReps, i) => ({
      setNumber: i + 1,
      setType:   'working',
      actualReps,
      actualWeightKg: weightKg,
    })),
  }
}

describe('isPlateaued', () => {
  test(`requires at least ${PLATEAU_MIN_SESSIONS} distinct sessions`, () => {
    const sessions = [
      session([6, 6], '2026-01-02T00:00:00Z', 'w2'),
      session([6, 6], '2026-01-01T00:00:00Z', 'w1'),
    ]
    expect(isPlateaued(sessions, 8)).toBe(false)
  })

  test('returns false when any recent session is at or above targetRepsMin', () => {
    const sessions = [
      session([8, 8], '2026-01-03T00:00:00Z', 'w3'),  // most recent hit target
      session([6, 6], '2026-01-02T00:00:00Z', 'w2'),
      session([6, 6], '2026-01-01T00:00:00Z', 'w1'),
    ]
    expect(isPlateaued(sessions, 8)).toBe(false)
  })

  test('returns false when reps are trending upward', () => {
    // Newest (index 0) has more reps than oldest → upward trend
    const sessions = [
      session([7, 7], '2026-01-03T00:00:00Z', 'w3'),
      session([6, 6], '2026-01-02T00:00:00Z', 'w2'),
      session([5, 5], '2026-01-01T00:00:00Z', 'w1'),
    ]
    expect(isPlateaued(sessions, 8)).toBe(false)
  })

  test('returns true when 3+ sessions all below min with no upward trend', () => {
    // Reps flat: 7, 7, 7 (all < 8, newest == oldest)
    const sessions = [
      session([7, 7], '2026-01-03T00:00:00Z', 'w3'),
      session([7, 7], '2026-01-02T00:00:00Z', 'w2'),
      session([7, 7], '2026-01-01T00:00:00Z', 'w1'),
    ]
    expect(isPlateaued(sessions, 8)).toBe(true)
  })

  test('returns true when reps are declining (stuck and getting worse)', () => {
    const sessions = [
      session([5, 5], '2026-01-03T00:00:00Z', 'w3'),
      session([6, 6], '2026-01-02T00:00:00Z', 'w2'),
      session([7, 7], '2026-01-01T00:00:00Z', 'w1'),
    ]
    expect(isPlateaued(sessions, 8)).toBe(true)
  })

  test('uses only the first PLATEAU_MIN_SESSIONS sessions (most recent)', () => {
    // The 4th session (oldest) has high reps — should not matter
    const sessions = [
      session([7, 7], '2026-01-04T00:00:00Z', 'w4'),
      session([7, 7], '2026-01-03T00:00:00Z', 'w3'),
      session([7, 7], '2026-01-02T00:00:00Z', 'w2'),
      session([10, 10], '2026-01-01T00:00:00Z', 'w1'),  // older, ignored
    ]
    expect(isPlateaued(sessions, 8)).toBe(true)
  })

  test('ignores non-working sets', () => {
    const s = (workoutId: string, completedAt: string): ExerciseSession => ({
      workoutId,
      completedAt,
      sets: [
        { setNumber: 1, setType: 'warmup',  actualReps: 15, actualWeightKg: 30 },
        { setNumber: 2, setType: 'working', actualReps: 7,  actualWeightKg: 60 },
      ],
    })
    // Warmup hit 15 reps (> 8) but should be ignored; working sets at 7 < 8 → plateau
    const sessions = [
      s('w3', '2026-01-03T00:00:00Z'),
      s('w2', '2026-01-02T00:00:00Z'),
      s('w1', '2026-01-01T00:00:00Z'),
    ]
    expect(isPlateaued(sessions, 8)).toBe(true)
  })

  test('returns false when session has no working sets', () => {
    const noWorking = (workoutId: string, completedAt: string): ExerciseSession => ({
      workoutId,
      completedAt,
      sets: [{ setNumber: 1, setType: 'warmup', actualReps: 7, actualWeightKg: 30 }],
    })
    const sessions = [
      noWorking('w3', '2026-01-03T00:00:00Z'),
      noWorking('w2', '2026-01-02T00:00:00Z'),
      noWorking('w1', '2026-01-01T00:00:00Z'),
    ]
    expect(isPlateaued(sessions, 8)).toBe(false)
  })

  test('deduplicates by workoutId — same workoutId repeated does not count as multiple sessions', () => {
    // All 3 entries share the same workoutId → after dedup, only 1 unique session → not plateau
    const s = session([6, 6], '2026-01-01T00:00:00Z', 'w-same')
    expect(isPlateaued([s, s, s], 8)).toBe(false)
  })

  test('sessions with null actualReps are not counted as below min', () => {
    // Working sets with null reps should be excluded, not treated as 0
    const withNullReps = (workoutId: string, completedAt: string): ExerciseSession => ({
      workoutId,
      completedAt,
      sets: [
        { setNumber: 1, setType: 'working', actualReps: null, actualWeightKg: 60 },
        { setNumber: 2, setType: 'working', actualReps: null, actualWeightKg: 60 },
      ],
    })
    // No non-null reps → isBelowRange returns false → not plateau
    const sessions = [
      withNullReps('w3', '2026-01-03T00:00:00Z'),
      withNullReps('w2', '2026-01-02T00:00:00Z'),
      withNullReps('w1', '2026-01-01T00:00:00Z'),
    ]
    expect(isPlateaued(sessions, 8)).toBe(false)
  })

  test('returns false when sessions used different working weights', () => {
    // User lowered weight between sessions — not a plateau on the same weight
    const sessions = [
      session([7, 7], '2026-01-03T00:00:00Z', 'w3', 55),  // 55 kg
      session([7, 7], '2026-01-02T00:00:00Z', 'w2', 60),  // 60 kg
      session([7, 7], '2026-01-01T00:00:00Z', 'w1', 60),  // 60 kg
    ]
    expect(isPlateaued(sessions, 8)).toBe(false)
  })

  test('returns true for 3 flat sessions at the same weight', () => {
    const sessions = [
      session([7, 7], '2026-01-03T00:00:00Z', 'w3', 60),
      session([7, 7], '2026-01-02T00:00:00Z', 'w2', 60),
      session([7, 7], '2026-01-01T00:00:00Z', 'w1', 60),
    ]
    expect(isPlateaued(sessions, 8)).toBe(true)
  })

  test('returns false when prescribedRepsMin differs across sessions (incomparable prescriptions)', () => {
    // Sessions share the same weight and reps pattern, but the rep prescription
    // changed between them — they are not directly comparable, so plateau is suppressed.
    const sessions: ExerciseSession[] = [
      { ...session([7, 7], '2026-01-03T00:00:00Z', 'w3', 60), prescribedRepsMin:  8 },
      { ...session([7, 7], '2026-01-02T00:00:00Z', 'w2', 60), prescribedRepsMin: 10 },
      { ...session([7, 7], '2026-01-01T00:00:00Z', 'w1', 60), prescribedRepsMin:  8 },
    ]
    expect(isPlateaued(sessions, 8)).toBe(false)
  })

  test('returns true when all sessions have the same prescribedRepsMin', () => {
    const sessions: ExerciseSession[] = [
      { ...session([7, 7], '2026-01-03T00:00:00Z', 'w3', 60), prescribedRepsMin: 8 },
      { ...session([7, 7], '2026-01-02T00:00:00Z', 'w2', 60), prescribedRepsMin: 8 },
      { ...session([7, 7], '2026-01-01T00:00:00Z', 'w1', 60), prescribedRepsMin: 8 },
    ]
    expect(isPlateaued(sessions, 8)).toBe(true)
  })
})
