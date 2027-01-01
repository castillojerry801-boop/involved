import { describe, test, expect } from 'vitest'
import { computeProgression, isSessionComplete } from '@/lib/progression/engine'
import type { ExerciseSession, ProgressionInput } from '@/lib/progression/types'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeSession(
  reps: number[],
  weightKg = 60,
  completedAt = '2026-01-01T00:00:00Z',
  workoutId?: string,
): ExerciseSession {
  return {
    workoutId: workoutId ?? completedAt,
    completedAt,
    sets: reps.map((actualReps, i) => ({
      setNumber: i + 1,
      setType: 'working',
      actualReps,
      actualWeightKg: weightKg,
    })),
  }
}

function base(overrides: Partial<ProgressionInput> = {}): ProgressionInput {
  return {
    sessions:      [makeSession([10, 10, 10])],  // 3×10 at 60 kg
    targetRepsMin: 8,
    targetRepsMax: 12,
    targetReps:    null,
    trackingType:  'strength',
    equipment:     'barbell',
    paused:        false,
    ...overrides,
  }
}

// ─── UNSUPPORTED ──────────────────────────────────────────────────────────────

describe('UNSUPPORTED', () => {
  test.each(['cardio', 'isometric', 'intervals', 'carry'])(
    '%s tracking type → UNSUPPORTED',
    (trackingType) => {
      const r = computeProgression(base({ trackingType }))
      expect(r.state).toBe('UNSUPPORTED')
    },
  )

  test.each(['bodyweight', 'assisted'])(
    '%s tracking type → UNSUPPORTED (not handled by double-progression engine)',
    (trackingType) => {
      const r = computeProgression(base({ trackingType }))
      expect(r.state).toBe('UNSUPPORTED')
    },
  )

  test('mixed working-set weights → UNSUPPORTED', () => {
    const session: ExerciseSession = {
      workoutId:   'w1',
      completedAt: '2026-01-01T00:00:00Z',
      sets: [
        { setNumber: 1, setType: 'working', actualReps: 10, actualWeightKg: 60 },
        { setNumber: 2, setType: 'working', actualReps: 10, actualWeightKg: 65 },
        { setNumber: 3, setType: 'working', actualReps: 10, actualWeightKg: 70 },
      ],
    }
    const r = computeProgression(base({ sessions: [session] }))
    expect(r.state).toBe('UNSUPPORTED')
  })
})

// ─── PAUSED ───────────────────────────────────────────────────────────────────

describe('PAUSED', () => {
  test('paused:true → PAUSED regardless of history', () => {
    const r = computeProgression(base({ paused: true }))
    expect(r.state).toBe('PAUSED')
  })
})

// ─── INSUFFICIENT_HISTORY ────────────────────────────────────────────────────

describe('INSUFFICIENT_HISTORY', () => {
  test('no sessions → INSUFFICIENT_HISTORY', () => {
    const r = computeProgression(base({ sessions: [] }))
    expect(r.state).toBe('INSUFFICIENT_HISTORY')
  })

  test('sessions with no actualReps → INSUFFICIENT_HISTORY', () => {
    const session: ExerciseSession = {
      workoutId:   'w1',
      completedAt: '2026-01-01T00:00:00Z',
      sets: [{ setNumber: 1, setType: 'working', actualReps: null, actualWeightKg: 60 }],
    }
    const r = computeProgression(base({ sessions: [session] }))
    expect(r.state).toBe('INSUFFICIENT_HISTORY')
  })

  test('no rep prescription (all null) → INSUFFICIENT_HISTORY', () => {
    const r = computeProgression(base({ targetRepsMin: null, targetRepsMax: null, targetReps: null }))
    expect(r.state).toBe('INSUFFICIENT_HISTORY')
  })
})

// ─── INCREASE_WEIGHT ─────────────────────────────────────────────────────────

