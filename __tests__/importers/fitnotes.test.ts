import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { parse } from '../../lib/importers/fitnotes'

const csvPath = join(__dirname, 'fixtures/fitnotes-sample.csv')
const csvText = readFileSync(csvPath, 'utf8')
const opts = { weightUnit: 'kg' as const, timezone: 'UTC' }

describe('fitnotes parser', () => {
  it('parses 3 workouts (one per date)', () => {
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

  it('derives workout title from category', () => {
    const { workouts } = parse(csvText, opts)
    const jan1 = workouts.find(w => w.startedAt.getUTCMonth() === 0 && w.startedAt.getUTCDate() === 1)!
    // Categories on Jan 1: Chest, Shoulders → "Chest & Shoulders Day"
    expect(jan1.title).toMatch(/day/i)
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

  it('weight is always treated as kg', () => {
    const { workouts } = parse(csvText, opts)
    const jan1 = workouts.find(w => w.startedAt.getUTCDate() === 1)!
    const bench = jan1.exercises.find(e => e.sourceName === 'Bench Press')!
    expect(bench.sets[0].weightKg).toBe(100)
  })

  it('weight treated as kg even when weightUnit=lbs option passed', () => {
    const { workouts } = parse(csvText, { weightUnit: 'lbs', timezone: 'UTC' })
    const jan1 = workouts.find(w => w.startedAt.getUTCDate() === 1)!
    const bench = jan1.exercises.find(e => e.sourceName === 'Bench Press')!
    expect(bench.sets[0].weightKg).toBe(100)
  })

  it('converts distance from km to meters', () => {
    const { workouts } = parse(csvText, opts)
    const jan5 = workouts.find(w => w.startedAt.getUTCDate() === 5)!
    const running = jan5.exercises.find(e => e.sourceName === 'Running')!
    expect(running.sets[0].distanceM).toBe(5000)
  })

  it('set order increments within each exercise', () => {
    const { workouts } = parse(csvText, opts)
    for (const w of workouts) {
      for (const ex of w.exercises) {
        ex.sets.forEach((s, i) => expect(s.order).toBe(i + 1))
      }
    }
  })

  it('generates unique sourceIds', () => {
    const { workouts } = parse(csvText, opts)
    const ids = workouts.map(w => w.sourceId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('rejects non-FitNotes CSVs with a format error', () => {
    const bad = 'Workout Date,Exercise\n2025-01-01,Squat'
    const { errors } = parse(bad, opts)
    expect(errors.length).toBeGreaterThan(0)
    expect(errors[0]).toMatch(/fitnotes/i)
  })

  it('handles empty file', () => {
    const { errors } = parse('', opts)
    expect(errors.length).toBeGreaterThan(0)
  })

  it('stores set notes from Comment column', () => {
    const { workouts } = parse(csvText, opts)
    const jan3 = workouts.find(w => w.startedAt.getUTCDate() === 3)!
    const row = jan3.exercises.find(e => e.sourceName === 'Barbell Row')!
    expect(row.sets[0].notes).toBe('Good session')
    expect(row.sets[1].notes).toBeNull()
  })
})
