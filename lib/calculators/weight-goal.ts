// Weight-goal timeline estimator.
//
// Linear projection of weeks to a target weight given a weekly rate of change.
// Real weight change is nonlinear — these estimates are illustrative only.
// This module does not make medical recommendations or apply to users under 18,
// or to people who are pregnant or breastfeeding.

export type WeightGoalDirection = 'loss' | 'gain' | 'maintain'

export type WeightGoalErrorReason =
  | 'invalid_current_weight'
  | 'invalid_goal_weight'
  | 'invalid_rate'
  | 'invalid_start_date'
  | 'rate_too_high'
  | 'missing_height'
  | 'underweight_goal'

// Weekly-rate options in kg; UI converts to the display unit.
// Loss allows up to 1.0 kg/week; gain is capped at 0.5 kg/week.
export const LOSS_RATE_OPTIONS_KG: ReadonlyArray<number> = [0.125, 0.25, 0.5, 0.75, 1.0]
export const GAIN_RATE_OPTIONS_KG: ReadonlyArray<number> = [0.125, 0.25, 0.5]
// Backward-compat alias
export const RATE_OPTIONS_KG = LOSS_RATE_OPTIONS_KG

// Conservative direction-specific weekly rate caps enforced by the library.
// These match the maximums in LOSS_RATE_OPTIONS_KG and GAIN_RATE_OPTIONS_KG.
export const MAX_LOSS_RATE_KG = 1.0
export const MAX_GAIN_RATE_KG = 0.5

// Goal weights producing a BMI below this threshold are rejected as potentially
// unsafe when a height is provided.
export const BMI_UNDERWEIGHT_THRESHOLD = 18.5

// Treat differences smaller than this as "already at goal" to avoid
// floating-point noise generating a spurious week.
// All three helpers use the same boundary: absDiff <= MAINTAIN_THRESHOLD → maintain.
const MAINTAIN_THRESHOLD = 0.05

export interface WeightGoalResult {
  direction:      WeightGoalDirection
  weightDiffKg:   number   // absolute difference
  weeks:          number   // ceiling division — 0 when already at goal
  projectedDate:  Date     // today + weeks × 7 days
}

export type WeightGoalOutcome =
  | ({ ok: true }  & WeightGoalResult)
  | ({ ok: false } & { reason: WeightGoalErrorReason; message: string })

export interface WeightMilestone {
  percent:        number
  label:          string
  weightKg:       number
  estimatedWeeks: number
  estimatedDate:  Date
}

export interface WeightGoalProjectionRow {
  week:     number
  weightKg: number
  date:     Date
}

const MILESTONE_PERCENTS = [25, 50, 75, 100] as const

export const MAX_PROJECTION_ROWS = 104

function isValidWeight(kg: number): boolean {
  return isFinite(kg) && kg > 0 && kg <= 500
}

function isValidRate(kgPerWeek: number): boolean {
  return isFinite(kgPerWeek) && kgPerWeek > 0 && kgPerWeek <= 10
}

export function isValidHeightCm(cm: number): boolean {
  return Number.isFinite(cm) && cm >= 50 && cm <= 300
}

/**
 * Estimate weeks and projected date to reach a weight goal.
 *
 * All inputs in kg; the `today` parameter lets callers pin the reference date.
 *
 * Enforces conservative direction-specific rate caps:
 *   weight loss  — max MAX_LOSS_RATE_KG kg/week
 *   weight gain  — max MAX_GAIN_RATE_KG kg/week
 *
 * When `heightCm` is provided and valid, rejects goal weights that would result
 * in a BMI below BMI_UNDERWEIGHT_THRESHOLD (18.5).
 *
 * Rejects rates that produce a non-finite number of weeks or a projected date
 * outside the representable JavaScript Date range.
 */
