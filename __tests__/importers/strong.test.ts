import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { parse } from '../../lib/importers/strong'

const csvPath = join(__dirname, 'fixtures/strong-sample.csv')
const csvText = readFileSync(csvPath, 'utf8')
const opts = { weightUnit: 'kg' as const, timezone: 'UTC' }

describe('strong parser', () => {
  it('parses 3 workouts from sample', () => {
    const { workouts, errors } = parse(csvText, opts)
    expect(errors).toHaveLength(0)
    expect(workouts).toHaveLength(3)
  })

  it('workouts are sorted chronologically', () => {
    const { workouts } = parse(csvText, opts)
    for (let i = 1; i < workouts.length; i++) {
      expect(workouts[i].startedAt.getTime()).toBeGreaterThanOrEqual(workouts[i - 1].startedAt.getTime())
    }
  })

  it('keeps weight as-is when weightUnit=kg (no conversion)', () => {
    // When user declares their Strong export uses kg, the raw value is stored unchanged
    const { workouts } = parse(csvText, opts)
    const pushDay = workouts.find(w => w.title === 'Push Day')!
    const bench = pushDay.exercises.find(e => e.sourceName === 'Bench Press (Barbell)')!
    expect(bench.sets[0].weightKg).toBe(220)
  })

  it('converts weight from lbs to kg when weightUnit=lbs', () => {
    const { workouts } = parse(csvText, { weightUnit: 'lbs', timezone: 'UTC' })
    const pushDay = workouts.find(w => w.title === 'Push Day')!
    const bench = pushDay.exercises.find(e => e.sourceName === 'Bench Press (Barbell)')!
    // 220 lbs → ~99.79 kg
    expect(bench.sets[0].weightKg).toBeCloseTo(99.79, 0)
  })

  it('all sets are working type', () => {
    const { workouts } = parse(csvText, opts)
    for (const w of workouts) {
      for (const ex of w.exercises) {
        for (const s of ex.sets) {
          expect(s.setType).toBe('working')
        }
      }
    }
  })

  it('parses duration (Seconds column)', () => {
    const { workouts } = parse(csvText, opts)
    const cardio = workouts.find(w => w.title === 'Cardio')!
    const treadmill = cardio.exercises.find(e => e.sourceName === 'Treadmill')!
    expect(treadmill.sets[0].durationSecs).toBe(1800)
  })

  it('generates unique sourceIds', () => {
    const { workouts } = parse(csvText, opts)
    const ids = workouts.map(w => w.sourceId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('rejects non-Strong CSVs with a format error', () => {
    const bad = 'Workout Date,Exercise\n2025-01-01,Squat'
    const { errors } = parse(bad, opts)
    expect(errors.length).toBeGreaterThan(0)
    expect(errors[0]).toMatch(/strong/i)
  })

  it('parses RPE values', () => {
    const { workouts } = parse(csvText, opts)
    const pushDay = workouts.find(w => w.title === 'Push Day')!
    const bench = pushDay.exercises.find(e => e.sourceName === 'Bench Press (Barbell)')!
    expect(bench.sets[0].rpe).toBe(8)
  })

  it('handles empty file', () => {
    const { errors } = parse('', opts)
    expect(errors.length).toBeGreaterThan(0)
  })

  // Blocker 2: sourceId must use raw CSV timestamp, not just YYYY-MM-DD
  it('assigns distinct sourceIds to two workouts starting at different times on the same day', () => {
    const sameDayCsv = [
      'Date,Workout Name,Exercise Name,Set Order,Weight,Reps,RPE,Notes,Workout Notes,Distance,Seconds',
      '2025-01-10 08:00:00,Morning Session,Bench Press (Barbell),1,100,8,,,,,',
      '2025-01-10 12:00:00,Afternoon Session,Squat (Barbell),1,140,5,,,,,',
    ].join('\n')
    const { workouts, errors } = parse(sameDayCsv, opts)
    expect(errors).toHaveLength(0)
    expect(workouts).toHaveLength(2)
    expect(workouts[0].sourceId).not.toBe(workouts[1].sourceId)
  })

  it('assigns the same sourceId on re-import of the same session (stable identity)', () => {
    const csv = [
      'Date,Workout Name,Exercise Name,Set Order,Weight,Reps,RPE,Notes,Workout Notes,Distance,Seconds',
      '2025-01-10 08:00:00,Morning Session,Bench Press (Barbell),1,100,8,,,,,',
    ].join('\n')
    const { workouts: first } = parse(csv, opts)
    const { workouts: second } = parse(csv, opts)
    expect(first[0].sourceId).toBe(second[0].sourceId)
  })

  it('stores the exact CSV timestamp string in rawSourceTimestamp', () => {
    const csv = [
      'Date,Workout Name,Exercise Name,Set Order,Weight,Reps,RPE,Notes,Workout Notes,Distance,Seconds',
      '2025-01-10 08:30:45,Push Day,Bench Press (Barbell),1,100,8,,,,,',
    ].join('\n')
    const { workouts } = parse(csv, opts)
    expect(workouts[0].rawSourceTimestamp).toBe('2025-01-10 08:30:45')
  })
})
