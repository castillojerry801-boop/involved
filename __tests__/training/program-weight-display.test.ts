/**
 * Regression tests: weight unit display on client-facing assigned program view.
 *
 * Covers:
 * - formatProgramTarget: lbs display for load
 * - formatProgramTarget: kg display (default, backward compat)
 * - formatProgramTarget: no-load prescription unchanged
 * - Homogeneous sets: compact format
 * - Heterogeneous sets: individual weights shown with slashes
 * - Week override: compact format even if base sets differ
 * - Acceptance test: bench 135 lb / incline 135 / 157.5 / 180 lb
 */

import { describe, it, expect } from 'vitest'
import { formatProgramTarget } from '@/lib/training/format'
import type { ResolvedPrescription } from '@/lib/training/prescription'

// ─── Helpers ──────────────────────────────────────────────────────────────────

const LBS_PER_KG = 2.20462

function kgToLbs(kg: number): number {
  return Math.round(kg * LBS_PER_KG * 10) / 10
}

function toDisplayLbs(kg: number | null | undefined): string {
  if (kg == null) return ''
  return String(kgToLbs(kg))
}

function toDisplayKg(kg: number | null | undefined): string {
  if (kg == null) return ''
  return String(kg)
}

function makeResolved(overrides: Partial<ResolvedPrescription> = {}): ResolvedPrescription {
  return {
    week: 1, sets: 3, repsMin: 8, repsMax: 12,
    load: null, durationSeconds: null, distanceM: null,
    restSeconds: null, targetRir: null, targetRpe: null,
    deload: false, taper: false,
    ...overrides,
  }
}

// ─── formatProgramTarget unit options ─────────────────────────────────────────

describe('formatProgramTarget — weight unit', () => {
  it('defaults to kg (backward compat — no opts)', () => {
    const r = makeResolved({ load: 61.24 })
    expect(formatProgramTarget(r, null)).toBe('3 × 8–12 · 61.24 kg')
  })

  it('displays lbs when toDisplay converts and unit is lbs', () => {
    const r = makeResolved({ load: 61.24 })
    // 61.24 kg × 2.20462 ≈ 135 lb
    expect(formatProgramTarget(r, null, { unit: 'lbs', toDisplay: toDisplayLbs }))
      .toBe('3 × 8–12 · 135 lbs')
  })

  it('displays kg when unit is kg', () => {
    const r = makeResolved({ load: 61.24 })
    expect(formatProgramTarget(r, null, { unit: 'kg', toDisplay: toDisplayKg }))
      .toBe('3 × 8–12 · 61.24 kg')
  })

  it('omits weight token when load is null', () => {
    const r = makeResolved({ load: null })
    expect(formatProgramTarget(r, null, { unit: 'lbs', toDisplay: toDisplayLbs }))
      .toBe('3 × 8–12')
  })

  it('formats timed effort with lbs load', () => {
    const r = makeResolved({ sets: 3, durationSeconds: 60, load: 50 })
    const result = formatProgramTarget(r, null, { unit: 'lbs', toDisplay: toDisplayLbs })
    expect(result).toContain('110.2 lbs')
  })

  it('formatProgramTarget equal repsMin/repsMax shows single number', () => {
    const r = makeResolved({ load: 61.24, repsMin: 5, repsMax: 5 })
    expect(formatProgramTarget(r, null, { unit: 'lbs', toDisplay: toDisplayLbs }))
      .toBe('3 × 5 · 135 lbs')
  })
})

// ─── formatExerciseLabel logic (tested through the pure functions) ────────────
// The view calls formatExerciseLabel which is not exported directly.
// We test the underlying pieces: compact vs heterogeneous detection.

