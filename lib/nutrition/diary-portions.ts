// Diary-only portion presentation. Never infer a cooked/dry state from calories,
// substitute a different food's nutrients, or fabricate a cup-to-gram conversion.
export interface PortionBasis {
  name: string
  brand?: string
  servingSize: number
  servingUnit: string
  householdServingText?: string
  householdUnit?: string
  unitsPerServing?: number
  servingSizeIsEstimated?: boolean
  coreNutrients: { calories: number; proteinG: number; carbohydrateG: number; fatG: number }
}

export type Preparation = 'cooked' | 'uncooked'
export function preparationOf(name: string, portion = ''): Preparation | undefined {
  const text = (name + ' ' + portion).toLowerCase()
  // Yield/ready-to-cook directions may describe either weight basis. Do not guess.
  if (/\b(?:yield|ready.to.cook|before cooking|after cooking|as prepared)\b/.test(text)) return undefined
  const uncooked = /\b(?:uncooked|raw|dry|unprepared)\b/.test(text.replace(/\bdry[ -]roasted\b/g, ''))
  const cooked = /\b(?:cooked|prepared|steamed|boiled|roasted|grilled)\b/.test(text)
  return uncooked === cooked ? undefined : uncooked ? 'uncooked' : 'cooked'
}

// A sorting heuristic only, never a nutrition limit or a statement about how
// much someone should eat. Demote oversized defaults for simple grain/starch
// ingredients, not complete meals (e.g. fried rice, rice bowls, or pasta dishes).
// Provider/cache names sometimes repeat the brand in parentheses or in a
// delimited suffix. Use the separately supplied brand only for classification;
// retain the complete original display name, brand, and nutrient basis.
export function foodNameWithoutBrand(name: string, brand?: string): string {
  const original = name.trim()
  if (!brand?.trim()) return original
  const normalizedBrand = brand.trim().toLowerCase().replace(/\s+/g, ' ')
  // Only remove explicitly delimited text that matches the actual brand.
  // Do not remove "bowl", "chicken" etc. from an actual food description.
  const suffix = original.match(/(?:\s*\(([^()]*)\)|\s*[,–—-]\s*([^,–—-]+))$/)
  const suffixBrand = (suffix?.[1] ?? suffix?.[2])?.trim().toLowerCase().replace(/\s+/g, ' ')
  if (suffix && suffixBrand === normalizedBrand) return original.slice(0, suffix.index).trim()
  return original
}

export function plainStapleFamily(name: string, brand?: string): string | undefined {
  name = foodNameWithoutBrand(name, brand)
  if (/\b(?:fried|bowl|bowls|meal|meals|dinner|lunch|salad|soup|burrito|sushi|pudding|cake|cakes|flour|milk|vinegar|risotto|pilaf|sauce|cheese|chicken|beef|pork|shrimp|with|bar|bars|cookies?|sandwich|casserole|stew|lasagna|alfredo|bolognese|granola)\b/i.test(name)) return undefined
  if (/\b(?:pasta|noodles?|spaghetti|macaroni|penne|fettuccine|linguine)\b/i.test(name)) return 'pasta'
  if (/\brice\b/i.test(name)) return 'rice'
  if (/\b(?:oats?|oatmeal)\b/i.test(name)) return 'oats'
  if (/\bquinoa\b/i.test(name)) return 'quinoa'
  if (/\bcouscous\b/i.test(name)) return 'couscous'
  return undefined
}

export function isLargeStaplePortion(food: PortionBasis): boolean {
  // A 365-calorie/111g Jasmine Rice entry can be valid for the amount it
  // describes. Keep that exact basis available under other portions.
  return !!plainStapleFamily(food.name, food.brand) && hasKnownMeasure(food)
    && food.servingUnit.toLowerCase() === 'g' && food.coreNutrients.calories >= 300
}

export function requestsMeasuredPortion(query: string): boolean {
  return /\b\d+(?:[./]\d+)?\s*(?:g|grams?|kg|oz|ounces?|lb|lbs|pounds?|ml|cups?|slices?|servings?)\b/i.test(query)
}

