import { describe, expect, it } from 'vitest'
import {
  amountForMultiplier, diaryMeasureChoices, diaryMultiplier, diaryNutrition,
  formatServing, isBulkPortion, preparationOf, preferredDiaryOption, wantsBulkPortion,
  type PortionBasis,
} from '@/lib/nutrition/diary-portions'
import { rankDiaryResults } from '@/lib/nutrition/diary-search'

const base: PortionBasis = {
  name: 'Jasmine Rice', servingSize: 111, servingUnit: 'g',
  householdServingText: '111g',
  coreNutrients: { calories: 365, proteinG: 7.1, carbohydrateG: 80, fatG: 0.7 },
}
const cooked: PortionBasis = {
  name: 'Jasmine Rice, cooked', servingSize: 100, servingUnit: 'g',
  householdServingText: '1/2 cup', householdUnit: 'cup', unitsPerServing: 0.5,
  coreNutrients: { calories: 130, proteinG: 2.7, carbohydrateG: 28, fatG: 0.3 },
}
const dry: PortionBasis = {
  name: 'Jasmine Rice, uncooked', servingSize: 45, servingUnit: 'g',
  householdServingText: '1/4 cup', householdUnit: 'cup', unitsPerServing: 0.25,
  coreNutrients: { calories: 170, proteinG: 3, carbohydrateG: 34, fatG: 1.5 },
}
const wholePizza: PortionBasis = {
  name: 'Pizza', servingSize: 800, servingUnit: 'g', householdServingText: '1 whole pizza',
  coreNutrients: { calories: 2000, proteinG: 80, carbohydrateG: 240, fatG: 80 },
}
const slice: PortionBasis = {
  ...wholePizza, servingSize: 100, householdServingText: '1 slice', householdUnit: 'slice', unitsPerServing: 1,
  coreNutrients: { calories: 250, proteinG: 10, carbohydrateG: 30, fatG: 10 },
}
function result(p: PortionBasis, externalId: string, source: 'external' | 'library' = 'external') {
  return { ...p, provider: 'fatsecret', externalId, source }
}
describe('diary portion classification', () => {
  it('demotes whole pizza, chicken, and multi-serving packages, not individual meals', () => {
    expect(isBulkPortion(wholePizza)).toBe(true)
    expect(isBulkPortion({ ...base, householdServingText: '1 whole chicken', servingSize: 1200 })).toBe(true)
    expect(isBulkPortion({ ...base, householdServingText: '1 box', servingSize: 400 })).toBe(true)
    expect(isBulkPortion({ ...base, householdServingText: '1 tub', servingSize: 500 })).toBe(true)
    expect(isBulkPortion({ ...base, householdServingText: '1 container', servingSize: 150 })).toBe(false)
    expect(isBulkPortion({ ...base, householdServingText: '1 bag', servingSize: 28 })).toBe(false)
    expect(isBulkPortion({ ...base, householdServingText: '1 whole chicken breast', servingSize: 270 })).toBe(false)
    expect(isBulkPortion({ ...base, householdServingText: '1/2 whole pizza', servingSize: 300 })).toBe(false)
    expect(isBulkPortion(slice)).toBe(false)
    expect(isBulkPortion({ ...cooked, servingSize: 300 })).toBe(false)
  })
  it('recognizes intentional whole-item searches without mistaking whole foods for packages', () => {
    expect(wantsBulkPortion('whole rotisserie chicken')).toBe(true)
    expect(wantsBulkPortion('whole pizza')).toBe(true)
    expect(wantsBulkPortion('entire bag of rice')).toBe(true)
    expect(wantsBulkPortion('whole wheat pizza')).toBe(false)
    expect(wantsBulkPortion('whole chicken breast')).toBe(false)
    expect(wantsBulkPortion('whole milk')).toBe(false)
  })
  it('only labels documented preparation states, not calorie-density guesses', () => {
    expect(preparationOf(base.name, base.householdServingText)).toBeUndefined()
    expect(preparationOf(dry.name)).toBe('uncooked')
    expect(preparationOf(cooked.name)).toBe('cooked')
    expect(preparationOf('Rice', '1 cup dry')).toBe('uncooked')
    expect(preparationOf('Rice', '1 cup yield after cooking')).toBeUndefined()
    expect(preparationOf('Chicken', '1 oz raw (yield after cooking)')).toBeUndefined()
    expect(preparationOf('Rice, cooked', '1/4 cup dry')).toBeUndefined()
  })
})
describe('diary search ranking', () => {
  it('prefers a standard serving from a provider over the cached whole-item result with the same ID', () => {
    const r = rankDiaryResults([result(wholePizza, '1', 'library')], [result(slice, '1')], 'pizza')
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ servingSize: 100, secondaryPortion: false })
  })
  it('keeps distinct whole products accessible in secondary results', () => {
    const r = rankDiaryResults([], [result({ ...wholePizza, name: 'Pizza, pepperoni' }, '1'), result(slice, '2')], 'pizza')
    expect(r.map(p => p.secondaryPortion)).toEqual([false, true])
    expect(r[1].externalId).toBe('1')
  })
  it('does not hide a deliberately requested whole item or lone bulk result from the response', () => {
    expect(rankDiaryResults([], [result(wholePizza, '1')], 'whole pizza')[0].secondaryPortion).toBe(false)
    expect(rankDiaryResults([], [result(wholePizza, '1')], 'pizza')).toHaveLength(1)
  })
  it('keeps dry and cooked entries and favors the explicitly requested prep', () => {
    const options = [result(base, '1'), result(dry, '2'), result(cooked, '3')]
    expect(rankDiaryResults([], options, 'jasmine rice cooked')[0].externalId).toBe('3')
    expect(rankDiaryResults([], options, 'jasmine rice uncooked')[0].externalId).toBe('2')
    expect(rankDiaryResults([], options, 'jasmine rice')).toHaveLength(3)
  })
})
describe('diary serving math', () => {
  it('reproduces Brennan’s 913-calorie log from the exact source basis', () => {
    expect(diaryNutrition(base, 2.5)).toEqual({ calories: 913, proteinG: 17.8, carbohydrateG: 200, fatG: 1.8 })
    expect(2.5 * base.servingSize).toBe(277.5)
    expect(formatServing(base)).toBe('111 g')
  })
  it('matches the 3.5-serving USDA example and its gram/cup equivalent', () => {
    const measure = diaryMeasureChoices(dry)
    const grams = measure.find(m => m.id === 'g')!
    const cups = measure.find(m => m.id === 'cup')!
    expect(diaryMultiplier('157.5', grams)).toBe(3.5)
    expect(diaryMultiplier('0.875', cups)).toBe(3.5)
    expect(diaryNutrition(dry, 3.5)).toEqual({ calories: 595, proteinG: 10.5, carbohydrateG: 119, fatG: 5.3 })
    expect(amountForMultiplier(3.5, grams)).toBe('157.5')
  })
  it('uses each food’s own cup weight and never invents a cup unit for generic grams', () => {
    expect(diaryMeasureChoices(base).find(m => m.id === 'cup')).toBeUndefined()
    const dryCup = diaryMeasureChoices(dry).find(m => m.id === 'cup')!
    const cookedCup = diaryMeasureChoices(cooked).find(m => m.id === 'cup')!
    expect(diaryNutrition(dry, diaryMultiplier(1, dryCup)!).calories).toBe(680)
    expect(diaryNutrition(cooked, diaryMultiplier(1, cookedCup)!).calories).toBe(260)
  })
  it('converts ounces and rounds to DB multiplier precision', () => {
    const oz = diaryMeasureChoices(slice).find(m => m.id === 'oz')!
    expect(diaryMultiplier(3.527396, oz)).toBe(1)
    const g = diaryMeasureChoices(base).find(m => m.id === 'g')!
    expect(diaryMultiplier(100, g)).toBe(0.901)
    expect(diaryMultiplier('', g)).toBeNull()
    expect(diaryMultiplier(-10, g)).toBeNull()
    expect(diaryMultiplier(Infinity, g)).toBeNull()
    expect(diaryMeasureChoices({ ...base, servingSizeIsEstimated: true }).map(m => m.id)).toEqual(['serving'])
  })
  it('defaults to a compatible individual serving, not an incompatible cooked basis', () => {
    expect(preferredDiaryOption(wholePizza, [wholePizza, slice])).toBe(slice)
    expect(preferredDiaryOption(base, [cooked, dry])).toBe(dry)
    expect(preferredDiaryOption(dry, [cooked])).toBeUndefined()
  })
  it('corrects a cached placeholder weight only with the same provider serving label and matching macros', () => {
    const original = { ...slice, servingSize: 999 }
    expect(preferredDiaryOption(original, [slice])).toBe(slice)
    expect(preferredDiaryOption(original, [{ ...slice, coreNutrients: { ...slice.coreNutrients, calories: 999 } }])).toBeUndefined()
  })
})