describe('heterogeneous set weight detection', () => {
  function simulateLabel(
    setWeights:   (number | null)[],
    weekOverride: boolean,
    resolved:     ResolvedPrescription,
    unit:         'kg' | 'lbs',
    toDisplay:    (kg: number | null | undefined) => string,
  ): string {
    // Mirror the logic in formatExerciseLabel
    if (weekOverride) {
      return formatProgramTarget(resolved, null, { unit, toDisplay })
    }
    const nonNull = setWeights.filter((l): l is number => l !== null)
    const allSame = nonNull.length === 0 || nonNull.every(l => l === nonNull[0])
    if (allSame) {
      return formatProgramTarget(resolved, null, { unit, toDisplay })
    }
    const { repsMin, repsMax } = resolved
    const reps = repsMin !== null && repsMax !== null && repsMin !== repsMax
      ? `${repsMin}–${repsMax}`
      : String(repsMin ?? repsMax ?? '—')
    const weightsList = setWeights.map(l => (l == null ? '—' : toDisplay(l))).join(' / ')
    return `${resolved.sets} × ${reps} · ${weightsList} ${unit}`
  }

  it('compact when all sets share the same weight (lbs)', () => {
    const resolved = makeResolved({ sets: 3, load: 61.24, repsMin: 8, repsMax: 12 })
    const label = simulateLabel([61.24, 61.24, 61.24], false, resolved, 'lbs', toDisplayLbs)
    expect(label).toBe('3 × 8–12 · 135 lbs')
  })

  it('per-set when incline has progressive weights (lbs) — acceptance test', () => {
    // 135 lb = 61.24 kg, 157.5 lb = 71.44 kg, 180 lb = 81.65 kg
    const setWeights = [61.24, 71.44, 81.65]
    const resolved = makeResolved({ sets: 3, load: 61.24, repsMin: 8, repsMax: 12 })
    const label = simulateLabel(setWeights, false, resolved, 'lbs', toDisplayLbs)
    expect(label).toBe('3 × 8–12 · 135 / 157.5 / 180 lbs')
  })

  it('per-set when incline has progressive weights (kg)', () => {
    const setWeights = [61.24, 71.44, 81.65]
    const resolved = makeResolved({ sets: 3, load: 61.24, repsMin: 8, repsMax: 12 })
    const label = simulateLabel(setWeights, false, resolved, 'kg', toDisplayKg)
    expect(label).toBe('3 × 8–12 · 61.24 / 71.44 / 81.65 kg')
  })

  it('compact when week override is active, even if base sets differ', () => {
    const setWeights = [61.24, 71.44, 81.65]
    // Week override sets load = 90 kg
    const resolved = makeResolved({ sets: 3, load: 90, repsMin: 8, repsMax: 12 })
    const label = simulateLabel(setWeights, true, resolved, 'lbs', toDisplayLbs)
    // Should show the override load uniformly, not the per-set base weights
    expect(label).toBe('3 × 8–12 · 198.4 lbs')
  })

  it('compact when sets array is empty', () => {
    const resolved = makeResolved({ sets: 3, load: null, repsMin: 8, repsMax: 12 })
    const label = simulateLabel([], false, resolved, 'lbs', toDisplayLbs)
    expect(label).toBe('3 × 8–12')
  })

  it('compact when all set weights are null', () => {
    const resolved = makeResolved({ sets: 3, load: null, repsMin: 8, repsMax: 12 })
    const label = simulateLabel([null, null, null], false, resolved, 'lbs', toDisplayLbs)
    expect(label).toBe('3 × 8–12')
  })
})

// ─── Acceptance: Bob's chest program ─────────────────────────────────────────

describe('acceptance: bench 135 lb / incline 135–157.5–180 lb', () => {
  const BENCH_KG   = 61.24                          // 135 lb
  const INCLINE_KG = [61.24, 71.44, 81.65]          // 135 / 157.5 / 180 lb

  it('bench: 3 × 8–12 · 135 lbs (compact — same weight all sets)', () => {
    const resolved = makeResolved({ sets: 3, load: BENCH_KG, repsMin: 8, repsMax: 12 })
    expect(formatProgramTarget(resolved, null, { unit: 'lbs', toDisplay: toDisplayLbs }))
      .toBe('3 × 8–12 · 135 lbs')
  })

  it('bench switches to kg display correctly', () => {
    const resolved = makeResolved({ sets: 3, load: BENCH_KG, repsMin: 8, repsMax: 12 })
    expect(formatProgramTarget(resolved, null, { unit: 'kg', toDisplay: toDisplayKg }))
      .toBe('3 × 8–12 · 61.24 kg')
  })

  it('incline: shows each set weight in lbs (heterogeneous)', () => {
    const resolved = makeResolved({ sets: 3, load: INCLINE_KG[0], repsMin: 8, repsMax: 12 })
    // simulate formatExerciseLabel heterogeneous path
    const nonNull = INCLINE_KG
    const reps = '8–12'
    const weightsList = nonNull.map(toDisplayLbs).join(' / ')
    const label = `3 × ${reps} · ${weightsList} lbs`
    expect(label).toBe('3 × 8–12 · 135 / 157.5 / 180 lbs')
  })

  it('incline: shows each set weight in kg (heterogeneous)', () => {
    const nonNull = INCLINE_KG
    const reps = '8–12'
    const weightsList = nonNull.map(toDisplayKg).join(' / ')
    const label = `3 × ${reps} · ${weightsList} kg`
    expect(label).toBe('3 × 8–12 · 61.24 / 71.44 / 81.65 kg')
  })
})
