// Mifflin–St Jeor resting metabolic rate estimate (adult formula, validated for ages 18+).
// Results are statistical estimates, not measured energy expenditure.
// Reference: Mifflin MD et al. (1990). Am J Clin Nutr, 51(2), 241–247.

export type CalculatorSex = 'male' | 'female'

export type ActivityLevel =
  | 'sedentary'
  | 'light'
  | 'moderate'
  | 'active'
  | 'very_active'

export const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  sedentary:   'Sedentary (desk job, little or no exercise)',
  light:       'Lightly active (light exercise 1–3 days/week)',
  moderate:    'Moderately active (exercise 3–5 days/week)',
  active:      'Very active (hard exercise 6–7 days/week)',
  very_active: 'Extremely active (physical job + twice-daily training)',
}

// Brief descriptions for the activity comparison table
export const ACTIVITY_DESCRIPTIONS: Record<ActivityLevel, string> = {
  sedentary:   'Desk job, minimal structured movement',
  light:       'Brisk walks, yoga, casual cycling 1–3×/week',
  moderate:    'Running, gym training, group classes 3–5×/week',
  active:      'Hard training most days or a physically demanding job',
  very_active: 'Twice-daily training, elite athletes, strenuous labor',
}

// Standard TDEE activity multipliers (Harris-Benedict / Katch-McArdle variant)
export const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary:   1.2,
  light:       1.375,
  moderate:    1.55,
  active:      1.725,
  very_active: 1.9,
}

export type TDEEErrorReason =
  | 'minor'
  | 'invalid_age'
  | 'invalid_weight'
  | 'invalid_height'
  | 'invalid_body_fat'

export type BMRResult =
  | { ok: true;  bmr: number; sex: CalculatorSex }
  | { ok: false; reason: TDEEErrorReason; message: string }

export type TDEEResult =
  | { ok: true;  bmr: number; tdee: number; sex: CalculatorSex; activityLevel: ActivityLevel }
  | { ok: false; reason: TDEEErrorReason; message: string }

export interface CalorieProjection {
  id:           'maintenance' | 'modest_deficit' | 'moderate_deficit' | 'lean_surplus'
  label:        string
  calories:     number
  description:  string
  floorApplied: boolean
  section:      'maintenance' | 'weight_management' | 'muscle_gain'
}

// ─── Floors ──────────────────────────────────────────────────────────────────
// Commonly referenced clinical minimums for adult deficit calculations.
const CALORIE_FLOOR: Record<CalculatorSex, number> = {
  male:   1500,
  female: 1200,
}

// ─── Input validation ────────────────────────────────────────────────────────

function isValidWeight(kg: number): boolean {
  return isFinite(kg) && kg > 0 && kg <= 500
}

function isValidHeight(cm: number): boolean {
  return isFinite(cm) && cm > 0 && cm <= 300
}

function isValidAge(age: number): boolean {
  return isFinite(age) && age >= 0 && age <= 120
}

export function isValidBodyFatPct(pct: number): boolean {
  return isFinite(pct) && pct >= 2 && pct <= 70
}

// ─── Lean mass ───────────────────────────────────────────────────────────────

export function calcLeanMassKg(weightKg: number, bodyFatPct: number): number | null {
  if (!isValidBodyFatPct(bodyFatPct) || !isFinite(weightKg) || weightKg <= 0) return null
  return weightKg * (1 - bodyFatPct / 100)
}

// ─── Katch-McArdle ───────────────────────────────────────────────────────────
// BMR = 370 + 21.6 × lean body mass (kg)
// Reference: McArdle WD, Katch FI, Katch VL (2010). Exercise Physiology, 7th ed.
// Does not require biological sex. Only valid for adults.

export function calcKatchMcArdle(leanMassKg: number): BMRResult {
  if (!isFinite(leanMassKg) || leanMassKg <= 0 || leanMassKg > 400) {
    return { ok: false, reason: 'invalid_weight', message: 'Lean mass must be a positive number.' }
  }
  const bmr = Math.round(370 + 21.6 * leanMassKg)
  // sex field is required by the BMRResult type but unused for this formula.
  return { ok: true, bmr, sex: 'male' }
}

// ─── Activity comparison ─────────────────────────────────────────────────────

export function tdeeAllLevels(bmr: number): Array<{
  level:       ActivityLevel
  tdee:        number
  multiplier:  number
  label:       string
  description: string
}> {
  if (!isFinite(bmr) || bmr <= 0) return []
  const levels: ActivityLevel[] = ['sedentary', 'light', 'moderate', 'active', 'very_active']
  return levels.map(level => ({
    level,
    tdee:        Math.round(bmr * ACTIVITY_MULTIPLIERS[level]),
    multiplier:  ACTIVITY_MULTIPLIERS[level],
    label:       ACTIVITY_LABELS[level],
    description: ACTIVITY_DESCRIPTIONS[level],
  }))
}

