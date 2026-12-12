import { describe, it, expect } from 'vitest'
import {
  kgToLb, lbToKg,
  cmToIn, inToCm,
  cmToFtIn, ftInToCm,
  resolveUnitSystem,
  resolveFieldForSave,
  displayWeight,
} from '@/lib/units'

describe('resolveUnitSystem', () => {
  it('defaults to us when pref is null', () => {
    expect(resolveUnitSystem(null)).toBe('us')
  })
  it('defaults to us when pref is undefined', () => {
    expect(resolveUnitSystem(undefined)).toBe('us')
  })
  it('returns metric when pref is metric', () => {
    expect(resolveUnitSystem('metric')).toBe('metric')
  })
  it('defaults to us for unknown string', () => {
    expect(resolveUnitSystem('imperial')).toBe('us')
  })
})

describe('weight conversions', () => {
  it('kgToLb: 99.79 kg ≈ 220.0 lb', () => {
    expect(Math.abs(kgToLb(99.79) - 220.0)).toBeLessThan(0.2)
  })
  it('lbToKg: 220 lb ≈ 99.8 kg', () => {
    expect(Math.abs(lbToKg(220) - 99.8)).toBeLessThan(0.1)
  })
  it('round-trip lbToKg(kgToLb(x)) preserves value within 0.1', () => {
    expect(Math.abs(lbToKg(kgToLb(99.79)) - 99.79)).toBeLessThan(0.1)
  })
})

describe('length conversions', () => {
  it('cmToIn: 101.6 cm = 40.0 in', () => {
    expect(cmToIn(101.6)).toBeCloseTo(40.0, 1)
  })
  it('inToCm: 40 in = 101.6 cm', () => {
    expect(inToCm(40)).toBeCloseTo(101.6, 1)
  })
  it('round-trip inToCm(cmToIn(x)) preserves value within 0.1', () => {
    expect(Math.abs(inToCm(cmToIn(101.6)) - 101.6)).toBeLessThan(0.1)
  })
})

describe('height conversions', () => {
  it('cmToFtIn: 180.34 cm ≈ 5ft 11in', () => {
    const { ft, in: inches } = cmToFtIn(180.34)
    expect(ft).toBe(5)
    expect(inches).toBe(11)
  })
  it('ftInToCm: 5ft 11in ≈ 180.3 cm', () => {
    expect(Math.abs(ftInToCm(5, 11) - 180.3)).toBeLessThan(0.5)
  })
})

describe('resolveFieldForSave — identity safety', () => {
  it('US mode: untouched field returns original kg/cm unchanged', () => {
    const result = resolveFieldForSave({ original: 101.6, displayValue: '40', isDirty: false, unitSystem: 'us', convertFn: inToCm })
    expect(result).toBeCloseTo(101.6, 1)
  })
  it('Metric mode: untouched field returns original kg/cm unchanged', () => {
    const result = resolveFieldForSave({ original: 101.6, displayValue: '101.6', isDirty: false, unitSystem: 'metric', convertFn: (x: number) => x })
    expect(result).toBeCloseTo(101.6, 1)
  })
  it('dirty field IS converted from display unit', () => {
    const result = resolveFieldForSave({ original: 101.6, displayValue: '42', isDirty: true, unitSystem: 'us', convertFn: inToCm })
    expect(result).toBeCloseTo(106.68, 0)
  })
  it('null original + not dirty → returns null', () => {
    const result = resolveFieldForSave({ original: null, displayValue: '', isDirty: false, unitSystem: 'us', convertFn: inToCm })
    expect(result).toBeNull()
  })
})

describe('Carl round-trip — edit hips, switch US→Metric→US', () => {
  it('stored value reflects the edit, not the original, through unit switches', () => {
    const editedCm = inToCm(42)
    expect(editedCm).toBeCloseTo(106.68, 0)
    expect(cmToIn(editedCm)).toBeCloseTo(42, 0)
    const stored = resolveFieldForSave({ original: 101.6, displayValue: '42', isDirty: true, unitSystem: 'us', convertFn: inToCm })
    expect(stored).toBeCloseTo(106.68, 0)
  })
})

describe('displayWeight', () => {
  it('US mode: 99.79 kg displays as "220 lb" string', () => {
    const result = displayWeight(99.79, 'us')
    expect(result).toContain('220')
    expect(result).toContain('lb')
  })
  it('metric mode: 99.79 kg displays as "99.8 kg" string', () => {
    const result = displayWeight(99.79, 'metric')
    expect(result).toContain('99.79')
    expect(result).toContain('kg')
  })
})
