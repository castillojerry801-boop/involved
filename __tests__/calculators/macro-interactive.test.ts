import { describe, test, expect } from 'vitest'
import {
  calcCaloriesFromGrams,
  calcGramsFromPct,
  macroCalorieContributions,
  redistributeMacros,
  rebalanceMacrosForNewCalories,
  applyPresetRespectingLocks,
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

  test('with carb and fat locked, changing protein is accepted when it fits', () => {
    // budget=2000; carb=100g(400kcal) + fat=70g(630kcal) locked = 1030 kcal; max protein = 242g
    const locked: MacroLockState = { protein: false, carb: true, fat: true }
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 100, fatG: 70 }, locked, 'protein', 200)
    expect(result.macros.proteinG).toBe(200) // changed
    expect(result.macros.fatG).toBe(70)      // locked — unchanged
    expect(result.macros.carbG).toBe(100)    // locked — unchanged
    expect(result.overflow).toBe(false)
    expect(result.rejected).toBe(false)
  })

  test('editing a locked macro directly is immediately rejected — macros unchanged', () => {
    // Lock protein and fat, then directly edit protein (it's locked → rejected).
    // All values return to current; no redistribution occurs.
    const locked: MacroLockState = { protein: true, carb: false, fat: true }
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, locked, 'protein', 200)
    expect(result.macros.proteinG).toBe(150) // rejected — stays at current
    expect(result.macros.fatG).toBe(70)      // locked — unchanged
    expect(result.macros.carbG).toBe(200)    // unlocked — also unchanged (no redistribution)
    expect(result.overflow).toBe(false)
    expect(result.overflowBy).toBe(0)
  })

  test('impossible edit with locked macros is rejected — all values unchanged', () => {
    // budget = 1000 kcal, protein locked at 150g = 600 kcal
    // attempt: fat → 100g (900 kcal) would need 1500 kcal total → rejected entirely
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const result = redistributeMacros(1000, { proteinG: 150, carbG: 100, fatG: 20 }, locked, 'fat', 100)
    expect(result.rejected).toBe(true)
    expect(result.overflow).toBe(false)
    expect(result.macros.proteinG).toBe(150) // locked — unchanged
    expect(result.macros.fatG).toBe(20)      // changed field — unchanged (not clamped)
    expect(result.macros.carbG).toBe(100)    // unlocked — unchanged
  })

  test('valid edit near budget ceiling is accepted and bystander receives remainder', () => {
    // budget = 1000 kcal, protein locked at 150g = 600 kcal
    // fat → 20g (180 kcal): total 780 kcal, remaining = 220 → carb ≈ 55g
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const result = redistributeMacros(1000, { proteinG: 150, carbG: 100, fatG: 20 }, locked, 'fat', 20)
    expect(result.rejected).toBe(false)
    expect(result.overflow).toBe(false)
    expect(result.macros.proteinG).toBe(150) // locked
    expect(result.macros.fatG).toBe(20)      // applied as-is
    expect(result.macros.carbG).toBe(55)     // round(220/4) = 55
  })

  test('overflow only when locked macros alone exceed budget — all values preserved', () => {
    // Both protein and carb locked, their sum alone > budget → overflow
    const locked: MacroLockState = { protein: true, carb: true, fat: false }
    // 150*4 + 200*4 = 600 + 800 = 1400 kcal > 1000 budget
    const result = redistributeMacros(1000, { proteinG: 150, carbG: 200, fatG: 50 }, locked, 'fat', 0)
    expect(result.overflow).toBe(true)
    expect(result.overflowBy).toBeGreaterThan(0)
    expect(result.macros.fatG).toBe(50)   // unlocked changed field — current value preserved
    expect(result.macros.proteinG).toBe(150)
    expect(result.macros.carbG).toBe(200)
  })

  test('overflow path — locked macros alone exceed budget when changed field set to 0', () => {
    // budget=500; protein locked at 150g = 600 kcal (exceeds budget)
    // fat → 0g: requestedG=0 ≤ maxChangedG=0 (accepted); remaining = 500-600-0 = -100 → overflow
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const result = redistributeMacros(500, { proteinG: 150, carbG: 100, fatG: 20 }, locked, 'fat', 0)
    expect(result.overflow).toBe(true)
    expect(result.rejected).toBe(false) // not rejected — overflow, not an impossible edit
    expect(result.macros.proteinG).toBe(150) // locked — preserved
    expect(result.macros.carbG).toBe(100)    // unlocked, non-changed — preserved
    expect(result.macros.fatG).toBe(20)      // changed field — preserved (current value)
  })
})

