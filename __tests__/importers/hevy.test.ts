import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { parse } from '../../lib/importers/hevy'

const csvPath = join(__dirname, 'fixtures/hevy-sample.csv')
const csvText = readFileSync(csvPath, 'utf8')
const opts = { weightUnit: 'kg' as const, timezone: 'UTC' }

describe('hevy parser', () => {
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

  it('parses set types correctly', () => {
    const { workouts } = parse(csvText, opts)
    // Pull Day has a Drop Set and Warm Up exercise
    const pullDay = workouts.find(w => w.title === 'Pull Day')
    expect(pullDay).toBeDefined()
    const row = pullDay!.exercises.find(e => e.sourceName === 'Barbell Row')
    expect(row).toBeDefined()
    const dropSet = row!.sets.find(s => s.setType === 'drop')
    expect(dropSet).toBeDefined()
  })

  it('push day first exercise has a warm-up set', () => {
    const { workouts } = parse(csvText, opts)
    const pushDay = workouts.find(w => w.title === 'Push Day')!
    const ohp = pushDay.exercises.find(e => e.sourceName === 'Overhead Press (Barbell)')!
    expect(ohp.sets[0].setType).toBe('warmup')
  })

  it('converts lbs to kg when weightUnit=lbs', () => {
    const { workouts } = parse(csvText, { weightUnit: 'lbs', timezone: 'UTC' })
    const pushDay = workouts.find(w => w.title === 'Push Day')!
    const bench = pushDay.exercises.find(e => e.sourceName === 'Bench Press (Barbell)')!
    // 100 lbs → ~45.36 kg
    expect(bench.sets[0].weightKg).toBeCloseTo(45.36, 1)
  })

  it('keeps kg unchanged when weightUnit=kg', () => {
    const { workouts } = parse(csvText, opts)
    const pushDay = workouts.find(w => w.title === 'Push Day')!
    const bench = pushDay.exercises.find(e => e.sourceName === 'Bench Press (Barbell)')!
    expect(bench.sets[0].weightKg).toBe(100)
  })

  it('generates a 16-char hex sourceId per workout', () => {
    const { workouts } = parse(csvText, opts)
    for (const w of workouts) {
      expect(w.sourceId).toMatch(/^[0-9a-f]{16}$/)
    }
  })

  it('sourceIds are unique across workouts', () => {
    const { workouts } = parse(csvText, opts)
    const ids = workouts.map(w => w.sourceId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('rejects non-Hevy CSVs with a format error', () => {
    const bad = 'Date,Exercise\n2025-01-01,Squat'
    const { errors } = parse(bad, opts)
    expect(errors.length).toBeGreaterThan(0)
    expect(errors[0]).toMatch(/hevy/i)
  })

  it('handles empty file', () => {
    const { errors } = parse('', opts)
    expect(errors.length).toBeGreaterThan(0)
  })

  it('handles RPE values', () => {
    const { workouts } = parse(csvText, opts)
    const pushDay = workouts.find(w => w.title === 'Push Day')!
    const bench = pushDay.exercises.find(e => e.sourceName === 'Bench Press (Barbell)')!
    expect(bench.sets[0].rpe).toBe(8)
  })

  it('set order matches row order within exercise', () => {
    const { workouts } = parse(csvText, opts)
    const pushDay = workouts.find(w => w.title === 'Push Day')!
    const bench = pushDay.exercises.find(e => e.sourceName === 'Bench Press (Barbell)')!
    const orders = bench.sets.map(s => s.order)
    for (let i = 1; i < orders.length; i++) {
      expect(orders[i]).toBeGreaterThan(orders[i - 1])
    }
  })
})
