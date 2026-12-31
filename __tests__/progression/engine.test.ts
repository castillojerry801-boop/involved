import { describe, test, expect } from 'vitest'
import { computeProgression } from '@/lib/progression/engine'
import type { ExerciseSession, ProgressionInput } from '@/lib/progression/types'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeSession(reps: number[], weightKg = 60, completedAt = '2026-01-01T00:00:00Z'): ExerciseSession {
  return {
    workoutId: 'w1',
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
})

// ─── REDUCE_WEIGHT ───────────────────────────────────────────────────────────

describe('REDUCE_WEIGHT', () => {
  test('all sets below targetRepsMin (1 session) → REDUCE_WEIGHT (not plateau yet)', () => {
    const r = computeProgression(base({ sessions: [makeSession([5, 5, 5])] }))
    expect(r.state).toBe('REDUCE_WEIGHT')
  })

  test('suggests current weight − equipment increment', () => {
    // 60 kg barbell − 2.5 = 57.5 kg
    const r = computeProgression(base({ sessions: [makeSession([5, 5, 5], 60)] }))
    expect(r.state).toBe('REDUCE_WEIGHT')
    expect(r.suggestedWeightKg).toBe(57.5)
  })

  test('suggested weight is never negative', () => {
    const r = computeProgression(base({
      sessions:  [makeSession([5, 5, 5], 2)],  // 2 kg barbell
      equipment: 'barbell',
    }))
    expect(r.state).toBe('REDUCE_WEIGHT')
    expect(r.suggestedWeightKg).toBeGreaterThanOrEqual(0)
  })

  test('two sessions below min without plateau → REDUCE_WEIGHT', () => {
    const sessions = [makeSession([5, 5, 5]), makeSession([5, 5, 5])]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('REDUCE_WEIGHT')
  })
})

// ─── PLATEAU ─────────────────────────────────────────────────────────────────

describe('PLATEAU', () => {
  test('3 sessions all below min with flat reps → PLATEAU', () => {
    const sessions = [
      makeSession([7, 7, 7]),
      makeSession([7, 7, 7]),
      makeSession([7, 7, 7]),
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('PLATEAU')
  })

  test('3 sessions declining → PLATEAU', () => {
    const sessions = [
      makeSession([5, 5]),
      makeSession([6, 6]),
      makeSession([7, 7]),
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('PLATEAU')
  })

  test('3 sessions below min but reps improving → REDUCE_WEIGHT (not plateau)', () => {
    const sessions = [
      makeSession([7, 7]),   // newest — most reps
      makeSession([6, 6]),
      makeSession([5, 5]),   // oldest — fewer reps
    ]
    const r = computeProgression(base({ sessions }))
    expect(r.state).toBe('REDUCE_WEIGHT')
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

// ─── bodyweight / assisted ───────────────────────────────────────────────────

describe('supported tracking types', () => {
  test.each(['bodyweight', 'assisted'])('%s is supported', (trackingType) => {
    const r = computeProgression(base({ trackingType, sessions: [makeSession([12, 12, 12])] }))
    expect(r.state).toBe('INCREASE_WEIGHT')
  })
})