describe('redistributeMacros — all locked', () => {
  test('editing a locked macro when all are locked is immediately rejected — all unchanged', () => {
    // All macros locked → any edit to a locked field is rejected immediately
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, allLocked(), 'protein', 200)
    expect(result.macros.proteinG).toBe(150) // rejected — stays at current
    expect(result.macros.carbG).toBe(200)    // locked, unchanged
    expect(result.macros.fatG).toBe(70)      // locked, unchanged
    expect(result.overflow).toBe(false)
    expect(result.overflowBy).toBe(0)
  })

  test('with all locked, any edit is immediately rejected', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, allLocked(), 'protein', 100)
    expect(result.macros.proteinG).toBe(150) // rejected — stays at current
    expect(result.macros.carbG).toBe(200)
    expect(result.macros.fatG).toBe(70)
    expect(result.overflow).toBe(false)
    expect(result.overflowBy).toBe(0)
  })
})

describe('redistributeMacros — edge cases', () => {
  test('NaN new value is rejected — macros unchanged', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'protein', NaN)
    expect(result.rejected).toBe(true)
    expect(result.macros.proteinG).toBe(150) // unchanged
    expect(result.overflow).toBe(false)
  })

  test('negative new value is rejected — macros unchanged', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'carb', -50)
    expect(result.rejected).toBe(true)
    expect(result.macros.carbG).toBe(200) // unchanged
    expect(result.overflow).toBe(false)
  })

  test('overflowBy is 0 and rejected is false when there is no overflow', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'protein', 100)
    expect(result.overflow).toBe(false)
    expect(result.overflowBy).toBe(0)
    expect(result.rejected).toBe(false)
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

  test('Infinity new value is rejected — macros unchanged', () => {
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'fat', Infinity)
    expect(result.rejected).toBe(true)
    expect(result.macros.fatG).toBe(70) // unchanged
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
    expect(result.macros.proteinG).toBeGreaterThan(150) // scaled up
    expect(result.macros.carbG).toBeGreaterThan(200)
    expect(result.macros.fatG).toBeGreaterThan(67)
    // Total should be close to 2500 kcal
    const total = result.macros.proteinG * 4 + result.macros.carbG * 4 + result.macros.fatG * 9
    expect(total).toBeGreaterThan(2400)
    expect(total).toBeLessThanOrEqual(2500 + 9)
    expect(result.unchanged).toBe(false)
  })

  test('decreasing calories scales all macros down proportionally', () => {
    const macros: MacroGrams = { proteinG: 150, carbG: 200, fatG: 67 }
    const locked: MacroLockState = { protein: false, carb: false, fat: false }
    const result = rebalanceMacrosForNewCalories(1500, macros, locked)
    expect(result.macros.proteinG).toBeLessThan(150)
    expect(result.macros.carbG).toBeLessThan(200)
    expect(result.macros.fatG).toBeLessThanOrEqual(67)
    const total = result.macros.proteinG * 4 + result.macros.carbG * 4 + result.macros.fatG * 9
    expect(total).toBeLessThanOrEqual(1500 + 9)
    expect(result.unchanged).toBe(false)
  })
})

