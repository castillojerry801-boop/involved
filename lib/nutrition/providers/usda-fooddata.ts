// USDA FoodData Central — free government database covering whole foods, SR Legacy,
// Foundation Foods, and branded packaged products (2.5M+ entries total).
// API key required (free): https://fdc.nal.usda.gov/api-key-signup

import type { FoodProvider, ExternalFoodResult, ExternalFoodDetail } from './types'
import { parseHouseholdText, enrichWithFoodNoun } from './household-parser'
import { emit } from '@/lib/nutrition/telemetry'

const BASE_URL = 'https://api.nal.usda.gov/fdc/v1'
// Array form is required for POST /foods/search. The GET approach with a
// comma-separated dataType param causes HTTP 400 from USDA's nginx for
// queries where "Survey (FNDDS)" appears in certain URL positions — the
// parentheses interact unpredictably with query-string parsing. POST with
// a JSON body is the documented USDA API contract and avoids this entirely.
const ALL_DATA_TYPES = ['Foundation', 'SR Legacy', 'Survey (FNDDS)', 'Branded'] as const
const FETCH_TIMEOUT_MS = 5000

// Nutrient IDs from USDA FDC schema.
const NID = {
  calories:      [1008, 2047, 2048] as number[],
  protein:       1003,
  carbs:         1005,
  fat:           1004,
  fiber:         1079,
  sugar:         2000,
  sodium:        1093,
  saturatedFat:  1258,
  transFat:      1257,
  cholesterol:   1253,
  potassium:     1092,
  calcium:       1087,
  iron:          1089,
  vitaminD:      1110,
  vitaminC:      1162,
  vitaminA:      1104,
} as const

interface UsdaFood {
  fdcId: number
  description: string
  dataType?: string
  brandOwner?: string
  brandName?: string
  gtinUpc?: string
  servingSize?: number
  servingSizeUnit?: string
  householdServingFullText?: string
  foodCategory?: string
  publishedDate?: string
  foodNutrients: Array<{
    nutrientId: number
    nutrientName: string
    unitName: string
    value: number
  }>
}

function getNutrient(food: UsdaFood, id: number | number[]): number {
  if (Array.isArray(id)) {
    for (const nid of id) {
      const val = food.foodNutrients.find(n => n.nutrientId === nid)?.value
      if (val != null && val > 0) return val
    }
    return 0
  }
  return food.foodNutrients.find(n => n.nutrientId === id)?.value ?? 0
}

function titleCase(str: string): string {
  return str
    .toLowerCase()
    .split(',')
    .map(part => part.trim().replace(/\b([a-z])/g, c => c.toUpperCase()))
    .join(', ')
}

// USDA sometimes returns 0.0 for vitamins and minerals as undetected values.
// Only include if clearly present.
function mineral(val: number): number | undefined {
  return val > 0 ? val : undefined
}