// ─── Core calculations ────────────────────────────────────────────────────────

/**
 * Mifflin–St Jeor BMR.
 *
 * Male:   10 × weightKg + 6.25 × heightCm − 5 × age + 5
 * Female: 10 × weightKg + 6.25 × heightCm − 5 × age − 161
 *
 * Only the two biological-sex variants are implemented. When sex is
 * unavailable (prefer_not_to_say or null), callers should prompt the
 * user before calling this function rather than passing a fabricated value.
 *
 * Returns an error for minors (age < 18) because the equation is not
 * validated for paediatric populations and adult weight-management
 * presets must not be applied to users under 18.
 */
export function calcBMR(
  weightKg: number,
  heightCm: number,
  age:      number,
  sex:      CalculatorSex,
): BMRResult {
  if (!isValidWeight(weightKg)) {
    return {
      ok:      false,
      reason:  'invalid_weight',
      message: 'Weight must be greater than 0 and no more than 500 kg.',
    }
  }
  if (!isValidHeight(heightCm)) {
    return {
      ok:      false,
      reason:  'invalid_height',
      message: 'Height must be greater than 0 and no more than 300 cm.',
    }
  }
  if (!isValidAge(age)) {
    return {
      ok:      false,
      reason:  'invalid_age',
      message: 'Age must be between 0 and 120 years.',
    }
  }
  if (age < 18) {
    return {
      ok:      false,
      reason:  'minor',
      message:
        'This calculator uses adult metabolic equations (Mifflin–St Jeor, validated for ages 18+). ' +
        'For users under 18, please consult a registered dietitian or healthcare provider.',
    }
  }

  const sexConstant = sex === 'male' ? 5 : -161
  const bmr = Math.round(10 * weightKg + 6.25 * heightCm - 5 * age + sexConstant)

  return { ok: true, bmr, sex }
}

/**
 * Estimate Total Daily Energy Expenditure from BMR × activity multiplier.
 * TDEE is rounded to the nearest kcal.
 */
export function calcTDEE(
  weightKg:      number,
  heightCm:      number,
  age:           number,
  sex:           CalculatorSex,
  activityLevel: ActivityLevel,
): TDEEResult {
  const bmrResult = calcBMR(weightKg, heightCm, age, sex)
  if (!bmrResult.ok) return bmrResult

  const multiplier = ACTIVITY_MULTIPLIERS[activityLevel]
  const tdee = Math.round(bmrResult.bmr * multiplier)

  return { ok: true, bmr: bmrResult.bmr, tdee, sex, activityLevel }
}

/**
 * Calorie projections derived from a valid TDEE estimate.
 *
 * Deficit rows are floored at the sex-appropriate clinical minimum
 * (1 500 kcal male / 1 200 kcal female). When the floor is applied,
 * `floorApplied` is set so the UI can surface an appropriate note.
 *
 * These are estimates for informational purposes, not medical prescriptions.
 * Descriptions deliberately avoid specific weekly rate promises.
 */
export function calorieProjections(
  tdee: number,
  sex:  CalculatorSex,
): CalorieProjection[] {
  if (!isFinite(tdee) || tdee <= 0) return []

  const floor = CALORIE_FLOOR[sex]

  const modest   = tdee - 250
  const moderate = tdee - 500
  const surplus  = tdee + 250

  return [
    {
      id:           'maintenance',
      label:        'Maintenance',
      calories:     tdee,
      description:  'Estimated daily energy to maintain current weight.',
      floorApplied: false,
      section:      'maintenance',
    },
    {
      id:           'modest_deficit',
      label:        'Modest deficit',
      calories:     Math.max(modest, floor),
      description:  'Smaller energy gap — results will vary with diet composition and adherence.',
      floorApplied: modest < floor,
      section:      'weight_management',
    },
    {
      id:           'moderate_deficit',
      label:        'Moderate deficit',
      calories:     Math.max(moderate, floor),
      description:  'Moderate energy gap — individual response varies.',
      floorApplied: moderate < floor,
      section:      'weight_management',
    },
    {
      id:           'lean_surplus',
      label:        'Lean surplus',
      calories:     surplus,
      description:  'Gradual surplus to support muscle gain while limiting fat accumulation.',
      floorApplied: false,
      section:      'muscle_gain',
    },
  ]
}