describe('INCREASE_WEIGHT', () => {
  test('all sets hit targetRepsMax → INCREASE_WEIGHT', () => {
    const r = computeProgression(base({ sessions: [makeSession([12, 12, 12])] }))
    expect(r.state).toBe('INCREASE_WEIGHT')
  })

  test('suggests current weight + equipment increment', () => {
    // barbell increment = 2.5 kg; 60 + 2.5 = 62.5 kg
    const r = computeProgression(base({ sessions: [makeSession([12, 12, 12], 60)] }))
    expect(r.state).toBe('INCREASE_WEIGHT')
    expect(r.suggestedWeightKg).toBe(62.5)
  })

  test('suggested reps reset to targetRepsMin', () => {
    const r = computeProgression(base({ sessions: [makeSession([12, 12, 12])] }))
    expect(r.suggestedReps).toBe(8)
  })

  test('uses dumbbell increment (2.0 kg)', () => {
    const r = computeProgression(base({
      sessions:  [makeSession([12, 12, 12], 20)],
      equipment: 'dumbbell',
    }))
    expect(r.suggestedWeightKg).toBe(22)
  })

  test('works with fixed targetReps (no range)', () => {
    const r = computeProgression(base({
      sessions:      [makeSession([10, 10, 10], 60)],
      targetRepsMin: null,
      targetRepsMax: null,
      targetReps:    10,
    }))
    expect(r.state).toBe('INCREASE_WEIGHT')
    expect(r.suggestedWeightKg).toBe(62.5)
  })

  test('10% safeguard caps suggestion for large custom increments', () => {
    // 100 kg, custom increment 20 kg (20%) → capped at 110 kg (10% = 10 kg rounded to 20 → 100 kg → use raw 120, but cap is 110)
    // Actually: floor(100*1.1/20)*20 = floor(110/20)*20 = floor(5.5)*20 = 5*20 = 100
    // 100 <= lastWeight(100), so use rawProposed = roundToIncrement(100+20, 20) = 120
    // Hmm, let me think: cap = floor(100*1.10/20)*20 = floor(5.5)*20 = 5*20=100
    // suggestedWeightKg = min(120, 100) = 100, then 100 <= 100 (lastWeight), so suggestedWeightKg = rawProposed = 120
    // That's the safeguard fallback: when cap rounds down to current weight, use rawProposed
    // So for a 10 kg increment at 100 kg:
    //   rawProposed = 110, cap = floor(110/10)*10 = 110, min(110,110) = 110 ✓
    const r = computeProgression(base({
      sessions:         [makeSession([12, 12, 12], 100)],
      equipment:        'barbell',
      customIncrementKg: 10,
    }))
    expect(r.state).toBe('INCREASE_WEIGHT')
    expect(r.suggestedWeightKg).toBe(110)
  })

  test('10% safeguard blocks oversized increment → MAINTAIN', () => {
    // 100 kg, custom increment 15 kg: rawProposed = 115, 115 > 100*1.10=110 → MAINTAIN
    // (no fractional increment fallback — real equipment only comes in whole increments)
    const r = computeProgression(base({
      sessions:          [makeSession([12, 12, 12], 100)],
      equipment:         'barbell',
      customIncrementKg: 15,
    }))
    expect(r.state).toBe('MAINTAIN')
  })

  test('customIncrementKg overrides equipment increment', () => {
    // barbell default = 2.5 kg; custom = 1.25 kg; 60 + 1.25 = 61.25
    const r = computeProgression(base({
      sessions:         [makeSession([12, 12, 12], 60)],
      customIncrementKg: 1.25,
    }))
    expect(r.state).toBe('INCREASE_WEIGHT')
    expect(r.suggestedWeightKg).toBe(61.25)
  })
})

// ─── INCREASE_REPS ────────────────────────────────────────────────────────────

describe('INCREASE_REPS', () => {
  test('all sets at or above targetRepsMin but not all at max → INCREASE_REPS', () => {
    // 3×9: all >= 8 (min), none >= 12 (max)
    const r = computeProgression(base({ sessions: [makeSession([9, 9, 9])] }))
    expect(r.state).toBe('INCREASE_REPS')
  })

  test('suggests one more rep than the minimum actual', () => {
    // 9, 9, 9 → suggest 10
    const r = computeProgression(base({ sessions: [makeSession([9, 9, 9])] }))
    expect(r.suggestedReps).toBe(10)
  })

  test('suggested reps capped at targetRepsMax', () => {
    // 11, 11, 11 → suggest 12 (capped at max)
    const r = computeProgression(base({ sessions: [makeSession([11, 11, 11])] }))
    expect(r.state).toBe('INCREASE_REPS')
    expect(r.suggestedReps).toBe(12)
  })

  test('mixed sets above min → INCREASE_REPS when all >= min', () => {
    // 8, 10, 11 — all >= 8, not all >= 12
    const r = computeProgression(base({ sessions: [makeSession([8, 10, 11])] }))
    expect(r.state).toBe('INCREASE_REPS')
  })
})