function mapFood(food: UsdaFood): ExternalFoodDetail {
  const isBranded = food.dataType === 'Branded'

  // Guard against malformed data: USDA occasionally returns servingSize=0 for branded products.
  const rawServingSize = isBranded ? (food.servingSize ?? 100) : 100
  const servingSize = rawServingSize > 0 ? rawServingSize : 100
  const servingUnit = isBranded
    ? (food.servingSizeUnit ?? 'g').toLowerCase()
    : 'g'

  // USDA foodNutrients.value is always expressed per 100g, regardless of food type or endpoint.
  // For branded foods the manufacturer's serving size is frequently ≠ 100g (e.g. 44g for eggs),
  // so we must scale nutrients to per-serving before storing. Foundation/SR Legacy/Survey are
  // always normalized to 100g servings, so their factor is 1 and scaling is a no-op.
  const nutritionFactor = isBranded ? servingSize / 100 : 1

  const brand = food.brandName ?? food.brandOwner

  // For branded foods, householdServingFullText corresponds to the manufacturer-defined
  // servingSize. For non-branded (Foundation/SR Legacy), servingSize is normalized to 100g
  // and the household text describes a different gram weight — so we skip extraction there.
  let householdUnit: string | undefined
  let unitsPerServing: number | undefined
  const rawHousehold = food.householdServingFullText?.trim()
  if (isBranded && rawHousehold) {
    const parsed = parseHouseholdText(rawHousehold)
    if (parsed) {
      householdUnit    = enrichWithFoodNoun(parsed.householdUnit, food.description)
      unitsPerServing  = parsed.unitsPerServing
    }
  }

  return {
    provider:    'usda_fooddata',
    externalId:  String(food.fdcId),
    name:        titleCase(food.description),
    brand:       brand ?? undefined,
    barcode:     food.gtinUpc ?? undefined,
    servingSize,
    servingUnit,
    householdServingText: isBranded ? rawHousehold || undefined : undefined,
    householdUnit,
    unitsPerServing,
    fdcDataType: food.dataType,
    coreNutrients: {
      calories:      Math.round(getNutrient(food, NID.calories) * nutritionFactor),
      proteinG:      Math.round(getNutrient(food, NID.protein) * nutritionFactor * 10) / 10,
      carbohydrateG: Math.round(getNutrient(food, NID.carbs) * nutritionFactor * 10) / 10,
      fatG:          Math.round(getNutrient(food, NID.fat) * nutritionFactor * 10) / 10,
    },
    extendedNutrients: {
      fiberG:        mineral(getNutrient(food, NID.fiber) * nutritionFactor),
      sugarG:        mineral(getNutrient(food, NID.sugar) * nutritionFactor),
      sodiumMg:      mineral(getNutrient(food, NID.sodium) * nutritionFactor),
      saturatedFatG: mineral(getNutrient(food, NID.saturatedFat) * nutritionFactor),
      transFatG:     mineral(getNutrient(food, NID.transFat) * nutritionFactor),
      cholesterolMg: mineral(getNutrient(food, NID.cholesterol) * nutritionFactor),
      potassiumMg:   mineral(getNutrient(food, NID.potassium) * nutritionFactor),
      calciumMg:     mineral(getNutrient(food, NID.calcium) * nutritionFactor),
      ironMg:        mineral(getNutrient(food, NID.iron) * nutritionFactor),
      vitaminDMcg:   mineral(getNutrient(food, NID.vitaminD) * nutritionFactor),
      vitaminCMg:    mineral(getNutrient(food, NID.vitaminC) * nutritionFactor),
      vitaminAMcg:   mineral(getNutrient(food, NID.vitaminA) * nutritionFactor),
    },
  }
}

function hasUsableNutrition(food: UsdaFood): boolean {
  const cal = getNutrient(food, NID.calories)
  const protein = getNutrient(food, NID.protein)
  const carbs = getNutrient(food, NID.carbs)
  const fat = getNutrient(food, NID.fat)
  return cal > 0 || protein > 0 || carbs > 0 || fat > 0
}

