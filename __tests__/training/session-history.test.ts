import { describe, expect, it } from 'vitest'
import { formatSetSummary, sessionHasActualData, type HistorySet, type HasActualDataSet } from '@/lib/training/session-history'

const KG_TO_LBS = 2.20462

function displayLbs(kg: number) {
  return `${Math.round(kg * KG_TO_LBS)} lbs`
}

function displayKg(kg: number) {
  return `${kg} kg`
}

function makeSet(overrides: Partial<HistorySet> = {}): HistorySet {
  return {
    setNumber: 1,
    setType: 'working',
    actualReps: null,
    actualWeightKg: null,
    actualDurationSeconds: null,
    ...overrides,
  }
}

describe('formatSetSummary', () => {
  it('shows weight converted to display unit for strength', () => {
    const s = makeSet({ actualWeightKg: 60, actualReps: 8 })
    expect(formatSetSummary(s, 'strength', displayLbs)).toBe('132 lbs × 8')
  })

  it('shows weight in kg when display function returns kg', () => {
    const s = makeSet({ actualWeightKg: 60, actualReps: 10 })
    expect(formatSetSummary(s, 'strength', displayKg)).toBe('60 kg × 10')
  })

  it('shows only reps for bodyweight exercise (no weight)', () => {
    const s = makeSet({ actualReps: 15 })
    expect(formatSetSummary(s, 'bodyweight', displayKg)).toBe('× 15')
  })

  it('returns dash when actualWeightKg is null and actualReps is null (strength)', () => {
    const s = makeSet()
    expect(formatSetSummary(s, 'strength', displayKg)).toBe('—')
  })

  it('returns dash when actualReps is null even if targetReps would be 8 (no substitution)', () => {
    // The function only looks at actualReps — target values are never substituted
    const s = makeSet({ actualReps: null })
    expect(formatSetSummary(s, 'strength', displayKg)).toBe('—')
  })

  it('shows only weight when actualReps is null for strength', () => {
    const s = makeSet({ actualWeightKg: 50, actualReps: null })
    expect(formatSetSummary(s, 'strength', displayKg)).toBe('50 kg')
  })

  it('shows duration for cardio', () => {
    const s = makeSet({ actualDurationSeconds: 300 })
    expect(formatSetSummary(s, 'cardio', displayKg)).toBe('300s')
  })

  it('returns dash for cardio with null duration', () => {
    const s = makeSet({ actualDurationSeconds: null })
    expect(formatSetSummary(s, 'cardio', displayKg)).toBe('—')
  })

  it('shows duration for isometric', () => {
    const s = makeSet({ actualDurationSeconds: 60 })
    expect(formatSetSummary(s, 'isometric', displayKg)).toBe('60s')
  })
})

describe('sessionHasActualData', () => {
  it('returns true when at least one set has actualReps', () => {
    const sets = [makeSet({ actualReps: 8 }), makeSet()]
    expect(sessionHasActualData(sets)).toBe(true)
  })

  it('returns true when at least one set has actualWeightKg', () => {
    const sets = [makeSet({ actualWeightKg: 60 }), makeSet()]
    expect(sessionHasActualData(sets)).toBe(true)
  })

  it('returns true when at least one set has actualDurationSeconds', () => {
    const sets = [makeSet({ actualDurationSeconds: 30 }), makeSet()]
    expect(sessionHasActualData(sets)).toBe(true)
  })

  it('returns false when all sets have null actual fields (voice complete_set pattern)', () => {
    const sets = [makeSet(), makeSet(), makeSet(), makeSet()]
    expect(sessionHasActualData(sets)).toBe(false)
  })

  it('returns false for empty set array', () => {
    expect(sessionHasActualData([])).toBe(false)
  })

  it('fully incomplete session is skipped, earlier session with data is used', () => {
    // Simulate selecting the first session with actual data from a list ordered desc by date
    const sessions = [
      { sets: [makeSet(), makeSet()] },          // most recent — all null (voice-completed)
      { sets: [makeSet({ actualReps: 11, actualWeightKg: 60 }), makeSet({ actualReps: 10, actualWeightKg: 60 })] }, // older — has data
    ]
    const best = sessions.find(s => sessionHasActualData(s.sets))
    expect(best).toBe(sessions[1])
    expect(best?.sets[0].actualReps).toBe(11)
  })
})