describe('rebalanceMacrosForNewCalories — with locked macros', () => {
  test('locked macros keep their gram values when calories change', () => {
    const macros: MacroGrams = { proteinG: 150, carbG: 200, fatG: 67 }
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const result = rebalanceMacrosForNewCalories(2500, macros, locked)
    expect(result.macros.proteinG).toBe(150) // locked — unchanged
    expect(result.macros.carbG).toBeGreaterThan(0) // scaled up from remaining
    expect(result.macros.fatG).toBeGreaterThan(0)
  })

  test('with two locked macros, only unlocked macro rebalances', () => {
    const macros: MacroGrams = { proteinG: 150, carbG: 200, fatG: 67 }
    const locked: MacroLockState = { protein: true, carb: true, fat: false }
    // locked kcal = 150*4 + 200*4 = 1400; remaining for fat at 2500 = 1100 → ~122g fat
    const result = rebalanceMacrosForNewCalories(2500, macros, locked)
    expect(result.macros.proteinG).toBe(150) // locked
    expect(result.macros.carbG).toBe(200)    // locked
    const expectedFatG = Math.round(1100 / 9) // ~122
    expect(result.macros.fatG).toBe(expectedFatG)
  })

  test('all macros locked → no change, unchanged true', () => {
    const macros: MacroGrams = { proteinG: 150, carbG: 200, fatG: 67 }
    const locked: MacroLockState = { protein: true, carb: true, fat: true }
    const result = rebalanceMacrosForNewCalories(2500, macros, locked)
    expect(result.macros).toEqual(macros)
    expect(result.unchanged).toBe(true)
  })

  test('locked macros exceeding new budget — unlocked keep current values, unchanged true', () => {
    // locked protein=400g (1600 kcal) in 1200 kcal budget → remaining < 0 → unlocked preserved
    const macros: MacroGrams = { proteinG: 400, carbG: 100, fatG: 50 }
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const result = rebalanceMacrosForNewCalories(1200, macros, locked)
    expect(result.macros.proteinG).toBe(400) // locked, stays even though it exceeds budget
    expect(result.macros.carbG).toBe(100)    // unlocked — keeps current value (not zeroed)
    expect(result.macros.fatG).toBe(50)      // unlocked — keeps current value (not zeroed)
    expect(result.unchanged).toBe(true)
  })

  test('locked macros exactly exhausting new budget — unlocked keep current values', () => {
    // locked protein=200g(800)+carb=100g(400) = 1200 kcal exactly; remaining=0 → preserve fat
    const macros: MacroGrams = { proteinG: 200, carbG: 100, fatG: 60 }
    const locked: MacroLockState = { protein: true, carb: true, fat: false }
    const result = rebalanceMacrosForNewCalories(1200, macros, locked)
    expect(result.macros.proteinG).toBe(200) // locked
    expect(result.macros.carbG).toBe(100)    // locked
    expect(result.macros.fatG).toBe(60)      // unlocked — preserved, not zeroed when remaining=0
    expect(result.unchanged).toBe(true)
  })
})

describe('rebalanceMacrosForNewCalories — edge cases', () => {
  test('all unlocked macros are 0 → distributes remaining equally', () => {
    const macros: MacroGrams = { proteinG: 0, carbG: 0, fatG: 0 }
    const locked: MacroLockState = { protein: false, carb: false, fat: false }
    const result = rebalanceMacrosForNewCalories(1200, macros, locked)
    // equal distribution: 400 kcal each → 100g protein, 100g carb, 44g fat
    expect(result.macros.proteinG).toBeGreaterThan(0)
    expect(result.macros.carbG).toBeGreaterThan(0)
    expect(result.macros.fatG).toBeGreaterThan(0)
  })

  test('scaling to tiny budget would zero a positive carb — returns original unchanged', () => {
    // carb=1g(4 kcal) dominates; new=1 kcal → carb share = 1 kcal → round(1/4)=0g
    // carb was 1g (positive) → zeroed → unchanged
    const macros: MacroGrams = { proteinG: 0, carbG: 1, fatG: 0 }
    const locked: MacroLockState = { protein: false, carb: false, fat: false }
    const result = rebalanceMacrosForNewCalories(1, macros, locked)
    expect(result.macros).toEqual(macros)
    expect(result.unchanged).toBe(true)
  })

  test('scaling where one unlocked macro would be zeroed — returns original unchanged', () => {
    // protein=0 (not positive), carb=200g, fat=10g; calorie drops from 2000→450
    // unlocked: protein share = 0 (0 kcal), carb share = 800/(800+90)≈450*0.899=405 kcal→101g
    // fat share = 90/(890)*450≈45 kcal→5g — both fine; protein starts at 0 → not a positive zeroed
    // But if fat = 1g (9 kcal) with 2000 budget → scaling to 100 kcal:
    // protein=100g(400), fat=1g(9), remaining budget 100 kcal shared proportionally:
    // protein portion = 400/409 * 100 = 97.8 kcal → 24g; fat portion = 9/409 * 100 = 2.2 kcal → 0g
    // fat is positive (1g) and would become 0 → reject
    const macros: MacroGrams = { proteinG: 100, carbG: 0, fatG: 1 }
    const locked: MacroLockState = { protein: false, carb: false, fat: false }
    const result = rebalanceMacrosForNewCalories(100, macros, locked)
    expect(result.macros).toEqual(macros)
    expect(result.unchanged).toBe(true)
  })
})

// ─── applyPresetRespectingLocks ───────────────────────────────────────────────

