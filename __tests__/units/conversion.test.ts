import { describe, it, expect } from 'vitest'
import {
  kgToLb, lbToKg,
  cmToIn, inToCm,
  cmToFtIn, ftInToCm,
  resolveUnitSystem,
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