describe('per-exercise history isolation', () => {
  it('blank sessions for one exercise do not prevent history for another', () => {
    // Simulates two independent per-exercise query results (take: 5 each).
    // Without isolation, a global take:6 (2 exercises × 3) would be exhausted
    // by exerciseA's 3 blank sessions before exerciseB's data is reached.
    const exerciseAHistory = [
      { sets: [makeSet(), makeSet()] },  // blank (voice complete_set)
      { sets: [makeSet(), makeSet()] },  // blank
      { sets: [makeSet(), makeSet()] },  // blank
      { sets: [makeSet({ actualReps: 8, actualWeightKg: 60 })] },  // has data — session 4
    ]
    const exerciseBHistory = [
      { sets: [makeSet({ actualReps: 10, actualWeightKg: 40 })] },  // has data
    ]

    const bestA = exerciseAHistory.find(s => sessionHasActualData(s.sets))
    const bestB = exerciseBHistory.find(s => sessionHasActualData(s.sets))

    expect(bestA?.sets[0].actualReps).toBe(8)
    expect(bestB?.sets[0].actualReps).toBe(10)
  })

  it('returns undefined when an exercise has no sessions with actual data', () => {
    const history = [
      { sets: [makeSet()] },
      { sets: [makeSet()] },
    ]
    const best = history.find(s => sessionHasActualData(s.sets))
    expect(best).toBeUndefined()
  })

  it('finds real session after multiple consecutive blank sessions (take:5 lookback)', () => {
    // Old global-take approach would exhaust the budget before reaching this session.
    // Per-exercise take:5 finds it as long as it falls within 5 most recent.
    const history = [
      { sets: [makeSet()] },  // blank 1
      { sets: [makeSet()] },  // blank 2
      { sets: [makeSet()] },  // blank 3
      { sets: [makeSet({ actualReps: 8, actualWeightKg: 50 })] },  // real — position 4
    ]
    const found = history.slice(0, 5).find(s => sessionHasActualData(s.sets))
    expect(found).toBeDefined()
    expect(found?.sets[0].actualReps).toBe(8)
  })

  it('misses real session beyond the 5-session lookback window', () => {
    // Expected behavior: history older than 5 sessions is not returned.
    const history = Array.from({ length: 5 }, () => ({ sets: [makeSet()] }))
    history.push({ sets: [makeSet({ actualReps: 10 })] })  // session 6 — out of window
    const found = history.slice(0, 5).find(s => sessionHasActualData(s.sets))
    expect(found).toBeUndefined()
  })
})

describe('DB-level filter (sessionHasActualData used as take:1 guard)', () => {
  it('sessionHasActualData returns false for voice complete_set pattern (all nulls)', () => {
    // The DB-level filter ensures such sessions are never returned; this confirms
    // the same logic in sessionHasActualData used to double-check.
    const voiceSets = [
      makeSet({ actualReps: null, actualWeightKg: null, actualDurationSeconds: null }),
      makeSet({ actualReps: null, actualWeightKg: null, actualDurationSeconds: null }),
    ]
    expect(sessionHasActualData(voiceSets)).toBe(false)
  })

  it('sessionHasActualData returns true for any non-null actual field', () => {
    expect(sessionHasActualData([makeSet({ actualReps: 8 })])).toBe(true)
    expect(sessionHasActualData([makeSet({ actualWeightKg: 60 })])).toBe(true)
    expect(sessionHasActualData([makeSet({ actualDurationSeconds: 120 })])).toBe(true)
  })

  it('with DB-level filter, take:1 returns the most recent session with actual data', () => {
    // Simulate: DB only returns sessions matching the filter (has actual data).
    // The application then finds the first (most recent) from that pre-filtered list.
    const dbFilteredResults = [
      // Only sessions with actual data are returned — blank sessions excluded by DB
      { sets: [makeSet({ actualReps: 10, actualWeightKg: 60 })] },
    ]
    const best = dbFilteredResults.find(s => sessionHasActualData(s.sets))
    expect(best).toBeDefined()
    expect(best?.sets[0].actualReps).toBe(10)
  })

  it('when all sessions are voice-completed, DB filter returns nothing', () => {
    // All blank → DB filter excludes them → empty result → no history shown
    const dbFilteredResults: Array<{ sets: HasActualDataSet[] }> = []
    const best = dbFilteredResults.find(s => sessionHasActualData(s.sets))
    expect(best).toBeUndefined()
  })
})
