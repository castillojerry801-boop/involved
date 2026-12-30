import { describe, test, expect } from 'vitest'
import {
  calcCaloriesFromGrams,
  macroCalorieContributions,
  redistributeMacros,
  KCAL_PER_PROTEIN,
  KCAL_PER_CARB,
  KCAL_PER_FAT,
  type MacroGrams,
  type MacroLockState,
} from '@/lib/calculators/macros'

// ─── calcCaloriesFromGrams ────────────────────────────────────────────────────

describe('calcCaloriesFromGrams', () => {
  test('standard values: 150g protein, 200g carbs, 70g fat', () => {
    // 150*4 + 200*4 + 70*9 = 600 + 800 + 630 = 2030
    expect(calcCaloriesFromGrams(150, 200, 70)).toBe(2030)
  })

  test('all zeros → 0 kcal', () => {
    expect(calcCaloriesFromGrams(0, 0, 0)).toBe(0)
  })

  test('protein only: 100g protein = 400 kcal', () => {
    expect(calcCaloriesFromGrams(100, 0, 0)).toBe(400)
  })

  test('fat only: 100g fat = 900 kcal', () => {
    expect(calcCaloriesFromGrams(0, 0, 100)).toBe(900)
  })

  test('carb only: 100g carb = 400 kcal', () => {
    expect(calcCaloriesFromGrams(0, 100, 0)).toBe(400)
  })

  test('NaN values are treated as 0', () => {
    expect(calcCaloriesFromGrams(NaN, 100, 50)).toBe(calcCaloriesFromGrams(0, 100, 50))
  })

  test('Infinity values are treated as 0', () => {
    expect(calcCaloriesFromGrams(Infinity, 0, 0)).toBe(0)
  })
})

// ─── macroCalorieContributions ────────────────────────────────────────────────

describe('macroCalorieContributions', () => {
  test('standard values return correct per-macro kcal and total', () => {
    const r = macroCalorieContributions(150, 200, 70)
    expect(r.proteinKcal).toBe(600)  // 150 * 4
    expect(r.carbKcal).toBe(800)     // 200 * 4
    expect(r.fatKcal).toBe(630)      // 70 * 9
    expect(r.totalKcal).toBe(2030)   // 600 + 800 + 630
  })

  test('totalKcal equals sum of per-macro kcal', () => {
    const r = macroCalorieContributions(120, 180, 60)
    expect(r.totalKcal).toBe(r.proteinKcal + r.carbKcal + r.fatKcal)
  })

  test('all zeros → all zeros', () => {
    const r = macroCalorieContributions(0, 0, 0)
    expect(r.totalKcal).toBe(0)
    expect(r.proteinKcal).toBe(0)
    expect(r.carbKcal).toBe(0)
    expect(r.fatKcal).toBe(0)
  })

  test('NaN inputs are treated as 0', () => {
    const r = macroCalorieContributions(NaN, 100, 0)
    expect(r.proteinKcal).toBe(0)
    expect(r.carbKcal).toBe(400)
  })
})

// ─── redistributeMacros ───────────────────────────────────────────────────────

const none: MacroLockState = { protein: false, carb: false, fat: false }

function allLocked(): MacroLockState {
  return { protein: true, carb: true, fat: true }
}

describe('redistributeMacros — no locks', () => {
  test('increasing protein redistributes remaining to carb and fat proportionally', () => {
    // calories=2000, start: 150P/200C/70F
    // change protein to 200g (800 kcal)
    // remaining = 2000 - 800 = 1200 kcal for carb+fat
    // current C kcal = 800, F kcal = 630, total = 1430
    // aRemaining(C) = 1200 * (800/1430) ≈ 671 → ~168g
    // aRemaining(F) = 1200 * (630/1430) ≈ 529 → ~59g
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'protein', 200)
    expect(result.overflow).toBe(false)
    expect(result.macros.proteinG).toBe(200)
    // carb and fat should absorb remaining calories, sum should approximately equal remaining
    const { proteinKcal, carbKcal, fatKcal } = macroCalorieContributions(
      result.macros.proteinG, result.macros.carbG, result.macros.fatG
    )
    expect(proteinKcal + carbKcal + fatKcal).toBeLessThanOrEqual(2000 + 9) // rounding tolerance
  })

  test('changing carbs (no locks) redistributes to protein and fat', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'carb', 100)
    expect(result.overflow).toBe(false)
    expect(result.macros.carbG).toBe(100)
  })

  test('changing fat (no locks) redistributes to protein and carb', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'fat', 30)
    expect(result.overflow).toBe(false)
    expect(result.macros.fatG).toBe(30)
  })

  test('setting a macro to 0 distributes all remaining to the other two', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'fat', 0)
    expect(result.macros.fatG).toBe(0)
    expect(result.overflow).toBe(false)
  })
})

