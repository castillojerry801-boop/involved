// Public, informational arithmetic only. Never writes nutrition targets.
import { ACTIVITY_MULTIPLIERS, type ActivityLevel } from './tdee'

export const PUBLIC_ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  sedentary: 'Sedentary (desk job, little or no exercise)',
  light: 'Lightly active (light exercise 1–3 days/week)',
  moderate: 'Moderately active (exercise 3–5 days/week)',
  active: 'Very active (hard exercise 6–7 days/week)',
  very_active: 'Extremely active (physical job + twice-daily training)',
}

export function tdeeAllLevels(bmr: number) {
  if (!Number.isFinite(bmr) || bmr <= 0) return []
  return (Object.keys(ACTIVITY_MULTIPLIERS) as ActivityLevel[]).map(level => ({
    level,
    label: PUBLIC_ACTIVITY_LABELS[level],
    tdee: Math.round(bmr * ACTIVITY_MULTIPLIERS[level]),
  }))
}

export type PublicMacroGrams = { proteinG: number; carbG: number; fatG: number }
type Field = 'protein' | 'carb' | 'fat'
const fields = ['proteinG', 'carbG', 'fatG'] as const
const density = { proteinG: 4, carbG: 4, fatG: 9 } as const

export function macroCalorieContributions(p: number, c: number, f: number) {
  const proteinKcal = p * 4, carbKcal = c * 4, fatKcal = f * 9
  return { proteinKcal, carbKcal, fatKcal, totalKcal: proteinKcal + carbKcal + fatKcal }
}

// A slider adjustment is accepted only when both bystanders retain a positive
// allocation and whole-gram rounding stays within 9 kcal of the budget.
// This is an arithmetic constraint, not a nutritional minimum or prescription.
export function adjustPublicMacros(calories: number, current: PublicMacroGrams, field: Field, grams: number): PublicMacroGrams {
  if (!Number.isSafeInteger(calories) || calories <= 0 ||
      !Number.isSafeInteger(grams) || grams <= 0 ||
      !fields.every(k => Number.isSafeInteger(current[k]) && current[k] > 0)) return current
  const key = ({ protein: 'proteinG', carb: 'carbG', fat: 'fatG' } as const)[field]
  const others = fields.filter(k => k !== key)
  const [a, b] = others
  const remaining = calories - grams * density[key]
  const previous = current[a] * density[a] + current[b] * density[b]
  if (!Number.isFinite(remaining) || remaining <= 0 || previous <= 0) return current
  const next = { ...current, [key]: grams }
  next[a] = Math.round(remaining * current[a] * density[a] / previous / density[a])
  next[b] = Math.round(remaining * current[b] * density[b] / previous / density[b])
  if (next[a] <= 0 || next[b] <= 0) return current
  const total = fields.reduce((sum,k) => sum + next[k] * density[k], 0)
  return Math.abs(total - calories) <= 9 ? next : current
}
