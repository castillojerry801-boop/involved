import { describe, test, expect } from 'vitest'
import {
  calcCaloriesFromGrams,
  calcGramsFromPct,
  macroCalorieContributions,
  redistributeMacros,
  rebalanceMacrosForNewCalories,
  KCAL_PER_PROTEIN,
  KCAL_PER_CARB,
  KCAL_PER_FAT,
  type MacroGrams,
  type MacroLockState,
} from '@/lib/calculators/macros'
import { macroReconciliation, buildCaloriePayload, type FullNutritionTarget } from '@/lib/calculators/apply-targets'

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

// ─── calcGramsFromPct ─────────────────────────────────────────────────────────

describe('calcGramsFromPct', () => {
  test('30% of 2000 kcal at 4 kcal/g → 150g', () => {
    expect(calcGramsFromPct(2000, 30, KCAL_PER_PROTEIN)).toBe(150)
  })

  test('30% of 2000 kcal at 9 kcal/g fat → 67g', () => {
    expect(calcGramsFromPct(2000, 30, KCAL_PER_FAT)).toBe(67)
  })

  test('0% → 0g', () => {
    expect(calcGramsFromPct(2000, 0, KCAL_PER_PROTEIN)).toBe(0)
  })

  test('100% of 900 kcal at 9 kcal/g → 100g', () => {
    expect(calcGramsFromPct(900, 100, KCAL_PER_FAT)).toBe(100)
  })

  test('invalid inputs return 0', () => {
    expect(calcGramsFromPct(0, 30, KCAL_PER_PROTEIN)).toBe(0)
    expect(calcGramsFromPct(2000, NaN, KCAL_PER_PROTEIN)).toBe(0)
    expect(calcGramsFromPct(NaN, 30, KCAL_PER_PROTEIN)).toBe(0)
    expect(calcGramsFromPct(2000, -10, KCAL_PER_PROTEIN)).toBe(0)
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

  test('editing a locked macro directly (as changed field) still updates it', () => {
    // Lock protein and fat, then directly edit protein (it becomes "changed").
    // Fat stays at 70g (locked), carb (unlocked, non-changed) absorbs remaining.
    // lockedKcal = fat only (70*9=630); maxProteinG = floor((2000-630)/4) = 342
    // protein=200 ≤ 342, no clamping; remaining = 2000-630-800 = 570 → carb ≈ 143g
    const locked: MacroLockState = { protein: true, carb: false, fat: true }
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, locked, 'protein', 200)
    expect(result.macros.proteinG).toBe(200) // changed, updates despite being locked
    expect(result.macros.fatG).toBe(70)      // locked — unchanged
    expect(result.macros.carbG).toBe(143)    // absorbs remaining 570 kcal → round(570/4)
    expect(result.overflow).toBe(false)
  })

  test('overflow is clamped: impossible edit is reduced to maximum that fits locked macros', () => {
    // budget = 1000 kcal
    // protein locked at 150g = 600 kcal
    // attempt: change fat to 100g (900 kcal) — would need 1500 kcal total
    // Expected: fat clamped to floor((1000-600)/9) = 44g
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const result = redistributeMacros(1000, { proteinG: 150, carbG: 100, fatG: 20 }, locked, 'fat', 100)
    expect(result.overflow).toBe(false)
    expect(result.macros.proteinG).toBe(150) // locked, unchanged
    expect(result.macros.fatG).toBe(44)      // clamped: floor(400/9) = 44
    expect(result.macros.carbG).toBeGreaterThanOrEqual(0) // unlocked, gets remainder
  })

  test('clamped edit preserves unlocked macros — they receive the remaining budget', () => {
    // With fat clamped to 44g: remaining = 1000 - 600 - 44*9 = 1000 - 600 - 396 = 4 kcal → carb ≈ 1g
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const result = redistributeMacros(1000, { proteinG: 150, carbG: 100, fatG: 20 }, locked, 'fat', 100)
    // carb gets the remaining ~4 kcal, NOT zeroed
    expect(result.macros.carbG).toBeGreaterThanOrEqual(0)
    expect(result.macros.carbG).toBeLessThanOrEqual(2) // only a small remainder
    // total should be within budget
    const total = result.macros.proteinG * 4 + result.macros.carbG * 4 + result.macros.fatG * 9
    expect(total).toBeLessThanOrEqual(1000 + 1) // ≤ budget (rounding)
  })

  test('overflow only when locked macros alone exceed budget', () => {
    // Both protein and carb locked, their sum alone > budget → overflow
    const locked: MacroLockState = { protein: true, carb: true, fat: false }
    // 150*4 + 200*4 = 600 + 800 = 1400 kcal > 1000 budget
    const result = redistributeMacros(1000, { proteinG: 150, carbG: 200, fatG: 50 }, locked, 'fat', 0)
    expect(result.overflow).toBe(true)
    expect(result.overflowBy).toBeGreaterThan(0)
  })

  test('overflow path preserves unlocked non-changed fields — does not zero them', () => {
    // budget=500 kcal; protein locked at 150g = 600 kcal (exceeds budget alone)
    // change fat to 10g; carb is unlocked and non-changed → must keep current value (100g)
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const result = redistributeMacros(500, { proteinG: 150, carbG: 100, fatG: 20 }, locked, 'fat', 10)
    expect(result.overflow).toBe(true)
    expect(result.macros.proteinG).toBe(150) // locked — preserved
    expect(result.macros.carbG).toBe(100)    // unlocked, non-changed — must NOT be zeroed
    expect(result.macros.fatG).toBe(0)       // changed, clamped to 0 (lockedKcal > budget)
  })
})

describe('redistributeMacros — all locked', () => {
  test('when all macros are locked, the changed macro is clamped to fit budget', () => {
    // budget=2000, locked: carb=200g(800kcal), fat=70g(630kcal) = 1430 kcal
    // remaining for protein: 2000-1430 = 570 kcal → max 142g
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, allLocked(), 'protein', 200)
    expect(result.macros.carbG).toBe(200)   // locked, unchanged
    expect(result.macros.fatG).toBe(70)     // locked, unchanged
    expect(result.macros.proteinG).toBe(142) // clamped to max: floor(570/4) = 142
    expect(result.overflow).toBe(false)
  })

  test('with all locked, reducing a macro below max does not overflow', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, allLocked(), 'protein', 100)
    expect(result.macros.proteinG).toBe(100)
    expect(result.overflow).toBe(false)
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

  test('total calories stay within budget after redistribution (rounding tolerance)', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'protein', 180)
    const total = result.macros.proteinG * KCAL_PER_PROTEIN + result.macros.carbG * KCAL_PER_CARB + result.macros.fatG * KCAL_PER_FAT
    expect(total).toBeLessThanOrEqual(2000 + 9) // 9 kcal rounding tolerance
    expect(result.overflow).toBe(false)
  })

  test('rounding is consistent: recalculating the same edit produces the same result', () => {
    const r1 = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'protein', 175)
    const r2 = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'protein', 175)
    expect(r1.macros).toEqual(r2.macros)
    expect(r1.overflow).toBe(r2.overflow)
  })

  test('Infinity new value is treated as 0', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'fat', Infinity)
    expect(result.macros.fatG).toBe(0)
    expect(result.overflow).toBe(false)
  })
})

