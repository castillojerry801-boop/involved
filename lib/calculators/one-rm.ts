// One-rep max calculator utilities for the Fitness Calculator Hub.
//
// The Epley estimation formula lives in lib/training/one-rm.ts and is
// reused here unchanged. This module adds unit conversion and a training
// percentage table for display and separate comparison-only formulas.
//
// IMPORTANT: Estimates produced by this module are statistical approximations.
// They must never be presented as safe maximal lifting targets.

import { estimated1RM, isValid1RMEstimate } from '@/lib/training/one-rm'

export { estimated1RM, isValid1RMEstimate }

export const KG_TO_LBS = 2.20462
export const LBS_TO_KG = 1 / KG_TO_LBS

// ─── Types ────────────────────────────────────────────────────────────────────

export type WeightUnit = 'kg' | 'lbs'

export type FormulaTag = 'epley' | 'brzycki' | 'lander'

export interface FormulaEstimate {
  formula:  FormulaTag
  label:    string
  valueKg:  number
  valueLbs: number
}

export interface FormulaComparison {
  estimates:   FormulaEstimate[]
  rangeMinKg:  number
  rangeMaxKg:  number
  rangeMinLbs: number
  rangeMaxLbs: number
  /** true for 11–12 reps: only Epley available, uncertainty is higher */
  uncertainty: boolean
}

export interface OneRMInput {
  weight: number
  unit:   WeightUnit
  reps:   number
}

export interface OneRMResult {
  oneRMKg:  number
  oneRMLbs: number
}

export type OneRMOutcome =
  | { ok: true }  & OneRMResult
  | { ok: false; reason: string; message: string }

export interface TrainingPercentageRow {
  percent:  number
  label:    string
  weightKg: number
  weightLbs: number
  repRange: string
}

// ─── Reference table (percent → approximate rep range) ────────────────────────
// Based on the %1RM–rep range relationship from the NSCA Strength Training
// reference. Ranges are approximations; individual response varies.

const PERCENTAGE_TABLE: Array<{ percent: number; repRange: string }> = [
  { percent: 100, repRange: '1 rep'       },
  { percent:  95, repRange: '~2–3 reps'   },
  { percent:  90, repRange: '~3–4 reps'   },
  { percent:  85, repRange: '~5–6 reps'   },
  { percent:  80, repRange: '~7–8 reps'   },
  { percent:  75, repRange: '~9–10 reps'  },
  { percent:  70, repRange: '~11–12 reps' },
  { percent:  65, repRange: '~13–15 reps' },
  { percent:  60, repRange: '~16–20 reps' },
]

// ─── Unit conversion helpers ─────────────────────────────────────────────────

export function kgToLbs(kg: number): number {
  return Math.round(kg * KG_TO_LBS * 10) / 10
}

export function lbsToKg(lbs: number): number {
  return Math.round((lbs / KG_TO_LBS) * 100) / 100
}

// ─── Core calculator ─────────────────────────────────────────────────────────

// Bound arithmetic to the precision used for display and conversion.
function validDisplayWeight(value: number): boolean {
  return Number.isFinite(value) && value > 0 && Number.isSafeInteger(Math.round(value * 100)) && Math.round(value * 10) > 0
}
function invalidWeightResult(): OneRMOutcome {
  return { ok: false, reason: 'invalid_weight', message: 'Weight is outside the supported calculation range.' }
}

/**
 * Estimate 1RM from a lifted weight and rep count, with unit handling.
 *
 * When reps === 1 the lifted weight is the observed single-rep weight; the Epley formula
 * returns it unchanged (no upward extrapolation). This is by design: there is
 * no basis for projecting a higher 1RM from a single observed rep.
 *
 * Rejects inputs outside the reliable range of the Epley formula (1–12 reps).
 * Also rejects non-positive weight and non-positive rep counts.
 */
export function calcOneRM(input: OneRMInput): OneRMOutcome {
  const { weight, unit, reps } = input

  if (!isFinite(weight) || weight <= 0) {
    return { ok: false, reason: 'invalid_weight', message: 'Weight must be a positive number.' }
  }
  if (!isFinite(reps) || !Number.isInteger(reps) || reps <= 0) {
    return { ok: false, reason: 'invalid_reps', message: 'Reps must be a positive whole number.' }
  }
  if (!isValid1RMEstimate(reps)) {
    return {
      ok:      false,
      reason:  'reps_out_of_range',
      message: `The Epley formula is reliable for 1–12 reps. ${reps} reps is outside this range.`,
    }
  }

  const weightKg = unit === 'lbs' ? lbsToKg(weight) : weight
  if (!validDisplayWeight(weightKg)) return invalidWeightResult()
  const oneRMKg  = estimated1RM(weightKg, reps)
  const oneRMLbs = kgToLbs(oneRMKg)

  if (!validDisplayWeight(oneRMKg) || !validDisplayWeight(oneRMLbs)) return invalidWeightResult()
  return { ok: true, oneRMKg, oneRMLbs }
}

