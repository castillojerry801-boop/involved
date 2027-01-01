import { describe, expect, it } from 'vitest'
import { formatSetSummary, sessionHasActualData, type HistorySet } from '@/lib/training/session-history'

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
