import { describe, it, expect, beforeEach, vi } from 'vitest'
/**
 * Regression tests for cross-cutting importer invariants.
 * These exercise all three adapters against the same logical properties.
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import { parse as parseHevy }     from '../../lib/importers/hevy'
import { parse as parseStrong }   from '../../lib/importers/strong'
import { parse as parseFitnotes } from '../../lib/importers/fitnotes'
import type { ImportedWorkout } from '../../lib/importers/types'

const opts = { weightUnit: 'kg' as const, timezone: 'UTC' }

function loadFixture(name: string) {
  return readFileSync(join(__dirname, 'fixtures', name), 'utf8')
}

const hevy     = parseHevy(loadFixture('hevy-sample.csv'), opts).workouts
const strong   = parseStrong(loadFixture('strong-sample.csv'), opts).workouts
const fitnotes = parseFitnotes(loadFixture('fitnotes-sample.csv'), opts).workouts

function checkInvariants(workouts: ImportedWorkout[], label: string) {
  describe(`[${label}] common invariants`, () => {
    it('all workouts have non-empty sourceId (16 hex chars)', () => {
      for (const w of workouts) {
        expect(w.sourceId).toMatch(/^[0-9a-f]{16}$/)
      }
    })

    it('sourceIds are unique', () => {
      const ids = workouts.map(w => w.sourceId)
      expect(new Set(ids).size).toBe(ids.length)
    })

    it('all workouts have a non-empty title', () => {
      for (const w of workouts) {
        expect(w.title.trim()).not.toBe('')
      }
    })

    it('startedAt is a valid Date', () => {
      for (const w of workouts) {
        expect(w.startedAt).toBeInstanceOf(Date)
        expect(isNaN(w.startedAt.getTime())).toBe(false)
      }
    })

    it('all sets have valid setType enum values', () => {
      const valid = new Set(['warmup', 'working', 'amrap', 'drop', 'failure'])
      for (const w of workouts) {
        for (const ex of w.exercises) {
          for (const s of ex.sets) {
            expect(valid).toContain(s.setType)
          }
        }
      }
    })

    it('all weight values are within 0–1000 kg', () => {
      for (const w of workouts) {
        for (const ex of w.exercises) {
          for (const s of ex.sets) {
            if (s.weightKg != null) {
              expect(s.weightKg).toBeGreaterThanOrEqual(0)
              expect(s.weightKg).toBeLessThanOrEqual(1000)
            }
          }
        }
      }
    })

    it('all rep values are within 0–9999', () => {
      for (const w of workouts) {
        for (const ex of w.exercises) {
          for (const s of ex.sets) {
            if (s.reps != null) {
              expect(s.reps).toBeGreaterThanOrEqual(0)
              expect(s.reps).toBeLessThanOrEqual(9999)
            }
          }
        }
      }
    })

    it('all RPE values are within 1–10 or null', () => {
      for (const w of workouts) {
        for (const ex of w.exercises) {
          for (const s of ex.sets) {
            if (s.rpe != null) {
              expect(s.rpe).toBeGreaterThanOrEqual(1)
              expect(s.rpe).toBeLessThanOrEqual(10)
            }
          }
        }
      }
    })

    it('all exercise sourceName values are non-empty strings', () => {
      for (const w of workouts) {
        for (const ex of w.exercises) {
          expect(typeof ex.sourceName).toBe('string')
          expect(ex.sourceName.trim()).not.toBe('')
        }
      }
    })

    it('set order values are positive integers', () => {
      for (const w of workouts) {
        for (const ex of w.exercises) {
          for (const s of ex.sets) {
            expect(Number.isInteger(s.order)).toBe(true)
            expect(s.order).toBeGreaterThan(0)
          }
        }
      }
    })

    it('workouts list is sorted oldest-first', () => {
      for (let i = 1; i < workouts.length; i++) {
        expect(workouts[i].startedAt.getTime()).toBeGreaterThanOrEqual(workouts[i - 1].startedAt.getTime())
      }
    })
  })
}

checkInvariants(hevy, 'hevy')
checkInvariants(strong, 'strong')
checkInvariants(fitnotes, 'fitnotes')

describe('dedup: sourceId is deterministic', () => {
  it('re-parsing the same Hevy file produces identical sourceIds', () => {
    const r1 = parseHevy(loadFixture('hevy-sample.csv'), opts).workouts
    const r2 = parseHevy(loadFixture('hevy-sample.csv'), opts).workouts
    expect(r1.map(w => w.sourceId)).toEqual(r2.map(w => w.sourceId))
  })

  it('re-parsing the same Strong file produces identical sourceIds', () => {
    const r1 = parseStrong(loadFixture('strong-sample.csv'), opts).workouts
    const r2 = parseStrong(loadFixture('strong-sample.csv'), opts).workouts
    expect(r1.map(w => w.sourceId)).toEqual(r2.map(w => w.sourceId))
  })

  it('re-parsing the same FitNotes file produces identical sourceIds', () => {
    const r1 = parseFitnotes(loadFixture('fitnotes-sample.csv'), opts).workouts
    const r2 = parseFitnotes(loadFixture('fitnotes-sample.csv'), opts).workouts
    expect(r1.map(w => w.sourceId)).toEqual(r2.map(w => w.sourceId))
  })
})

describe('security: field-length caps', () => {
  it('truncates oversized exercise names', () => {
    const longName = 'A'.repeat(500)
    const csv = `Workout Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Duration,Notes,Workout Notes,RPE,Set Type\nJan 1 2025,Push,${longName},1,100,8,,,,,,Normal`
    const { workouts } = parseHevy(csv, opts)
    expect(workouts[0].exercises[0].sourceName.length).toBeLessThanOrEqual(200)
  })

  it('truncates oversized notes', () => {
    const longNote = 'N'.repeat(20000)
    const csv = `Date,Exercise,Category,Weight (KG),Reps,Distance (KM),Time (Seconds),Comment\n2025-01-01,Squat,Legs,100,8,,,${longNote}`
    const { workouts } = parseFitnotes(csv, opts)
    const note = workouts[0].exercises[0].sets[0].notes
    if (note != null) expect(note.length).toBeLessThanOrEqual(10000)
  })
})