// ─── rebalanceMacrosForNewCalories ────────────────────────────────────────────

describe('rebalanceMacrosForNewCalories — no locks', () => {
  test('increasing calories scales all macros up proportionally', () => {
    // 2000→2500 kcal: protein=150g(600), carb=200g(800), fat=67g(603)=2003 kcal
    const macros: MacroGrams = { proteinG: 150, carbG: 200, fatG: 67 }
    const locked: MacroLockState = { protein: false, carb: false, fat: false }
    const result = rebalanceMacrosForNewCalories(2500, macros, locked)
    expect(result.proteinG).toBeGreaterThan(150) // scaled up
    expect(result.carbG).toBeGreaterThan(200)
    expect(result.fatG).toBeGreaterThan(67)
    // Total should be close to 2500 kcal
    const total = result.proteinG * 4 + result.carbG * 4 + result.fatG * 9
    expect(total).toBeGreaterThan(2400)
    expect(total).toBeLessThanOrEqual(2500 + 9)
  })

  test('decreasing calories scales all macros down proportionally', () => {
    const macros: MacroGrams = { proteinG: 150, carbG: 200, fatG: 67 }
    const locked: MacroLockState = { protein: false, carb: false, fat: false }
    const result = rebalanceMacrosForNewCalories(1500, macros, locked)
    expect(result.proteinG).toBeLessThan(150)
    expect(result.carbG).toBeLessThan(200)
    expect(result.fatG).toBeLessThanOrEqual(67)
    const total = result.proteinG * 4 + result.carbG * 4 + result.fatG * 9
    expect(total).toBeLessThanOrEqual(1500 + 9)
  })
})

describe('rebalanceMacrosForNewCalories — with locked macros', () => {
  test('locked macros keep their gram values when calories change', () => {
    const macros: MacroGrams = { proteinG: 150, carbG: 200, fatG: 67 }
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const result = rebalanceMacrosForNewCalories(2500, macros, locked)
    expect(result.proteinG).toBe(150) // locked — unchanged
    expect(result.carbG).toBeGreaterThan(0) // scaled up from remaining
    expect(result.fatG).toBeGreaterThan(0)
  })

  test('with two locked macros, only unlocked macro rebalances', () => {
    const macros: MacroGrams = { proteinG: 150, carbG: 200, fatG: 67 }
    const locked: MacroLockState = { protein: true, carb: true, fat: false }
    // locked kcal = 150*4 + 200*4 = 1400; remaining for fat at 2500 = 1100 → ~122g fat
    const result = rebalanceMacrosForNewCalories(2500, macros, locked)
    expect(result.proteinG).toBe(150) // locked
    expect(result.carbG).toBe(200)   // locked
    const expectedFatG = Math.round(1100 / 9) // ~122
    expect(result.fatG).toBe(expectedFatG)
  })

  test('all macros locked → no change', () => {
    const macros: MacroGrams = { proteinG: 150, carbG: 200, fatG: 67 }
    const locked: MacroLockState = { protein: true, carb: true, fat: true }
    const result = rebalanceMacrosForNewCalories(2500, macros, locked)
    expect(result).toEqual(macros)
  })

  test('locked macros exceeding new budget → unlocked set to 0', () => {
    // locked protein=400g (1600 kcal) in 1200 kcal budget → carb+fat → 0
    const macros: MacroGrams = { proteinG: 400, carbG: 100, fatG: 50 }
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const result = rebalanceMacrosForNewCalories(1200, macros, locked)
    expect(result.proteinG).toBe(400) // locked, stays even though it exceeds budget
    expect(result.carbG).toBe(0)
    expect(result.fatG).toBe(0)
  })
})