describe('package results from the live Jasmine Rice screenshot', () => {
  const pouch: PortionBasis = {
    ...base, householdServingText: '1 pouch', householdUnit: 'pouch',
    servingSize: 100, servingSizeIsEstimated: true,
    coreNutrients: { calories: 400, proteinG: 9, carbohydrateG: 76, fatG: 7 },
  }
  const halfPackage: PortionBasis = {
    ...base, householdServingText: '1/2 package', householdUnit: 'package',
    servingSize: 100, servingSizeIsEstimated: true,
    coreNutrients: { calories: 170, proteinG: 3, carbohydrateG: 36, fatG: 1.5 },
  }
  it('treats full and fractional package labels with missing weights as secondary', () => {
    expect(isBulkPortion(pouch)).toBe(true)
    expect(isBulkPortion(halfPackage)).toBe(true)
    expect(isBulkPortion({ ...pouch, servingSize: 28, servingSizeIsEstimated: false })).toBe(false)
    expect(isBulkPortion({ ...halfPackage, servingSize: 45, servingSizeIsEstimated: false })).toBe(false)
    const results = rankDiaryResults([], [
      { ...result(pouch, '1'), brand: 'Seeds of Change' },
      { ...result({ ...pouch, coreNutrients: { calories: 380, proteinG: 7, carbohydrateG: 78, fatG: 5 } }, '2'), brand: 'Wellsley Farms' },
      { ...result(halfPackage, '3'), brand: 'Thai Hom Mali' },
      result(base, '4'),
      result(dry, '5'),
      result(cooked, '6'),
    ], 'jasmine rice')
    expect(results.filter(r => r.secondaryPortion).map(r => r.externalId).sort()).toEqual(['1', '2', '3'])
    expect(results[0].externalId).toBe('6')
    expect(results.find(r => r.externalId === '4')?.coreNutrients.calories).toBe(365)
  })
  it('can intentionally find a pouch and does not hide actually measured small packs', () => {
    expect(rankDiaryResults([], [result(pouch, '1')], 'jasmine rice pouch')[0].secondaryPortion).toBe(false)
    expect(rankDiaryResults([], [result({ ...pouch, servingSize: 28, servingSizeIsEstimated: false }, '1')], 'rice')[0].secondaryPortion).toBe(false)
  })
  it('keeps an older cached 100g pouch placeholder from bypassing the live estimated-weight flag', () => {
    const cached = result({ ...pouch, servingSizeIsEstimated: undefined }, '1', 'library')
    const live = result(pouch, '1')
    const results = rankDiaryResults([cached], [live, result(cooked, '2')], 'jasmine rice')
    expect(results.find(r => r.externalId === '1')).toMatchObject({ secondaryPortion: true, servingSizeIsEstimated: true })
    expect(results[0].externalId).toBe('2')
  })
  it('demotes any weight-estimated food even if it uses a household label', () => {
    const unresolved = { ...base, householdServingText: '1 cup', servingSize: 100, servingSizeIsEstimated: true }
    expect(rankDiaryResults([], [result(unresolved, '1')], 'rice')[0].secondaryPortion).toBe(true)
    expect(rankDiaryResults([], [result(dry, '2')], 'rice')[0].secondaryPortion).toBe(false)
  })
})
