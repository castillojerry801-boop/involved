import { describe, test, expect } from 'vitest'
import {
  isValidBodyFatPct,
  calcLeanMassKg,
  calcKatchMcArdle,
  tdeeAllLevels,
  calorieProjections,
  ACTIVITY_MULTIPLIERS,
} from '@/lib/calculators/tdee'

// ─── isValidBodyFatPct ────────────────────────────────────────────────────────

describe('isValidBodyFatPct', () => {
  test('2% is the minimum valid value', () => {
    expect(isValidBodyFatPct(2)).toBe(true)
  })

  test('70% is the maximum valid value', () => {
    expect(isValidBodyFatPct(70)).toBe(true)
  })

  test('1.9% is below minimum', () => {
    expect(isValidBodyFatPct(1.9)).toBe(false)
  })

  test('70.1% is above maximum', () => {
    expect(isValidBodyFatPct(70.1)).toBe(false)
  })

  test('0% is invalid', () => {
    expect(isValidBodyFatPct(0)).toBe(false)
  })

  test('negative value is invalid', () => {
    expect(isValidBodyFatPct(-5)).toBe(false)
  })

  test('NaN is invalid', () => {
    expect(isValidBodyFatPct(NaN)).toBe(false)
  })

  test('Infinity is invalid', () => {
    expect(isValidBodyFatPct(Infinity)).toBe(false)
  })

  test('20% is valid (typical male range)', () => {
    expect(isValidBodyFatPct(20)).toBe(true)
  })
})

// ─── calcLeanMassKg ───────────────────────────────────────────────────────────

describe('calcLeanMassKg', () => {
  test('70 kg weight, 20% body fat → 56 kg lean mass', () => {
    // 70 × (1 - 0.20) = 56
    expect(calcLeanMassKg(70, 20)).toBeCloseTo(56, 5)
  })

  test('80 kg weight, 25% body fat → 60 kg lean mass', () => {
    // 80 × (1 - 0.25) = 60
    expect(calcLeanMassKg(80, 25)).toBeCloseTo(60, 5)
  })

  test('60 kg weight, 30% body fat → 42 kg lean mass', () => {
    // 60 × (1 - 0.30) = 42
    expect(calcLeanMassKg(60, 30)).toBeCloseTo(42, 5)
  })

  test('invalid body fat (1%) returns null', () => {
    expect(calcLeanMassKg(70, 1)).toBeNull()
  })

  test('invalid body fat (100%) returns null', () => {
    expect(calcLeanMassKg(70, 100)).toBeNull()
  })

  test('zero weight returns null', () => {
    expect(calcLeanMassKg(0, 20)).toBeNull()
  })

  test('negative weight returns null', () => {
    expect(calcLeanMassKg(-10, 20)).toBeNull()
  })

  test('NaN weight returns null', () => {
    expect(calcLeanMassKg(NaN, 20)).toBeNull()
  })
})

// ─── calcKatchMcArdle ─────────────────────────────────────────────────────────
// BMR = 370 + 21.6 × lean mass kg

describe('calcKatchMcArdle', () => {
  test('56 kg lean mass → BMR = 370 + 21.6×56 = 1579.6 → 1580', () => {
    // 370 + 21.6 * 56 = 370 + 1209.6 = 1579.6 → round → 1580
    const result = calcKatchMcArdle(56)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.bmr).toBe(1580)
  })

  test('60 kg lean mass → BMR = 370 + 21.6×60 = 1666', () => {
    // 370 + 21.6 * 60 = 370 + 1296 = 1666
    const result = calcKatchMcArdle(60)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.bmr).toBe(1666)
  })

  test('70 kg lean mass → BMR = 370 + 21.6×70 = 1882', () => {
    // 370 + 21.6 * 70 = 370 + 1512 = 1882
    const result = calcKatchMcArdle(70)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.bmr).toBe(1882)
  })

  test('lean mass 0 returns invalid_weight error', () => {
    const result = calcKatchMcArdle(0)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('invalid_weight')
  })

  test('negative lean mass returns invalid_weight error', () => {
    const result = calcKatchMcArdle(-5)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('invalid_weight')
  })

  test('lean mass > 400 kg returns invalid_weight error', () => {
    const result = calcKatchMcArdle(401)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('invalid_weight')
  })

  test('NaN lean mass returns invalid_weight error', () => {
    const result = calcKatchMcArdle(NaN)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('invalid_weight')
  })

  test('BMR result for 50 kg lean mass is positive', () => {
    const result = calcKatchMcArdle(50)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.bmr).toBeGreaterThan(0)
  })
})

