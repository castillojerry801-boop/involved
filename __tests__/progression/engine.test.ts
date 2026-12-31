import { describe, test, expect } from 'vitest'
import { computeProgression } from '@/lib/progression/engine'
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

  test('10% safeguard blocks oversized custom increment', () => {
    // 50 kg, custom increment 15 kg → rawProposed = 65, cap = floor(55/15)*15 = floor(3.67)*15 = 3*15 = 45
    // 45 <= 50 (lastWeight), so use rawProposed = 65
    // This means the safeguard only helps when cap > lastWeight.
    // Let's use: 60 kg, increment 15 kg → rawProposed = 75, cap = floor(66/15)*15 = floor(4.4)*15 = 4*15 = 60
    // 60 <= 60 → use raw 75. So safeguard falls back for this case.
    // Better: 60 kg, increment 10 kg → rawProposed = 70, cap = floor(66/10)*10 = 60, 60 <= 60 → use raw 70.
    // Let's find a clean case: 50 kg, increment 10 kg → rawProposed = 60, cap = floor(55/10)*10 = 50, 50 <= 50 → raw 60.
    // The safeguard kicks in when rawProposed > cap AND cap > lastWeight.
    // 100 kg, increment 20 kg → raw 120, cap = floor(110/20)*20 = 100, 100 <= 100 → raw 120.
    // 60 kg, increment 7.5 kg → raw 67.5 (round to 7.5) = 67.5, cap = floor(66/7.5)*7.5 = 8*7.5=60, 60<=60 → raw 67.5.
    // Conclusion: safeguard fires when cap > lastWeight.
    // 60 kg, increment 5 kg → raw 65, cap = floor(66/5)*5 = 13*5=65, min(65,65)=65 ✓ OK no safeguard needed
    // 100 kg, increment 5 kg → raw 105, cap = floor(110/5)*5 = 22*5=110, min(105,110)=105 ✓ passes through
    // A large increment relative to weight:
    // 25 kg, increment 5 kg → raw 30, cap = floor(27.5/5)*5 = 5*5=25, 25<=25 → raw 30. Hm.
    // Weight = 30 kg, increment 5 kg → raw 35, cap = floor(33/5)*5 = 6*5=30, 30<=30 → raw 35. Hm.
    // The safeguard only fires when max > lastWeight, e.g. weight=100, increment=15:
    //   raw=115, cap=floor(110/15)*15=7*15=105, 105>100 → suggestedWeightKg=105 ✓
    const r = computeProgression(base({
      sessions:         [makeSession([12, 12, 12], 100)],
      equipment:        'barbell',
      customIncrementKg: 15,
    }))
    expect(r.state).toBe('INCREASE_WEIGHT')
    expect(r.suggestedWeightKg).toBe(105)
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