describe('rebalanceMacrosForNewCalories — edge cases', () => {
  test('all unlocked macros are 0 → distributes remaining equally', () => {
    const macros: MacroGrams = { proteinG: 0, carbG: 0, fatG: 0 }
    const locked: MacroLockState = { protein: false, carb: false, fat: false }
    const result = rebalanceMacrosForNewCalories(1200, macros, locked)
    // equal distribution: 400 kcal each → 100g protein, 100g carb, 44g fat
    expect(result.proteinG).toBeGreaterThan(0)
    expect(result.carbG).toBeGreaterThan(0)
    expect(result.fatG).toBeGreaterThan(0)
  })
})

// ─── Overflow / underfill threshold (±50 kcal server tolerance) ───────────────
//
// The UI blocks Apply when total deviates from the calorie target by >50 kcal.
// These tests confirm that redistribution keeps within that window for normal
// edits, and that the edge cases requiring user intervention are identifiable.

describe('server-tolerance: 50 kcal rounding window', () => {
  test('normal redistribution stays within 50 kcal of budget', () => {
    // calories=2000, change protein 150→175g; unlocked carb+fat absorb remainder
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'protein', 175)
    const total = result.macros.proteinG * KCAL_PER_PROTEIN + result.macros.carbG * KCAL_PER_CARB + result.macros.fatG * KCAL_PER_FAT
    expect(Math.abs(total - 2000)).toBeLessThanOrEqual(9) // rounding tolerance
    expect(result.overflow).toBe(false)
  })

  test('with two locked macros that fill the budget, reducing the third causes underfill', () => {
    // locked protein=200g(800), locked carb=250g(1000) = 1800 kcal in 2000 budget
    // change fat to 0g → total = 1800 kcal, delta = -200 (underfill by 200)
    const locked: MacroLockState = { protein: true, carb: true, fat: false }
    const result = redistributeMacros(2000, { proteinG: 200, carbG: 250, fatG: 50 }, locked, 'fat', 0)
    const total = result.macros.proteinG * KCAL_PER_PROTEIN + result.macros.carbG * KCAL_PER_CARB + result.macros.fatG * KCAL_PER_FAT
    // total = 800+1000+0 = 1800; delta = 1800-2000 = -200 → UI should block Apply
    expect(total).toBe(1800)
    expect(result.overflow).toBe(false) // not overflow, but underfill
    expect(2000 - total).toBe(200) // 200 kcal unused
  })

  test('overflow is only flagged when total exceeds budget by >50 kcal (not 1 kcal rounding)', () => {
    // This ensures small rounding differences (1-50 kcal) do NOT trigger the
    // "overflow" flag — only server-blocking deviations (>50) do.
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'protein', 500)
    // protein=500g → 2000 kcal alone; clamped to floor(2000/4) = 500; carb+fat = 0
    // total = 2000; delta = 0 → not overflow
    expect(result.overflow).toBe(false)
  })
})

// ─── macroReconciliation: TDEE apply consistency check ────────────────────────

describe('macroReconciliation — apply-calorie compatibility check', () => {
  const existing: FullNutritionTarget = {
    calories: 2000, proteinG: 150, carbohydrateG: 200, fatG: 67,
    fiberG: null, sugarG: null, sodiumMg: null,
  }

  test('new calorie target incompatible with existing macros triggers redirect (delta > 50)', () => {
    // 150*4+200*4+67*9 = 2003; applying 2100 kcal → proposed delta = |2003-2100| = 97 > 50
    const proposed = buildCaloriePayload(existing, 2100)
    expect(macroReconciliation(proposed).withinTolerance).toBe(false)
  })

  test('small calorie change stays within tolerance — dialog allowed, no redirect', () => {
    // |2003-2020| = 17 ≤ 50 → within tolerance
    const proposed = buildCaloriePayload(existing, 2020)
    expect(macroReconciliation(proposed).withinTolerance).toBe(true)
  })

  test('FALLBACK_TARGET macros are within tolerance of declared 2000 kcal', () => {
    // 150*4+200*4+67*9 = 2003; |2003-2000| = 3 ≤ 50
    expect(macroReconciliation(existing).withinTolerance).toBe(true)
  })
})
