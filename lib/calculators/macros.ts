// Calorie-to-macro allocation using standard energy density constants.
// 4 kcal/g protein · 4 kcal/g carbohydrate · 9 kcal/g fat
//
// Functions are pure and produce no side effects.
// Callers are responsible for validating that inputs are within
// reasonable nutritional ranges before persisting results.

export type MacroGoal = 'weight_loss' | 'maintenance' | 'muscle_gain' | 'endurance'

export const MACRO_GOAL_LABELS: Record<MacroGoal, string> = {
  weight_loss: 'Weight loss',
  maintenance: 'Maintenance',
  muscle_gain: 'Muscle gain',
  endurance:   'Endurance',
}

export interface MacroSplit {
  proteinPct: number
  fatPct:     number
  carbPct:    number
}

// Preset macro percentage splits. Each triple sums to exactly 100.
// These are adjustable starting points, not medical recommendations.
export const MACRO_SPLITS: Record<MacroGoal, MacroSplit> = {
  weight_loss: { proteinPct: 40, fatPct: 30, carbPct: 30 },
  maintenance: { proteinPct: 30, fatPct: 30, carbPct: 40 },
  muscle_gain: { proteinPct: 35, fatPct: 25, carbPct: 40 },
  endurance:   { proteinPct: 20, fatPct: 25, carbPct: 55 },
}

export const KCAL_PER_PROTEIN  = 4
export const KCAL_PER_CARB     = 4
export const KCAL_PER_FAT      = 9

export interface MacroTargets {
  calories:      number
  proteinG:      number
  carbohydrateG: number
  fatG:          number
  // The split percentages used to derive these grams.
  proteinPct: number
  fatPct:     number
  carbPct:    number
}

export type MacroResult =
  | { ok: true;  targets: MacroTargets }
  | { ok: false; reason: string; message: string }

// ─── Input validation ────────────────────────────────────────────────────────

function isValidCalories(cal: number): boolean {
  return isFinite(cal) && cal > 0
}

function isValidPct(pct: number): boolean {
  return isFinite(pct) && pct >= 0 && pct <= 100
}

// ─── Core allocation ─────────────────────────────────────────────────────────

/**
 * Allocate grams from a total calorie target using a percentage split.
 *
 * Protein and fat grams are derived first (anchors), then carbohydrates
 * absorb the remaining calorie slack so that rounding does not compound
 * across all three macros.
 *
 * Negative carbohydrate results are clamped to 0 — this can occur when
 * extreme splits (e.g. very high fat + protein) leave no calorie room.
 */
function allocate(
  calories:   number,
  proteinPct: number,
  fatPct:     number,
  carbPct:    number,
): MacroTargets {
  const proteinG      = Math.round((calories * proteinPct / 100) / KCAL_PER_PROTEIN)
  const fatG          = Math.round((calories * fatPct     / 100) / KCAL_PER_FAT)
  const carbCalSlack  = calories - proteinG * KCAL_PER_PROTEIN - fatG * KCAL_PER_FAT
  const carbohydrateG = Math.max(0, Math.round(carbCalSlack / KCAL_PER_CARB))

  return { calories, proteinG, carbohydrateG, fatG, proteinPct, fatPct, carbPct }
}

/**
 * Suggest macro gram targets for a given calorie goal and preset.
 *
 * Rejects zero, negative, non-finite, and unreasonably extreme calorie
 * values — callers must provide a valid positive number.
 */
export function suggestMacros(calories: number, goal: MacroGoal): MacroResult {
  if (!isValidCalories(calories)) {
    return { ok: false, reason: 'invalid_calories', message: 'Calories must be a positive finite number.' }
  }
  if (calories < 400) {
    return {
      ok:      false,
      reason:  'calories_too_low',
      message: 'Calorie target is too low to distribute meaningfully across macros.',
    }
  }
  if (calories > 15000) {
    return {
      ok:      false,
      reason:  'calories_too_high',
      message: 'Calorie target exceeds the supported range of 15 000 kcal.',
    }
  }

  const split = MACRO_SPLITS[goal]
  return { ok: true, targets: allocate(calories, split.proteinPct, split.fatPct, split.carbPct) }
}