export function calcWeightGoalTimeline(
  currentWeightKg: number,
  goalWeightKg:    number,
  weeklyRateKg:    number,
  today:           Date = new Date(),
  heightCm?:       number,
): WeightGoalOutcome {
  // Validate the reference date first — no silent fallback to today.
  if (!Number.isFinite(today.getTime())) {
    return {
      ok: false, reason: 'invalid_start_date',
      message: 'Start date is not a valid date.',
    }
  }
  if (!isValidWeight(currentWeightKg)) {
    return {
      ok: false, reason: 'invalid_current_weight',
      message: 'Current weight must be a positive number up to 500 kg.',
    }
  }
  if (!isValidWeight(goalWeightKg)) {
    return {
      ok: false, reason: 'invalid_goal_weight',
      message: 'Goal weight must be a positive number up to 500 kg.',
    }
  }
  if (!isValidRate(weeklyRateKg)) {
    return {
      ok: false, reason: 'invalid_rate',
      message: 'Weekly rate must be a positive number.',
    }
  }

  const diff    = goalWeightKg - currentWeightKg
  const absDiff = Math.abs(diff)
  const direction: WeightGoalDirection =
    diff < -MAINTAIN_THRESHOLD ? 'loss' : diff > MAINTAIN_THRESHOLD ? 'gain' : 'maintain'

  // Maintain means no weight change — BMI screening is irrelevant.
  if (direction === 'maintain') {
    return { ok: true, direction, weightDiffKg: 0, weeks: 0, projectedDate: new Date(today) }
  }

  // Centralized conservative direction-specific rate caps.
  if (direction === 'loss' && weeklyRateKg > MAX_LOSS_RATE_KG) {
    return {
      ok: false, reason: 'rate_too_high',
      message: `Weekly rate for weight loss must not exceed ${MAX_LOSS_RATE_KG} kg/week.`,
    }
  }
  if (direction === 'gain' && weeklyRateKg > MAX_GAIN_RATE_KG) {
    return {
      ok: false, reason: 'rate_too_high',
      message: `Weekly rate for weight gain must not exceed ${MAX_GAIN_RATE_KG} kg/week.`,
    }
  }

  // Height is required for all non-maintain directions so that BMI screening is
  // never bypassed — missing or out-of-range values are both rejected.
  if (heightCm == null || !isValidHeightCm(heightCm)) {
    return {
      ok: false, reason: 'missing_height',
      message: 'Height is required. Enter a value between 50 and 300 cm (20–118 in) to screen for unsafe goals.',
    }
  }

  const heightM = heightCm / 100
  const goalBmi = goalWeightKg / (heightM * heightM)
  if (goalBmi < BMI_UNDERWEIGHT_THRESHOLD) {
    return {
      ok: false, reason: 'underweight_goal',
      message: `The goal weight corresponds to an estimated BMI of ${goalBmi.toFixed(1)}, which is below the healthy range (${BMI_UNDERWEIGHT_THRESHOLD}). BMI is a screening measure, not a diagnosis — consult a healthcare provider before pursuing this goal.`,
    }
  }

  const weeks = Math.ceil(absDiff / weeklyRateKg)
  // Guard: a subnormal rate can produce Infinity weeks; a very small but finite rate
  // can produce a week count that overflows the JavaScript Date range (±100 million days).
  if (!Number.isFinite(weeks)) {
    return {
      ok: false, reason: 'invalid_rate',
      message: 'The weekly rate is too small to compute a representable timeline.',
    }
  }

  const projectedDate = new Date(today)
  projectedDate.setDate(projectedDate.getDate() + weeks * 7)
  if (!Number.isFinite(projectedDate.getTime())) {
    return {
      ok: false, reason: 'invalid_rate',
      message: 'The rate would produce a timeline too long to represent as a projected date.',
    }
  }

  return { ok: true, direction, weightDiffKg: absDiff, weeks, projectedDate }
}

/**
 * Calculate milestone weights at 25%, 50%, 75%, and 100% of the planned change.
 * Returns an empty array when inputs are invalid or the goal is to maintain.
 * Uses the same MAINTAIN_THRESHOLD boundary as calcWeightGoalTimeline
 * (absDiff <= threshold → empty).
 */