const BULK_NOUN = '(?:pizzas?|chickens?|turkeys?|cakes?|pies?|loaf|loaves|box(?:es)?|bags?|packages?|packs?|containers?|tubs?|cartons?|trays?|jars?|bottles?|cans?|pouch(?:es)?)'
const BULK_MODIFIERS = '(?:(?:large|medium|small|family-size|rotisserie|roasted|frozen)\\s+){0,2}'
const NOT_CUT = '(?!\\s+(?:breasts?|thighs?|legs?|wings?|tenders?|slices?|pieces?|fillets?))'
// Explicit requests for whole items should keep those portions readily accessible;
// "whole milk", "whole grain" and "whole wheat" are NOT package intent.
export function wantsBulkPortion(query: string): boolean {
  return new RegExp('\\b(?:whole|entire|full)\\s+' + BULK_MODIFIERS + BULK_NOUN + '\\b' + NOT_CUT, 'i').test(query)
    || /\b(?:box(?:es)?|bags?|packages?|containers?|tubs?|cartons?|trays?|pouch(?:es)?)\b/i.test(query)
}

export function isBulkPortion(food: PortionBasis): boolean {
  const label = [food.householdServingText, food.householdUnit].filter(Boolean).join(' ').toLowerCase()
  if (!label) return false
  // A fraction of a package can be a manufacturer serving, but without a
  // measured weight it is ambiguous. Group unverified package units (including
  // "1 pouch" with FatSecret's placeholder 100g) before excluding fractions.
  const packageUnit = /\b(?:box(?:es)?|bags?|packages?|packs?|containers?|tubs?|cartons?|trays?|jars?|bottles?|cans?|pouch(?:es)?)\b/
  const knownWeight = hasKnownMeasure(food)
  if (packageUnit.test(label) && !knownWeight) return true
  if (/^\s*(?:\d+\/\d+|0\.\d+)\s/.test(label)) return false
  if (new RegExp('\\b(?:whole|entire|full)\\s+' + BULK_MODIFIERS + BULK_NOUN + '\\b' + NOT_CUT).test(label)) return true
  // Explicit package quantities, not 1 slice, 1 cup, or a small single-serve
  // container. Keep metric-only portions of every size accessible.
  const grams = food.servingUnit.toLowerCase() === 'g' && knownWeight
    ? food.servingSize : 0
  if (/^\s*1\s+(?:(?:large|medium|small|personal)\s+)?(?:pizza|chicken|turkey|cake|pie|loaf)\b(?!\s+(?:breasts?|thighs?|legs?|wings?|tenders?|slices?|pieces?|fillets?))/.test(label)
      && (grams >= 250 || !knownWeight)) return true
  if (/^\s*1\s+(?:(?:large|family|family.size)\s+)?(?:box|bag|package|pack|container|tub|carton|tray|jar|pouch|can|bottle)\b/.test(label)
      && grams >= 250) return true
  return false
}

export function hasKnownMeasure(food: PortionBasis): boolean {
  return !food.servingSizeIsEstimated && Number.isFinite(food.servingSize) && food.servingSize > 0
    && ['g', 'ml'].includes(food.servingUnit.toLowerCase())
}

export function formatServing(food: PortionBasis): string {
  const label = food.householdServingText?.trim()
  if (!hasKnownMeasure(food)) return label || 'Serving size unavailable'
  const metric = `${food.servingSize} ${food.servingUnit}`
  // Some providers repeat the metric quantity as the household label.
  if (!label || label.replace(/\s/g, '').toLowerCase() === metric.replace(/\s/g, '').toLowerCase()) return metric
  if (label.replace(/\s/g, '').toLowerCase().endsWith(`(${metric.replace(/\s/g, '').toLowerCase()})`)) return label
  return `${label} (${metric})`
}

export function isHouseholdPortion(food: PortionBasis): boolean {
  return !!food.householdServingText && !/^\s*\d+(?:\.\d+)?\s*(?:g|grams?|ml|oz)\s*$/i.test(food.householdServingText)
}

export interface MeasureChoice {
  id: string
  label: string
  amountPerServing: number
  step: number
}