/**
 * Validate that three macro percentages are non-negative and sum to exactly 100.
 */
export function validateMacroSplit(
  proteinPct: number,
  fatPct:     number,
  carbPct:    number,
): boolean {
  return (
    isValidPct(proteinPct) &&
    isValidPct(fatPct)     &&
    isValidPct(carbPct)    &&
    proteinPct + fatPct + carbPct === 100
  )
}

/**
 * Allocate macro grams from calories and caller-supplied percentage splits.
 *
 * Use `validateMacroSplit` to guard inputs before calling this function.
 * Returns an error if the split does not total 100 or calories are invalid.
 */
export function macrosFromSplit(
  calories:   number,
  proteinPct: number,
  fatPct:     number,
  carbPct:    number,
): MacroResult {
  if (!validateMacroSplit(proteinPct, fatPct, carbPct)) {
    return {
      ok:      false,
      reason:  'invalid_split',
      message: 'Macro percentages must each be non-negative and total exactly 100.',
    }
  }
  if (!isValidCalories(calories)) {
    return { ok: false, reason: 'invalid_calories', message: 'Calories must be a positive finite number.' }
  }

  return { ok: true, targets: allocate(calories, proteinPct, fatPct, carbPct) }
}

/**
 * Check whether the macro gram values in a MacroTargets object are consistent
 * with its declared calorie value, within a rounding tolerance of ±10 kcal.
 *
 * Useful for displaying a consistency note in the UI.
 */
export function macroCalorieConsistency(targets: MacroTargets): {
  impliedCalories: number
  withinTolerance: boolean
} {
  const impliedCalories =
    targets.proteinG * KCAL_PER_PROTEIN +
    targets.carbohydrateG * KCAL_PER_CARB +
    targets.fatG * KCAL_PER_FAT

  return {
    impliedCalories,
    withinTolerance: Math.abs(impliedCalories - targets.calories) <= 10,
  }
}

// ─── Interactive macro calculator additions ───────────────────────────────────
// Used by Mode B (fixed grams → auto-calculate calories) and
// Mode A (fixed calories, with per-macro locking and redistribution).

export type MacroField = 'protein' | 'carb' | 'fat'

export interface MacroGrams {
  proteinG: number
  carbG:    number
  fatG:     number
}

export interface MacroLockState {
  protein: boolean
  carb:    boolean
  fat:     boolean
}

export interface RedistributeResult {
  macros:     MacroGrams
  overflow:   boolean
  overflowBy: number  // positive = kcal over budget; 0 when no overflow
}

/** Convert a calorie percentage to grams using the macro's energy density. */
export function calcGramsFromPct(calories: number, pct: number, kcalPerG: number): number {
  if (!isFinite(calories) || calories <= 0 || !isFinite(pct) || pct < 0 || !isFinite(kcalPerG) || kcalPerG <= 0) return 0
  return Math.max(0, Math.round((calories * pct / 100) / kcalPerG))
}

/** Total calories implied by gram values using 4/4/9 kcal/g. */
export function calcCaloriesFromGrams(
  proteinG: number,
  carbG:    number,
  fatG:     number,
): number {
  return Math.round(
    (isFinite(proteinG) ? proteinG : 0) * KCAL_PER_PROTEIN +
    (isFinite(carbG)    ? carbG    : 0) * KCAL_PER_CARB +
    (isFinite(fatG)     ? fatG     : 0) * KCAL_PER_FAT,
  )
}

/** Per-macro calorie contributions and their sum. */
export function macroCalorieContributions(
  proteinG: number,
  carbG:    number,
  fatG:     number,
): { proteinKcal: number; carbKcal: number; fatKcal: number; totalKcal: number } {
  const proteinKcal = Math.round((isFinite(proteinG) ? proteinG : 0) * KCAL_PER_PROTEIN)
  const carbKcal    = Math.round((isFinite(carbG)    ? carbG    : 0) * KCAL_PER_CARB)
  const fatKcal     = Math.round((isFinite(fatG)     ? fatG     : 0) * KCAL_PER_FAT)
  return { proteinKcal, carbKcal, fatKcal, totalKcal: proteinKcal + carbKcal + fatKcal }
}