export function calcMilestones(
  currentKg:    number,
  goalKg:       number,
  weeklyRateKg: number,
  today:        Date = new Date(),
): WeightMilestone[] {
  if (!isValidWeight(currentKg) || !isValidWeight(goalKg) || !isValidRate(weeklyRateKg)) return []
  const diff    = goalKg - currentKg
  const absDiff = Math.abs(diff)
  if (absDiff <= MAINTAIN_THRESHOLD) return []
  if (!Number.isFinite(today.getTime())) return []
  const sign = diff > 0 ? 1 : -1

  // Reject rates that produce non-finite week counts (consistent with calcWeightGoalTimeline).
  const totalWeeks = Math.ceil(absDiff / weeklyRateKg)
  if (!Number.isFinite(totalWeeks)) return []

  // Guard: even when totalWeeks is finite, a very small rate can make totalWeeks × 7 days
  // overflow the JavaScript Date range. Check the final milestone (100%) before generating.
  const testFinalDate = new Date(today)
  testFinalDate.setDate(testFinalDate.getDate() + totalWeeks * 7)
  if (!Number.isFinite(testFinalDate.getTime())) return []

  return MILESTONE_PERCENTS.map(percent => {
    const fraction       = percent / 100
    const weightKg       = Math.round((currentKg + sign * fraction * absDiff) * 100) / 100
    const estimatedWeeks = Math.ceil(fraction * absDiff / weeklyRateKg)
    const estimatedDate  = new Date(today)
    estimatedDate.setDate(estimatedDate.getDate() + estimatedWeeks * 7)
    return { percent, label: `${percent}%`, weightKg, estimatedWeeks, estimatedDate }
  })
}

/**
 * Generate a week-by-week projection table from current to goal weight.
 *
 * The final row is always exactly goalKg (never overshoot). Partial final weeks
 * are handled by pinning the last row to the goal.
 *
 * Returns at most min(totalWeeks, MAX_PROJECTION_ROWS) rows regardless of the
 * maxRows argument. Invalid maxRows (NaN, Infinity, negative, zero) fall back to
 * MAX_PROJECTION_ROWS. A truncated projection does not falsely show the goal weight
 * in the last row.
 *
 * Uses the same MAINTAIN_THRESHOLD boundary as calcWeightGoalTimeline
 * (absDiff <= threshold → empty).
 */
export function calcWeeklyProjection(
  currentKg:    number,
  goalKg:       number,
  weeklyRateKg: number,
  startDate:    Date = new Date(),
  maxRows:      number = MAX_PROJECTION_ROWS,
): WeightGoalProjectionRow[] {
  if (!isValidWeight(currentKg) || !isValidWeight(goalKg) || !isValidRate(weeklyRateKg)) return []
  const diff    = goalKg - currentKg
  const absDiff = Math.abs(diff)
  if (absDiff <= MAINTAIN_THRESHOLD) return []
  if (!Number.isFinite(startDate.getTime())) return []
  const sign = diff > 0 ? 1 : -1

  const totalWeeks = Math.ceil(absDiff / weeklyRateKg)
  // Reject non-finite week counts (consistent with calcWeightGoalTimeline).
  if (!Number.isFinite(totalWeeks)) return []

  // Guard: even when totalWeeks is finite, a very small rate can make totalWeeks × 7 days
  // overflow the JavaScript Date range. Mirror the same guard used in calcMilestones.
  const testFinalDate = new Date(startDate)
  testFinalDate.setDate(testFinalDate.getDate() + totalWeeks * 7)
  if (!Number.isFinite(testFinalDate.getTime())) return []

  // Enforce the absolute row cap; fall back to MAX_PROJECTION_ROWS for invalid maxRows.
  const cappedMaxRows = Number.isFinite(maxRows) && maxRows >= 1
    ? Math.min(MAX_PROJECTION_ROWS, Math.floor(maxRows))
    : MAX_PROJECTION_ROWS
  const rowsToGen = Math.min(totalWeeks, cappedMaxRows)

  const rows: WeightGoalProjectionRow[] = []
  for (let week = 1; week <= rowsToGen; week++) {
    const isFinal  = week === totalWeeks
    const weightKg = isFinal
      ? goalKg
      : Math.round((currentKg + sign * week * weeklyRateKg) * 100) / 100
    const date = new Date(startDate)
    date.setDate(date.getDate() + week * 7)
    rows.push({ week, weightKg, date })
  }

  return rows
}