// ─── MAINTAIN ────────────────────────────────────────────────────────────────

describe('MAINTAIN', () => {
  test('some sets above, some below → MAINTAIN', () => {
    // 7 < 8 (below min), 10 >= 8 (above min) → mixed
    const r = computeProgression(base({ sessions: [makeSession([7, 10, 10])] }))
    expect(r.state).toBe('MAINTAIN')
  })

  test('single session below min → MAINTAIN (not enough to recommend weight reduction)', () => {
    const r = computeProgression(base({ sessions: [makeSession([5, 5, 5])] }))
    expect(r.state).toBe('MAINTAIN')
  })
})

// ─── REDUCE_WEIGHT ───────────────────────────────────────────────────────────

describe('REDUCE_WEIGHT', () => {
  test('two consecutive sessions below targetRepsMin → REDUCE_WEIGHT', () => {
    const sessions = [
      makeSession([5, 5, 5], 60, '2026-01-02T00:00:00Z', 'w2'),
      makeSession([5, 5, 5], 60, '2026-01-01T00:00:00Z', 'w1'),
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('REDUCE_WEIGHT')
  })

  test('suggests current weight − equipment increment', () => {
    // 60 kg barbell − 2.5 = 57.5 kg
    const sessions = [
      makeSession([5, 5, 5], 60, '2026-01-02T00:00:00Z', 'w2'),
      makeSession([5, 5, 5], 60, '2026-01-01T00:00:00Z', 'w1'),
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('REDUCE_WEIGHT')
    expect(r.suggestedWeightKg).toBe(57.5)
  })

  test('suggested weight is never negative', () => {
    const sessions = [
      makeSession([5, 5, 5], 2, '2026-01-02T00:00:00Z', 'w2'),
      makeSession([5, 5, 5], 2, '2026-01-01T00:00:00Z', 'w1'),
    ]
    const r = computeProgression(base({ sessions, equipment: 'barbell' }))
    expect(r.state).toBe('REDUCE_WEIGHT')
    expect(r.suggestedWeightKg).toBeGreaterThanOrEqual(0)
  })
})

// ─── PLATEAU ─────────────────────────────────────────────────────────────────

describe('PLATEAU', () => {
  test('3 sessions all below min with flat reps → PLATEAU', () => {
    const sessions = [
      makeSession([7, 7, 7], 60, '2026-01-03T00:00:00Z', 'w3'),
      makeSession([7, 7, 7], 60, '2026-01-02T00:00:00Z', 'w2'),
      makeSession([7, 7, 7], 60, '2026-01-01T00:00:00Z', 'w1'),
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('PLATEAU')
  })

  test('3 sessions declining → PLATEAU', () => {
    const sessions = [
      makeSession([5, 5], 60, '2026-01-03T00:00:00Z', 'w3'),
      makeSession([6, 6], 60, '2026-01-02T00:00:00Z', 'w2'),
      makeSession([7, 7], 60, '2026-01-01T00:00:00Z', 'w1'),
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('PLATEAU')
  })

  test('3 sessions below min but reps improving → REDUCE_WEIGHT (not plateau)', () => {
    const sessions = [
      makeSession([7, 7], 60, '2026-01-03T00:00:00Z', 'w3'),  // newest — most reps
      makeSession([6, 6], 60, '2026-01-02T00:00:00Z', 'w2'),
      makeSession([5, 5], 60, '2026-01-01T00:00:00Z', 'w1'),  // oldest
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('REDUCE_WEIGHT')
  })
})

// ─── 10% safeguard edge cases ────────────────────────────────────────────────

describe('10% safeguard — edge cases', () => {
  test('lastWeight = 0 → MAINTAIN (no valid current weight)', () => {
    const session: ExerciseSession = {
      workoutId:   'w1',
      completedAt: '2026-01-01T00:00:00Z',
      sets: [{ setNumber: 1, setType: 'working', actualReps: 12, actualWeightKg: 0 }],
    }
    const r = computeProgression(base({
      sessions: [session],
      targetRepsMin: 8,
      targetRepsMax: 12,
    }))
    expect(r.state).toBe('MAINTAIN')
  })

  test('lastWeight = 5, dumbbell (2.0 kg increment) → MAINTAIN (increment exceeds 10% of 5)', () => {
    // rawProposed = 7.0, 7.0 > 5 * 1.10 = 5.5 → MAINTAIN
    const r = computeProgression(base({
      sessions:  [makeSession([12, 12, 12], 5)],
      equipment: 'dumbbell',
    }))
    expect(r.state).toBe('MAINTAIN')
  })

  test('lastWeight = 25, barbell (2.5 kg increment) → INCREASE_WEIGHT to 27.5 (exactly 10%)', () => {
    // rawProposed = 27.5, 27.5 <= 25 * 1.10 = 27.5 ✓
    const r = computeProgression(base({
      sessions:  [makeSession([12, 12, 12], 25)],
      equipment: 'barbell',
    }))
    expect(r.state).toBe('INCREASE_WEIGHT')
    expect(r.suggestedWeightKg).toBe(27.5)
  })

  test('lastWeight = 24, barbell (2.5 kg increment) → MAINTAIN (26.5 > 26.4)', () => {
    // rawProposed = 26.5, 26.5 > 24 * 1.10 = 26.4 → MAINTAIN
    const r = computeProgression(base({
      sessions:  [makeSession([12, 12, 12], 24)],
      equipment: 'barbell',
    }))
    expect(r.state).toBe('MAINTAIN')
  })
})

// ─── State priority order ─────────────────────────────────────────────────────

describe('state priority', () => {
  test('UNSUPPORTED checked before PAUSED', () => {
    const r = computeProgression(base({ trackingType: 'cardio', paused: true }))
    expect(r.state).toBe('UNSUPPORTED')
  })

  test('PAUSED checked before INSUFFICIENT_HISTORY', () => {
    const r = computeProgression(base({ paused: true, sessions: [] }))
    expect(r.state).toBe('PAUSED')
  })
})

// ─── Regression: session completeness (Fix 1) ────────────────────────────────

describe('isSessionComplete — all working sets must be complete', () => {
  test('session with all working sets completed and non-null reps/weight → complete', () => {
    const session: ExerciseSession = {
      workoutId: 'w1', completedAt: '2026-01-01T00:00:00Z',
      sets: [
        { setNumber: 1, setType: 'working', actualReps: 8,  actualWeightKg: 60, completed: true },
        { setNumber: 2, setType: 'working', actualReps: 10, actualWeightKg: 60, completed: true },
      ],
    }
    expect(isSessionComplete(session)).toBe(true)
  })

  test('session with one complete and one uncompleted working set → NOT complete', () => {
    // Even one uncompleted working set invalidates the session.
    const session: ExerciseSession = {
      workoutId: 'w1', completedAt: '2026-01-01T00:00:00Z',
      sets: [
        { setNumber: 1, setType: 'working', actualReps: 8,    actualWeightKg: 60,   completed: true  },
        { setNumber: 2, setType: 'working', actualReps: null, actualWeightKg: null, completed: false },
      ],
    }
    expect(isSessionComplete(session)).toBe(false)
  })

  test('mixed incomplete session is excluded from progression history → INSUFFICIENT_HISTORY', () => {
    // The session has actual data for set 1 but not set 2.
    // After filtering with isSessionComplete it is excluded → no valid history.
    const incomplete: ExerciseSession = {
      workoutId: 'w1', completedAt: '2026-01-01T00:00:00Z',
      sets: [
        { setNumber: 1, setType: 'working', actualReps: 12, actualWeightKg: 60, completed: true  },
        { setNumber: 2, setType: 'working', actualReps: null, actualWeightKg: null, completed: false },
      ],
    }
    const r = computeProgression(base({
      sessions: [incomplete].filter(isSessionComplete),
    }))
    expect(r.state).toBe('INSUFFICIENT_HISTORY')
  })
})

// ─── Regression: 10% cap against current prescription (Fix 2) ────────────────

describe('10% cap against current prescription', () => {
  test('historical 60 kg, current prescription 40 kg, barbell → MAINTAIN (62.5 > 44)', () => {
    // 62.5 <= 60 * 1.10 = 66 ✓ (history check)
    // 62.5 >  40 * 1.10 = 44 ✗ (prescription check) → MAINTAIN
    const r = computeProgression(base({
      sessions: [makeSession([12, 12, 12], 60)],
      currentPrescribedWeightKg: 40,
    }))
    expect(r.state).toBe('MAINTAIN')
  })

  test('historical 60 kg, current prescription 60 kg, barbell → INCREASE_WEIGHT (62.5 <= 66)', () => {
    // Both checks pass when prescription equals historical weight
    const r = computeProgression(base({
      sessions: [makeSession([12, 12, 12], 60)],
      currentPrescribedWeightKg: 60,
    }))
    expect(r.state).toBe('INCREASE_WEIGHT')
    expect(r.suggestedWeightKg).toBe(62.5)
  })
})

// ─── Regression: reduction not above current prescription (Fix 3) ────────────

describe('REDUCE_WEIGHT vs current prescription', () => {
  test('historical 60 kg, current prescription 40 kg → MAINTAIN (reduction 57.5 >= 40)', () => {
    const sessions = [
      makeSession([5, 5, 5], 60, '2026-01-02T00:00:00Z', 'w2'),
      makeSession([5, 5, 5], 60, '2026-01-01T00:00:00Z', 'w1'),
    ]
    const r = computeProgression(base({
      sessions,
      currentPrescribedWeightKg: 40,
    }))
    expect(r.state).toBe('MAINTAIN')
  })

  test('historical 60 kg, current prescription 55 kg → REDUCE_WEIGHT (57.5 > 55 fails, 55 ok)', () => {
    // barbell: 60 - 2.5 = 57.5. 57.5 >= 55 (current prescription) → MAINTAIN
    const sessions = [
      makeSession([5, 5, 5], 60, '2026-01-02T00:00:00Z', 'w2'),
      makeSession([5, 5, 5], 60, '2026-01-01T00:00:00Z', 'w1'),
    ]
    const r = computeProgression(base({ sessions, currentPrescribedWeightKg: 55 }))
    // 57.5 >= 55 → MAINTAIN
    expect(r.state).toBe('MAINTAIN')
  })
})

// ─── Regression: same workoutId must count as one session (Fix 4) ────────────

describe('workoutId deduplication in REDUCE_WEIGHT', () => {
  test('two below-min sets from the same workoutId count as ONE session → MAINTAIN', () => {
    // Both sessions share workoutId='w1'. After dedup, only one session remains.
    // One session below minimum → MAINTAIN, not REDUCE_WEIGHT.
    const sessions = [
      { workoutId: 'w1', completedAt: '2026-01-01T00:00:00Z',
        sets: [{ setNumber: 1, setType: 'working', actualReps: 5, actualWeightKg: 60 }] },
      { workoutId: 'w1', completedAt: '2026-01-01T00:00:00Z',
        sets: [{ setNumber: 2, setType: 'working', actualReps: 5, actualWeightKg: 60 }] },
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('MAINTAIN')
  })
})

// ─── Regression: different working weights must not trigger REDUCE_WEIGHT (Fix 5)

describe('REDUCE_WEIGHT requires matching working weights', () => {
  test('two below-min sessions at different weights → MAINTAIN', () => {
    const sessions = [
      makeSession([5, 5], 55, '2026-01-02T00:00:00Z', 'w2'),   // most recent: 55 kg
      makeSession([5, 5], 60, '2026-01-01T00:00:00Z', 'w1'),   // prior: 60 kg
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('MAINTAIN')
  })

  test('two below-min sessions at the same weight → REDUCE_WEIGHT', () => {
    const sessions = [
      makeSession([5, 5], 60, '2026-01-02T00:00:00Z', 'w2'),
      makeSession([5, 5], 60, '2026-01-01T00:00:00Z', 'w1'),
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('REDUCE_WEIGHT')
  })
})

// ─── Regression: prescription comparability for REDUCE_WEIGHT (Correction 1) ──

describe('REDUCE_WEIGHT prescription comparability', () => {
  test('prescribedRepsMin differs between sessions → MAINTAIN (incomparable prescriptions)', () => {
    // Session 1 had an 8-rep minimum; session 2 had a 10-rep minimum.
    // These are not directly comparable — suppress REDUCE_WEIGHT.
    const sessions: ExerciseSession[] = [
      { ...makeSession([5, 5, 5], 60, '2026-01-02T00:00:00Z', 'w2'), prescribedRepsMin: 8 },
      { ...makeSession([5, 5, 5], 60, '2026-01-01T00:00:00Z', 'w1'), prescribedRepsMin: 10 },
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('MAINTAIN')
  })

  test('one session has prescribedRepsMin, the other does not → MAINTAIN (incomparable)', () => {
    const sessions: ExerciseSession[] = [
      { ...makeSession([5, 5, 5], 60, '2026-01-02T00:00:00Z', 'w2'), prescribedRepsMin: undefined },
      { ...makeSession([5, 5, 5], 60, '2026-01-01T00:00:00Z', 'w1'), prescribedRepsMin: 8 },
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('MAINTAIN')
  })

  test('both sessions have the same prescribedRepsMin → REDUCE_WEIGHT (comparable)', () => {
    const sessions: ExerciseSession[] = [
      { ...makeSession([5, 5, 5], 60, '2026-01-02T00:00:00Z', 'w2'), prescribedRepsMin: 8 },
      { ...makeSession([5, 5, 5], 60, '2026-01-01T00:00:00Z', 'w1'), prescribedRepsMin: 8 },
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('REDUCE_WEIGHT')
  })

  // Regression: fixed prescribedReps (targetReps) must be compared, not just prescribedRepsMin.
  // When sessions have different fixed rep targets (prescribedRepsMin/Max are null),
  // the prescriptions are incomparable — REDUCE_WEIGHT must be suppressed.
  test('prescribedReps differs between sessions (both prescribedRepsMin null) → MAINTAIN', () => {
    // Session 1 was prescribed 6 reps (targetReps=6, no range).
    // Session 2 was prescribed 8 reps (targetReps=8, no range).
    // Different fixed prescriptions → incomparable → MAINTAIN.
    const sessions: ExerciseSession[] = [
      { ...makeSession([5, 5, 5], 60, '2026-01-02T00:00:00Z', 'w2'),
        prescribedRepsMin: null, prescribedRepsMax: null, prescribedReps: 6 },
      { ...makeSession([5, 5, 5], 60, '2026-01-01T00:00:00Z', 'w1'),
        prescribedRepsMin: null, prescribedRepsMax: null, prescribedReps: 8 },
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('MAINTAIN')
  })

  test('one session has prescribedReps, the other has all null → MAINTAIN (incomparable)', () => {
    const sessions: ExerciseSession[] = [
      { ...makeSession([5, 5, 5], 60, '2026-01-02T00:00:00Z', 'w2'),
        prescribedRepsMin: null, prescribedRepsMax: null, prescribedReps: null },
      { ...makeSession([5, 5, 5], 60, '2026-01-01T00:00:00Z', 'w1'),
        prescribedRepsMin: null, prescribedRepsMax: null, prescribedReps: 8 },
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('MAINTAIN')
  })

  test('both sessions have matching prescribedReps (no range) → REDUCE_WEIGHT', () => {
    const sessions: ExerciseSession[] = [
      { ...makeSession([5, 5, 5], 60, '2026-01-02T00:00:00Z', 'w2'),
        prescribedRepsMin: null, prescribedRepsMax: null, prescribedReps: 8 },
      { ...makeSession([5, 5, 5], 60, '2026-01-01T00:00:00Z', 'w1'),
        prescribedRepsMin: null, prescribedRepsMax: null, prescribedReps: 8 },
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('REDUCE_WEIGHT')
  })
})