/**
 * Mode A redistribution: apply an edit to `changed`, preserve locked fields,
 * and proportionally distribute remaining calories to unlocked non-changed fields.
 *
 * NaN / Infinity in newValueG is treated as 0.
 *
 * When the requested value would leave insufficient budget for locked macros,
 * the edit is clamped to the maximum that fits — other macros are never
 * destructively zeroed. Only when locked macros alone exceed the calorie budget
 * is overflow: true returned (the user must unlock a macro to resolve it).
 */
export function redistributeMacros(
  calories:  number,
  current:   MacroGrams,
  locked:    MacroLockState,
  changed:   MacroField,
  newValueG: number,
): RedistributeResult {
  const result: MacroGrams = { ...current }
  const safeNew = isFinite(newValueG) ? Math.max(0, newValueG) : 0

  const kcalPerGOfChanged =
    changed === 'fat'  ? KCAL_PER_FAT  :
    changed === 'carb' ? KCAL_PER_CARB :
                         KCAL_PER_PROTEIN

  // kcal consumed by locked fields (the edited field is never counted as locked here)
  const lockedKcal =
    (locked.protein && changed !== 'protein' ? (isFinite(current.proteinG) ? current.proteinG : 0) * KCAL_PER_PROTEIN : 0) +
    (locked.carb    && changed !== 'carb'    ? (isFinite(current.carbG)    ? current.carbG    : 0) * KCAL_PER_CARB    : 0) +
    (locked.fat     && changed !== 'fat'     ? (isFinite(current.fatG)     ? current.fatG     : 0) * KCAL_PER_FAT     : 0)

  // Clamp the edit so locked + changed never exceed the budget.
  const maxChangedG = Math.max(0, Math.floor((calories - lockedKcal) / kcalPerGOfChanged))
  const clampedG = Math.min(Math.round(safeNew), maxChangedG)

  if (changed === 'protein') result.proteinG = clampedG
  if (changed === 'carb')    result.carbG    = clampedG
  if (changed === 'fat')     result.fatG     = clampedG

  const changedKcal = clampedG * kcalPerGOfChanged
  const remaining = calories - lockedKcal - changedKcal  // ≥ 0 after clamping (unless lockedKcal > calories)

  // Edge case: locked macros alone exceed the budget — user must unlock to resolve.
  if (remaining < 0) {
    const unlocked: MacroField[] = []
    if (!locked.protein && changed !== 'protein') unlocked.push('protein')
    if (!locked.carb    && changed !== 'carb')    unlocked.push('carb')
    if (!locked.fat     && changed !== 'fat')     unlocked.push('fat')
    for (const f of unlocked) {
      if (f === 'protein') result.proteinG = 0
      if (f === 'carb')    result.carbG    = 0
      if (f === 'fat')     result.fatG     = 0
    }
    const actual = result.proteinG * KCAL_PER_PROTEIN + result.carbG * KCAL_PER_CARB + result.fatG * KCAL_PER_FAT
    return { macros: result, overflow: true, overflowBy: Math.round(actual - calories) }
  }

  const unlocked: MacroField[] = []
  if (!locked.protein && changed !== 'protein') unlocked.push('protein')
  if (!locked.carb    && changed !== 'carb')    unlocked.push('carb')
  if (!locked.fat     && changed !== 'fat')     unlocked.push('fat')

  if (unlocked.length === 0) {
    const actual = result.proteinG * KCAL_PER_PROTEIN + result.carbG * KCAL_PER_CARB + result.fatG * KCAL_PER_FAT
    const over = actual - calories
    return { macros: result, overflow: over > 0, overflowBy: Math.max(0, Math.round(over)) }
  }

  const getKcalG = (f: MacroField) => f === 'fat' ? KCAL_PER_FAT : (f === 'carb' ? KCAL_PER_CARB : KCAL_PER_PROTEIN)

  if (unlocked.length === 1) {
    const f = unlocked[0]
    const grams = Math.max(0, Math.round(remaining / getKcalG(f)))
    if (f === 'protein') result.proteinG = grams
    if (f === 'carb')    result.carbG    = grams
    if (f === 'fat')     result.fatG     = grams
    return { macros: result, overflow: false, overflowBy: 0 }
  }

  // 2 unlocked fields — distribute proportionally by their pre-edit calorie share
  const getCurrentKcal = (f: MacroField) =>
    f === 'protein' ? (isFinite(current.proteinG) ? current.proteinG : 0) * KCAL_PER_PROTEIN :
    f === 'carb'    ? (isFinite(current.carbG)    ? current.carbG    : 0) * KCAL_PER_CARB    :
                      (isFinite(current.fatG)     ? current.fatG     : 0) * KCAL_PER_FAT
  const [a, b] = unlocked
  const aKcal = getCurrentKcal(a), bKcal = getCurrentKcal(b)
  const totalCurrent = aKcal + bKcal
  const aRemaining = totalCurrent === 0 ? remaining / 2 : remaining * (aKcal / totalCurrent)
  const bRemaining = totalCurrent === 0 ? remaining / 2 : remaining * (bKcal / totalCurrent)
  const aG = Math.max(0, Math.round(aRemaining / getKcalG(a)))
  const bG = Math.max(0, Math.round(bRemaining / getKcalG(b)))
  if (a === 'protein') result.proteinG = aG
  if (a === 'carb')    result.carbG    = aG
  if (a === 'fat')     result.fatG     = aG
  if (b === 'protein') result.proteinG = bG
  if (b === 'carb')    result.carbG    = bG
  if (b === 'fat')     result.fatG     = bG

  return { macros: result, overflow: false, overflowBy: 0 }
}