// Sanitize query before sending to USDA. Apostrophes and backticks are
// stripped defensively — they add no semantic value in food searches and
// have historically caused query-parser issues across various USDA endpoints.
function normalizeQueryForUsda(query: string): string {
  return query
    .replace(/['''`]/g, ' ')  // apostrophes → space
    .replace(/\s+/g, ' ')
    .trim()
}

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

export class UsdaFoodDataProvider implements FoodProvider {
  readonly name = 'USDA FoodData Central'
  readonly providerId = 'usda_fooddata'

  private get apiKey() {
    return process.env.USDA_API_KEY ?? ''
  }

  async search(query: string, options?: { limit?: number }): Promise<ExternalFoodResult[]> {
    if (!this.apiKey) return []

    const normalized = normalizeQueryForUsda(query)
    if (!normalized) return []

    // Fetch extra so we can filter and rank before slicing
    const fetchSize = Math.min((options?.limit ?? 20) * 3, 100)

    // POST /foods/search with a JSON body is the documented USDA API contract.
    // api_key travels as a query param (not in the body) per USDA docs.
    const url = `${BASE_URL}/foods/search?api_key=${encodeURIComponent(this.apiKey)}`
    const searchBody = {
      query:     normalized,
      dataType:  ALL_DATA_TYPES,
      pageSize:  fetchSize,
      sortBy:    'score',
      sortOrder: 'desc',
    }

    const start = Date.now()
    try {
      const res = await fetchWithTimeout(url, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(searchBody),
        next:    { revalidate: 3600 },
      } as RequestInit)
      if (!res.ok) {
        console.error(`[usda] search failed: HTTP ${res.status} for query "${normalized}"`)
        if (res.status === 400) {
          const sanitizedUrl = url.replace(/api_key=[^&]*/g, 'api_key=REDACTED')
          console.warn('[usda] HTTP 400', { url: sanitizedUrl, query: normalized })
          try {
            const body = await res.text()
            console.warn('[usda] 400 body', body.slice(0, 200))
          } catch {
            // body read failure is non-fatal
          }
        }
        emit({
          kind: 'provider_search',
          provider: 'usda_fooddata',
          query: query.slice(0, 80),
          status: res.status === 429 ? 'rate_limited' : 'http_error',
          resultCount: 0,
          latencyMs: Date.now() - start,
          httpStatus: res.status,
        })
        return []
      }
      const data = await res.json() as { foods?: UsdaFood[] }
      const foods = (data.foods ?? []).filter(hasUsableNutrition)

      // Score each result for intent-aware ranking.
      // Base score = USDA relevance position (reversed: first = highest).
      // We boost Foundation/SR Legacy only when they're actually relevant (not when
      // the query is clearly a brand/restaurant name).
      const queryLower = normalized.toLowerCase()
      const isBrandOrRestaurantQuery = foods.slice(0, 5).some(f =>
        f.dataType === 'Branded' || f.dataType === 'Survey (FNDDS)'
      )

      type Scored = { food: UsdaFood; rank: number }
      const scored: Scored[] = foods.map((food, idx) => {
        let rank = foods.length - idx  // higher = better USDA relevance position

        const nameLower = food.description.toLowerCase()
        const isExactish = nameLower.includes(queryLower) || queryLower.includes(nameLower.split(',')[0])

        if (isExactish) {
          // Exact or near-exact matches: give Foundation/SR Legacy a modest boost
          if (food.dataType === 'Foundation') rank += 20
          else if (food.dataType === 'SR Legacy') rank += 15
          else if (food.dataType === 'Survey (FNDDS)') rank += 10
          // Branded: no bonus, rely on USDA relevance score
        } else if (!isBrandOrRestaurantQuery) {
          // Generic whole-food query: prefer Foundation/SR Legacy
          if (food.dataType === 'Foundation') rank += 12
          else if (food.dataType === 'SR Legacy') rank += 8
        }
        // Brand/restaurant query: don't apply data-type bias — let USDA score determine order

        return { food, rank }
      })

      scored.sort((a, b) => b.rank - a.rank)

      // Dedupe by normalized description within USDA
      const seen = new Set<string>()
      const deduped = scored.filter(({ food }) => {
        const key = food.description.toLowerCase().replace(/[^a-z0-9]/g, '')
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })

      const results = deduped.slice(0, options?.limit ?? 20).map(({ food }) => mapFood(food))
      emit({
        kind: 'provider_search',
        provider: 'usda_fooddata',
        query: query.slice(0, 80),
        status: results.length > 0 ? 'ok' : 'empty',
        resultCount: results.length,
        latencyMs: Date.now() - start,
      })
      return results
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const isTimeout = msg.includes('abort')
      console.error(`[usda] search error: ${msg}`)
      emit({
        kind: 'provider_search',
        provider: 'usda_fooddata',
        query: query.slice(0, 80),
        status: isTimeout ? 'timeout' : 'http_error',
        resultCount: 0,
        latencyMs: Date.now() - start,
      })
      return []
    }
  }

  async getById(externalId: string): Promise<ExternalFoodDetail | null> {
    if (!this.apiKey) return null
    try {
      const res = await fetchWithTimeout(
        `${BASE_URL}/food/${externalId}?api_key=${this.apiKey}`,
        { next: { revalidate: 3600 } }
      )
      if (!res.ok) return null
      const food = await res.json() as UsdaFood
      return mapFood(food)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`[usda] getById error: ${msg}`)
      return null
    }
  }

  async searchByBarcode(barcode: string): Promise<ExternalFoodDetail | null> {
    if (!this.apiKey) return null
    try {
      const url = `${BASE_URL}/foods/search?query=${encodeURIComponent(barcode)}&api_key=${this.apiKey}&dataType=Branded&pageSize=1`
      const res = await fetchWithTimeout(url)
      if (!res.ok) return null
      const data = await res.json() as { foods?: UsdaFood[] }
      const food = data.foods?.[0]
      if (!food || food.gtinUpc !== barcode) return null
      return mapFood(food)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`[usda] searchByBarcode error: ${msg}`)
      return null
    }
  }
}