// ─── tdeeAllLevels ────────────────────────────────────────────────────────────

describe('tdeeAllLevels', () => {
  test('returns 5 entries for a valid BMR', () => {
    const rows = tdeeAllLevels(1649)
    expect(rows).toHaveLength(5)
  })

  test('covers all 5 activity levels in order', () => {
    const rows = tdeeAllLevels(1649)
    const levels = rows.map(r => r.level)
    expect(levels).toEqual(['sedentary', 'light', 'moderate', 'active', 'very_active'])
  })

  test('each row tdee = round(bmr × multiplier)', () => {
    const bmr = 1649
    const rows = tdeeAllLevels(bmr)
    for (const row of rows) {
      expect(row.tdee).toBe(Math.round(bmr * ACTIVITY_MULTIPLIERS[row.level]))
    }
  })

  test('each row includes label and description strings', () => {
    const rows = tdeeAllLevels(1649)
    for (const row of rows) {
      expect(typeof row.label).toBe('string')
      expect(row.label.length).toBeGreaterThan(0)
      expect(typeof row.description).toBe('string')
      expect(row.description.length).toBeGreaterThan(0)
    }
  })

  test('TDEEs are strictly increasing across levels', () => {
    const rows = tdeeAllLevels(1649)
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].tdee).toBeGreaterThan(rows[i - 1].tdee)
    }
  })

  test('BMR 0 returns empty array', () => {
    expect(tdeeAllLevels(0)).toEqual([])
  })

  test('negative BMR returns empty array', () => {
    expect(tdeeAllLevels(-100)).toEqual([])
  })

  test('NaN BMR returns empty array', () => {
    expect(tdeeAllLevels(NaN)).toEqual([])
  })
})

// ─── calorieProjections — section field ──────────────────────────────────────

describe('calorieProjections — section grouping', () => {
  test('maintenance row has section = maintenance', () => {
    const rows = calorieProjections(2000, 'male')
    const maint = rows.find(r => r.id === 'maintenance')
    expect(maint).toBeDefined()
    expect(maint?.section).toBe('maintenance')
  })

  test('modest_deficit has section = weight_management', () => {
    const rows = calorieProjections(2000, 'male')
    const row = rows.find(r => r.id === 'modest_deficit')
    expect(row?.section).toBe('weight_management')
  })

  test('moderate_deficit has section = weight_management', () => {
    const rows = calorieProjections(2000, 'male')
    const row = rows.find(r => r.id === 'moderate_deficit')
    expect(row?.section).toBe('weight_management')
  })

  test('lean_surplus has section = muscle_gain', () => {
    const rows = calorieProjections(2000, 'male')
    const row = rows.find(r => r.id === 'lean_surplus')
    expect(row?.section).toBe('muscle_gain')
  })

  test('every row has a non-empty section field', () => {
    const rows = calorieProjections(2000, 'female')
    for (const row of rows) {
      expect(typeof row.section).toBe('string')
      expect(row.section.length).toBeGreaterThan(0)
    }
  })

  test('lean_surplus calories = tdee + 250', () => {
    const rows = calorieProjections(2000, 'male')
    const surplus = rows.find(r => r.id === 'lean_surplus')
    expect(surplus?.calories).toBe(2250)
  })

  test('description does not contain "per week" (no rate promises)', () => {
    const rows = calorieProjections(2000, 'male')
    for (const row of rows) {
      expect(row.description).not.toMatch(/per week/i)
    }
  })
})