/**
 * Rebalance unlocked macros when the calorie target changes.
 * Locked macros keep their current gram values; unlocked macros are scaled
 * proportionally to absorb the new remaining budget.
 */
export function rebalanceMacrosForNewCalories(
  newCalories: number,
  current:     MacroGrams,
  locked:      MacroLockState,
): MacroGrams {
  const result: MacroGrams = { ...current }

  const lockedKcal =
    (locked.protein ? (isFinite(current.proteinG) ? current.proteinG : 0) * KCAL_PER_PROTEIN : 0) +
    (locked.carb    ? (isFinite(current.carbG)    ? current.carbG    : 0) * KCAL_PER_CARB    : 0) +
    (locked.fat     ? (isFinite(current.fatG)     ? current.fatG     : 0) * KCAL_PER_FAT     : 0)

  const remaining = Math.max(0, newCalories - lockedKcal)

  const unlocked: MacroField[] = []
  if (!locked.protein) unlocked.push('protein')
  if (!locked.carb)    unlocked.push('carb')
  if (!locked.fat)     unlocked.push('fat')

  if (unlocked.length === 0) return result

  const getKcalG = (f: MacroField) => f === 'fat' ? KCAL_PER_FAT : (f === 'carb' ? KCAL_PER_CARB : KCAL_PER_PROTEIN)
  const getCurrentKcal = (f: MacroField) =>
    f === 'protein' ? (isFinite(current.proteinG) ? current.proteinG : 0) * KCAL_PER_PROTEIN :
    f === 'carb'    ? (isFinite(current.carbG)    ? current.carbG    : 0) * KCAL_PER_CARB    :
                      (isFinite(current.fatG)     ? current.fatG     : 0) * KCAL_PER_FAT

  const totalUnlockedKcal = unlocked.reduce((sum, f) => sum + getCurrentKcal(f), 0)

  for (const f of unlocked) {
    const fKcal = getCurrentKcal(f)
    const share = totalUnlockedKcal === 0
      ? remaining / unlocked.length
      : remaining * (fKcal / totalUnlockedKcal)
    const grams = Math.max(0, Math.round(share / getKcalG(f)))
    if (f === 'protein') result.proteinG = grams
    if (f === 'carb')    result.carbG    = grams
    if (f === 'fat')     result.fatG     = grams
  }

  return result
}