describe('applyPresetRespectingLocks — normal application', () => {
  const none: MacroLockState = { protein: false, carb: false, fat: false }

  test('no locks → applies preset split to full calorie budget', () => {
    // maintenance: 30P / 30F / 40C at 2000 kcal
    // protein = round(2000*0.30/4) = 150g, fat = round(2000*0.30/9) = 67g
    const macros: MacroGrams = { proteinG: 50, carbG: 50, fatG: 20 }
    const { macros: out, rejected } = applyPresetRespectingLocks('maintenance', 2000, macros, none)
    expect(rejected).toBe(false)
    expect(out.proteinG).toBe(150)
    expect(out.fatG).toBe(67)
  })

  test('locked protein is preserved; unlocked macros receive the preset split of remaining budget', () => {
    // protein locked at 180g (720 kcal); remaining = 2000-720 = 1280 kcal
    // maintenance unlocked: carb(40%) and fat(30%) → totalPct=70; carb=4/7, fat=3/7
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const macros: MacroGrams = { proteinG: 180, carbG: 100, fatG: 50 }
    const { macros: out, rejected } = applyPresetRespectingLocks('maintenance', 2000, macros, locked)
    expect(rejected).toBe(false)
    expect(out.proteinG).toBe(180) // locked — unchanged
    expect(out.carbG).toBeGreaterThan(0)
    expect(out.fatG).toBeGreaterThan(0)
  })

  test('all macros locked → no change, not rejected', () => {
    const locked: MacroLockState = { protein: true, carb: true, fat: true }
    const macros: MacroGrams = { proteinG: 150, carbG: 200, fatG: 67 }
    const { macros: out, rejected } = applyPresetRespectingLocks('weight_loss', 2000, macros, locked)
    expect(rejected).toBe(false)
    expect(out).toEqual(macros)
  })
})

describe('applyPresetRespectingLocks — rejection cases', () => {
  test('locked macros exhaust budget (remaining <= 0) → rejected, macros unchanged', () => {
    // protein locked at 500g = 2000 kcal exactly, leaving 0 for carb and fat
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const macros: MacroGrams = { proteinG: 500, carbG: 100, fatG: 50 }
    const { macros: out, rejected } = applyPresetRespectingLocks('maintenance', 2000, macros, locked)
    expect(rejected).toBe(true)
    expect(out).toEqual(macros)
  })

  test('locked macros exceed budget → rejected, macros unchanged', () => {
    // protein locked at 600g = 2400 kcal > 2000 budget
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const macros: MacroGrams = { proteinG: 600, carbG: 100, fatG: 50 }
    const { macros: out, rejected } = applyPresetRespectingLocks('maintenance', 2000, macros, locked)
    expect(rejected).toBe(true)
    expect(out).toEqual(macros)
  })

  test('positive unlocked macro rounds to zero under preset → rejected, macros unchanged', () => {
    // fat=10g locked, remaining=10 kcal; endurance preset: protein=20%, carb=55%
    // protein share ≈ 10 * (20/75) = 2.7 kcal → round(2.7/4) = 1g (ok)
    // carb share ≈ 10 * (55/75) = 7.3 kcal → round(7.3/4) = 2g (ok)
    // Let's construct a case where fat share is tiny:
    // protein locked at 199g (796 kcal), remaining = 200 kcal
    // weight_loss preset unlocked: carb(30%) + fat(30%) → equal split = 100 kcal each
    // fat = round(100/9) = 11g (fine). Let's try remaining=5 kcal:
    // protein locked at 498g (1992 kcal) in 2000 budget → remaining = 8 kcal
    // unlocked carb(30%) + fat(30%): each gets 4 kcal → carb=round(4/4)=1g, fat=round(4/9)=0g
    // fat was 50g (positive) → zeroed → rejected
    const locked: MacroLockState = { protein: true, carb: false, fat: false }
    const macros: MacroGrams = { proteinG: 498, carbG: 20, fatG: 50 }
    const { macros: out, rejected } = applyPresetRespectingLocks('weight_loss', 2000, macros, locked)
    expect(rejected).toBe(true)
    expect(out).toEqual(macros)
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
    expect(result.rejected).toBe(false)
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

  test('protein set to full budget (500g) is rejected — would zero positive carb and fat bystanders', () => {
    // protein=500g → 2000 kcal exactly; remaining=0; carb(200g→0) and fat(70g→0) are positive bystanders → rejected
    const result = redistributeMacros(2000, { proteinG: 150, carbG: 200, fatG: 70 }, none, 'protein', 500)
    expect(result.rejected).toBe(true)
    expect(result.macros).toEqual({ proteinG: 150, carbG: 200, fatG: 70 }) // all unchanged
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
