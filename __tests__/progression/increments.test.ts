import { describe, test, expect } from 'vitest'
import { getWeightIncrement, DEFAULT_INCREMENT_KG } from '@/lib/progression/increments'

describe('getWeightIncrement', () => {
  test('barbell → 2.5 kg', () => {
    expect(getWeightIncrement('barbell')).toBe(2.5)
  })

  test('olympic barbell → 2.5 kg', () => {
    expect(getWeightIncrement('olympic barbell')).toBe(2.5)
  })

  test('dumbbell → 2.0 kg', () => {
    expect(getWeightIncrement('dumbbell')).toBe(2.0)
  })

  test('cable → 2.5 kg', () => {
    expect(getWeightIncrement('cable')).toBe(2.5)
  })

  test('leverage machine → 2.5 kg', () => {
    expect(getWeightIncrement('leverage machine')).toBe(2.5)
  })

  test('machine → 2.5 kg', () => {
    expect(getWeightIncrement('machine')).toBe(2.5)
  })

  test('kettlebell → 4.0 kg', () => {
    expect(getWeightIncrement('kettlebell')).toBe(4.0)
  })

  test('case-insensitive: Barbell → 2.5 kg', () => {
    expect(getWeightIncrement('Barbell')).toBe(2.5)
  })

  test('trims whitespace', () => {
    expect(getWeightIncrement('  dumbbell  ')).toBe(2.0)
  })

  test('unknown equipment falls back to DEFAULT_INCREMENT_KG', () => {
    expect(getWeightIncrement('resistance band')).toBe(DEFAULT_INCREMENT_KG)
  })

  test('empty string falls back to DEFAULT_INCREMENT_KG', () => {
    expect(getWeightIncrement('')).toBe(DEFAULT_INCREMENT_KG)
  })

  test('customIncrementKg overrides table lookup', () => {
    expect(getWeightIncrement('barbell', 1.25)).toBe(1.25)
  })

  test('customIncrementKg overrides DEFAULT_INCREMENT_KG fallback', () => {
    expect(getWeightIncrement('resistance band', 2.0)).toBe(2.0)
  })

  test('customIncrementKg = 0 is ignored (falls back to table)', () => {
    expect(getWeightIncrement('barbell', 0)).toBe(2.5)
  })

  test('customIncrementKg = null/undefined is ignored (falls back to table)', () => {
    expect(getWeightIncrement('barbell', undefined)).toBe(2.5)
  })
})