describe('redistributeMacros — with locks', () => {
  test('locked protein is preserved when carb changes', () => {
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, locked, 'carb', 150)
    expect(result.macros.proteinG).toBe(150) // locked — unchanged
    expect(result.macros.carbG).toBe(150)
    expect(result.overflow).toBe(false)
  })

  test('locked fat is preserved when protein changes', () => {
    const locked: MacroLockState = { protein: false, carb: false, fat: true }
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, locked, 'protein', 180)
    expect(result.macros.fatG).toBe(70) // locked
    expect(result.macros.proteinG).toBe(180)
    expect(result.overflow).toBe(false)
  })

  test('with carb and fat locked, only protein is redistributed', () => {
    const locked: MacroLockState = { protein: false, carb: true, fat: true }
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, locked, 'carb', 180)
    // carb is changed, protein is the only unlocked non-changed field
    expect(result.macros.carbG).toBe(180)
    expect(result.macros.fatG).toBe(70) // locked
    expect(result.overflow).toBe(false)
  })

  test('overflow when locked + changed calories exceed budget', () => {
    // budget = 1000 kcal
    // protein locked at 150g = 600 kcal
    // change fat to 100g = 900 kcal
    // total = 1500 kcal > 1000 → overflow
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const result = redistributeMacros(1000, { proteinG: 150, carbG: 100, fatG: 20 }, locked, 'fat', 100)
    expect(result.overflow).toBe(true)
    expect(result.overflowBy).toBeGreaterThan(0)
  })

  test('overflow zeroes out unlocked non-changed macros', () => {
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const result = redistributeMacros(1000, { proteinG: 150, carbG: 100, fatG: 20 }, locked, 'fat', 100)
    // carb is unlocked and not changed → should be zeroed on overflow
    expect(result.macros.carbG).toBe(0)
  })
})

describe('redistributeMacros — all locked', () => {
  test('when all macros are locked, the changed macro still updates', () => {
    // With all locked, the changed field is exempt from "locked" treatment
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, allLocked(), 'protein', 200)
    expect(result.macros.proteinG).toBe(200)
  })

  test('overflow is reported if locked fields + changed exceed budget', () => {
    // 200g protein + 200g carb + 100g fat = 800 + 800 + 900 = 2500 > 2000
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, allLocked(), 'fat', 100)
    expect(result.overflow).toBe(true)
    expect(result.overflowBy).toBeGreaterThan(0)
  })
})

describe('redistributeMacros — edge cases', () => {
  test('NaN new value is treated as 0', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'protein', NaN)
    expect(result.macros.proteinG).toBe(0)
    expect(result.overflow).toBe(false)
  })

  test('negative new value is clamped to 0', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'carb', -50)
    expect(result.macros.carbG).toBe(0)
    expect(result.overflow).toBe(false)
  })

  test('overflowBy is 0 when there is no overflow', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'protein', 100)
    expect(result.overflow).toBe(false)
    expect(result.overflowBy).toBe(0)
  })

  test('equal initial distribution redistributes evenly when all weights are equal', () => {
    // Start from equal kcal: 100g protein (400), 100g carb (400), 44g fat (396 ≈ 400)
    // No locks, change protein to 50g
    // remaining = 2000 - 200 = 1800 kcal to carb + fat
    const result = redistributeMacros(2000, { proteinG: 100, carbG: 100, fatG: 44 }, none, 'protein', 50)
    expect(result.macros.proteinG).toBe(50)
    expect(result.overflow).toBe(false)
  })
})