export function diaryMeasureChoices(food: PortionBasis): MeasureChoice[] {
  const options: MeasureChoice[] = [{ id: 'serving', label: 'Servings', amountPerServing: 1, step: 0.5 }]
  if (hasKnownMeasure(food)) {
    if (food.servingUnit.toLowerCase() === 'g') {
      options.push({ id: 'g', label: 'Grams (g)', amountPerServing: food.servingSize, step: 10 })
      options.push({ id: 'oz', label: 'Ounces (oz)', amountPerServing: food.servingSize / 28.349523125, step: 0.5 })
    } else {
      options.push({ id: 'ml', label: 'Milliliters (mL)', amountPerServing: food.servingSize, step: 10 })
    }
  }
  // Only use food-specific household quantities supplied by the provider.
  // A cup of cooked rice and a cup of dry rice are deliberately not interchangeable.
  const unit = food.householdUnit?.toLowerCase().trim().match(/^(cup|slice|piece|tablespoon|teaspoon|egg)s?(?:$|[\s,])/)?.[1]
  const count = food.unitsPerServing
  const units: Record<string, string> = { cup: 'Cups', slice: 'Slices', piece: 'Pieces', tablespoon: 'Tablespoons', teaspoon: 'Teaspoons', egg: 'Eggs' }
  if (unit && Object.prototype.hasOwnProperty.call(units, unit) && count && Number.isFinite(count) && count > 0) {
    options.push({ id: unit, label: units[unit], amountPerServing: count, step: 0.5 })
  }
  return options
}

// FoodLogEntry.servingMultiplier is decimal(8,3). Preview precisely the same
// multiplier that the existing log endpoint can persist, not a second rounding.
export function diaryMultiplier(quantity: string | number, measure: MeasureChoice): number | null {
  const value = typeof quantity === 'number' ? quantity : Number(quantity)
  const result = Math.round(value / measure.amountPerServing * 1000) / 1000
  return Number.isFinite(result) && result > 0 && result <= 99999.999 ? result : null
}

export function amountForMultiplier(multiplier: number, measure: MeasureChoice): string {
  return String(Math.round(multiplier * measure.amountPerServing * 10000) / 10000)
}

export function diaryNutrition(food: PortionBasis, multiplier: number) {
  const n = food.coreNutrients
  return {
    calories: Math.round(n.calories * multiplier),
    proteinG: Math.round(n.proteinG * multiplier * 10) / 10,
    carbohydrateG: Math.round(n.carbohydrateG * multiplier * 10) / 10,
    fatG: Math.round(n.fatG * multiplier * 10) / 10,
  }
}

/** Automatically replace a bulk/metric/estimated search basis only with a verified,
 * compatible detail portion. A user can intentionally select any other option.
 * Comparable density is only a compatibility guard, NEVER a prep-state classifier. */
export function preferredDiaryOption<T extends PortionBasis>(
  original: PortionBasis, options: readonly T[],
): T | undefined {
  const originalPrep = preparationOf(original.name, original.householdServingText)
  // An exact label and matching macros can correct an old cached placeholder
  // weight without ever changing what the user meant by one serving.
  const label = original.householdServingText?.trim().toLowerCase()
  if (label && !isBulkPortion(original) && !isLargeStaplePortion(original)) {
    const same = options.find(p => hasKnownMeasure(p)
      && p.householdServingText?.trim().toLowerCase() === label
      && preparationOf(p.name, p.householdServingText) === originalPrep
      && Math.abs(p.coreNutrients.calories - original.coreNutrients.calories) <= 1
      && Math.abs(p.coreNutrients.proteinG - original.coreNutrients.proteinG) <= 0.2
      && Math.abs(p.coreNutrients.carbohydrateG - original.coreNutrients.carbohydrateG) <= 0.2
      && Math.abs(p.coreNutrients.fatG - original.coreNutrients.fatG) <= 0.2)
    if (same) return same
  }
  if (hasKnownMeasure(original) && isHouseholdPortion(original) && !isBulkPortion(original) && !isLargeStaplePortion(original)) return undefined
  const candidates = options.filter(p => {
    if (!hasKnownMeasure(p) || isBulkPortion(p) || isLargeStaplePortion(p)) return false
    const prep = preparationOf(p.name, p.householdServingText)
    if (originalPrep && prep !== originalPrep) return false
    if (hasKnownMeasure(original)) {
      if (original.servingUnit.toLowerCase() !== p.servingUnit.toLowerCase()) return false
      const a = original.coreNutrients.calories / original.servingSize
      const b = p.coreNutrients.calories / p.servingSize
      if (Math.abs(a - b) > Math.max(a, b) * 0.15) return false
    }
    return true
  })
  // With no verified original weight or prep state and conflicting detail
  // preparation states, leave the choice to the user.
  if (original.servingSizeIsEstimated && !originalPrep
      && new Set(candidates.map(p => preparationOf(p.name, p.householdServingText))).size > 1) return undefined
  // Preserve provider order within the same class, but prefer a household portion.
  return candidates.find(isHouseholdPortion) ?? (original.servingSizeIsEstimated || isBulkPortion(original) || isLargeStaplePortion(original) ? candidates[0] : undefined)
}