/**
 * Generate a training percentage table from an estimated 1RM (in kg).
 *
 * Returns rows at standard training percentages with both kg and lbs values.
 * All weight values are rounded to one decimal place for display.
 */
export function trainingPercentages(oneRMKg: number): TrainingPercentageRow[] {
  if (!validDisplayWeight(oneRMKg) || !validDisplayWeight(kgToLbs(oneRMKg))) return []

  return PERCENTAGE_TABLE.map(({ percent, repRange }) => {
    const weightKg  = Math.round((oneRMKg * (percent / 100)) * 10) / 10
    const weightLbs = kgToLbs(weightKg)
    return {
      percent,
      label:    `${percent}%`,
      weightKg,
      weightLbs,
      repRange,
    }
  })
}

// ─── Additive formula comparison (Brzycki + Lander) ──────────────────────────
//
// For comparison only — not safe lift targets. Valid range: 2–10 reps each.
//
// Brzycki (1993): weight × 36 / (37 − reps)
//   Brzycki M. Strength Testing — Predicting a One-Rep Max from Reps-to-Fatigue.
//   JOPERD 1993;64(1):88–90.
//   Reliable range: 2–10 reps (denominator approaches 0 near reps = 37).
//
// Lander coefficients cited in:
//   Reynolds JM, Gordon TJ, Robergs RA. Prediction of one repetition maximum
//   strength from multiple repetition maximum testing and anthropometry.
//   J Strength Cond Res. 2006;20(3):584–592. PMID 16937972.

/**
 * Brzycki 1RM estimate. Returns null for inputs outside the valid range (2–10 reps,
 * positive display-safe weight) or if the computed result fails the same check.
 */
export function brzycki1RM(weightKg: number, reps: number): number | null {
  if (!validDisplayWeight(weightKg) || !Number.isInteger(reps) || reps < 2 || reps > 10) return null
  const estimate = Math.round(weightKg * (36 / (37 - reps)) * 100) / 100
  return validDisplayWeight(estimate) && validDisplayWeight(kgToLbs(estimate)) ? estimate : null
}

/**
 * Lander 1RM estimate. Returns null for inputs outside the valid range (2–10 reps,
 * positive display-safe weight) or if the computed result fails the same check.
 */
export function lander1RM(weightKg: number, reps: number): number | null {
  if (!validDisplayWeight(weightKg) || !Number.isInteger(reps) || reps < 2 || reps > 10) return null
  const estimate = Math.round(weightKg * (100 / (101.3 - 2.67123 * reps)) * 100) / 100
  return validDisplayWeight(estimate) && validDisplayWeight(kgToLbs(estimate)) ? estimate : null
}

/**
 * Returns a formula comparison for reps 2–12.
 * - 2–10: Epley, Brzycki, Lander with range of estimates
 * - 11–12: Epley only, uncertainty flag set
 * - reps = 1 or > 12: returns null (caller handles single-rep display)
 *
 * Input weight must be in kg. Returns null for invalid inputs or any
 * computed estimate outside the display-safe range.
 */
export function compareFormulas(weightKg: number, reps: number): FormulaComparison | null {
  if (!validDisplayWeight(weightKg)) return null
  if (!Number.isInteger(reps) || reps < 2 || reps > 12) return null

  const epleyKg = estimated1RM(weightKg, reps)
  if (!validDisplayWeight(epleyKg) || !validDisplayWeight(kgToLbs(epleyKg))) return null
  const estimates: FormulaEstimate[] = [
    { formula: 'epley', label: 'Epley', valueKg: epleyKg, valueLbs: kgToLbs(epleyKg) },
  ]

  const uncertainty = reps > 10

  if (!uncertainty) {
    const brzyckiKg = brzycki1RM(weightKg, reps)
    const landerKg  = lander1RM(weightKg, reps)
    if (brzyckiKg == null || landerKg == null) return null
    estimates.push(
      { formula: 'brzycki', label: 'Brzycki', valueKg: brzyckiKg, valueLbs: kgToLbs(brzyckiKg) },
      { formula: 'lander',  label: 'Lander',  valueKg: landerKg,  valueLbs: kgToLbs(landerKg)  },
    )
  }

  const values      = estimates.map(e => e.valueKg)
  const rangeMinKg  = Math.min(...values)
  const rangeMaxKg  = Math.max(...values)
  const rangeMinLbs = kgToLbs(rangeMinKg)
  const rangeMaxLbs = kgToLbs(rangeMaxKg)

  return { estimates, rangeMinKg, rangeMaxKg, rangeMinLbs, rangeMaxLbs, uncertainty }
}
