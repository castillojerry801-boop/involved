import 'server-only'
import { conflicts } from './diet'
import { favorites, broadSearch } from './cuisines'
import { everydayFirst } from './discovery'

const YMOVE_BASE = process.env.YMOVE_NUTRITION_URL ?? 'https://exercise-api.ymove.app/api/v2'
const FETCH_TIMEOUT_MS = 5000

// ── Types ─────────────────────────────────────────────────────────────────────

export interface YMoveRecipeSummary {
  id: string
  title: string
  description: string | null
  prepTimeMin: number | null
  cookTimeMin: number | null
  servings: number
  calories: number
  protein: number
  fat: number
  carbs: number
  mealType: string
  dietTags: string[]
  cuisineType: string | null
  difficulty: string | null
  imageUrl: string | null
  slug: string
}

export interface YMoveIngredient {
  id: string
  name: string
  quantity: number | null
  unit: string | null
  gramsEquivalent: number | null
  calories: number | null
  protein: number | null
  fat: number | null
  carbs: number | null
  order: number
}

export interface YMoveRecipeDetail extends YMoveRecipeSummary {
  instructions: string[]
  ingredients: YMoveIngredient[]
}

export interface RecipeSearchParams {
  cuisine?: string
  other?: boolean
  q?: string
  diet?: string
  mealType?: string
  minProtein?: number
  maxCalories?: number
  page?: number
  limit?: number
}

export interface RecipePagination {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

// ── Internal helpers ──────────────────────────────────────────────────────────

function apiKey(): string {
  return process.env.YMOVE_API_KEY ?? ''
}

function authHeaders(): Record<string, string> {
  return { 'X-API-Key': apiKey() }
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 9000)
  try {
    return await fetch(url, {
      headers: authHeaders(),
      signal: controller.signal,
      next: { revalidate: 1800 },
    })
  } finally {
    clearTimeout(timer)
  }
}

interface RawRecipe {
  id?: string
  title?: string
  description?: string | null
  prepTimeMin?: number | null
  cookTimeMin?: number | null
  servings?: number
  calories?: number
  protein?: number
  fat?: number
  carbs?: number
  mealType?: string
  dietTags?: string[]
  cuisineType?: string | null
  difficulty?: string | null
  imageUrl?: string | null
  slug?: string
  instructions?: string[]
  ingredients?: string | Array<{
    id?: string
    name?: string
    quantity?: number | null
    unit?: string | null
    gramsEquivalent?: number | null
    calories?: number | null
    protein?: number | null
    fat?: number | null
    carbs?: number | null
    order?: number
  }>
}

function mapSummary(r: RawRecipe): YMoveRecipeSummary | null {
  if (!r.id || !r.title) return null
  return {
    id: r.id,
    title: r.title,
    description: r.description ?? null,
    prepTimeMin: r.prepTimeMin ?? null,
    cookTimeMin: r.cookTimeMin ?? null,
    servings: r.servings ?? 1,
    calories: r.calories ?? 0,
    protein: r.protein ?? 0,
    fat: r.fat ?? 0,
    carbs: r.carbs ?? 0,
    mealType: r.mealType ?? '',
    dietTags: Array.isArray(r.dietTags)
      ? r.dietTags.filter(tag => typeof tag === 'string' && !conflicts(r, tag.trim().toLowerCase()))
      : [],
    cuisineType: r.cuisineType ?? null,
    difficulty: r.difficulty ?? null,
    imageUrl: r.imageUrl ?? null,
    slug: r.slug ?? r.id,
  }
}

function mapDetail(r: RawRecipe): YMoveRecipeDetail | null {
  const summary = mapSummary(r)
  if (!summary) return null
  return {
    ...summary,
    instructions: Array.isArray(r.instructions) ? r.instructions.filter(Boolean) : [],
    ingredients: Array.isArray(r.ingredients)
      ? r.ingredients.map((ing) => ({
          id: ing.id ?? '',
          name: ing.name ?? '',
          quantity: ing.quantity ?? null,
          unit: ing.unit ?? null,
          gramsEquivalent: ing.gramsEquivalent ?? null,
          calories: ing.calories ?? null,
          protein: ing.protein ?? null,
          fat: ing.fat ?? null,
          carbs: ing.carbs ?? null,
          order: ing.order ?? 0,
        }))
      : [],
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

const DEFAULT_PAGINATION: RecipePagination = { page: 1, pageSize: 20, total: 0, totalPages: 0 }

async function fetchPage(params: RecipeSearchParams, page: number, size: number, cuisine?: string) {
  const qs = new URLSearchParams()
  if (params.q) qs.set('q', params.q)
  if (cuisine) qs.set('cuisine', cuisine)
  if (params.diet) qs.set('diet', params.diet)
  if (params.mealType) qs.set('mealType', params.mealType)
  if (params.minProtein != null) qs.set('minProtein', String(params.minProtein))
  if (params.maxCalories != null) qs.set('maxCalories', String(params.maxCalories))
  qs.set('page', String(page))
  qs.set('pageSize', String(size))
  const res = await fetchWithTimeout(YMOVE_BASE + '/recipes/search?' + qs.toString())
  if (!res.ok) throw Error('Recipe search failed: ' + res.status)
  const data = await res.json() as { data?: RawRecipe[]; pagination?: RecipePagination }
  return { items: data.data ?? [], pagination: data.pagination ?? DEFAULT_PAGINATION }
}

export async function searchRecipes(params: RecipeSearchParams = {}) {
  const everyday = params.cuisine === 'everyday'
  const grouped = everyday && broadSearch(params.q)
  const single = everyday || params.cuisine === 'all' ? undefined : params.cuisine
  let other = grouped && !!params.other
  let page = params.page ?? 1
  // Exhaust all three cuisine streams before continuing with the rest of the catalog.
  // Skip empty filtered batches, with a firm bound on provider calls per request.
  for (let attempt = 0; ; attempt++) {
    const first = grouped && !other
    const batches = first
      ? await Promise.all(favorites.map(cuisine => fetchPage(params, page, 10, cuisine)))
      : [await fetchPage(params, page, other ? 50 : params.limit ?? 20, single)]
    const last = Math.max(...batches.map(b => b.pagination.totalPages))
    const seen = new Set<string>()
    const items = batches.flatMap(b => b.items).filter(item => {
      if (!item.id || seen.has(item.id)) return false
      if (other && favorites.includes(item.cuisineType ?? '')) return false
      seen.add(item.id)
      return true
    })
    const recipes = everydayFirst(items, params).map(mapSummary)
      .filter((r): r is YMoveRecipeSummary => r !== null)
    const pagination = first ? {
      page, pageSize: 30, totalPages: last,
      total: batches.reduce((n, b) => n + b.pagination.total, 0),
    } : batches[0].pagination
    const next = page < last ? { page: page + 1, other } : first ? { page: 1, other: true } : null
    if (recipes.length || !next || attempt >= 2) return { recipes, pagination, next }
    page = next.page
    other = next.other
  }
}

export async function getRecipe(id: string): Promise<YMoveRecipeDetail | null> {
  const url = `${YMOVE_BASE}/recipes/${encodeURIComponent(id)}`
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
    let res: Response
    try {
      res = await fetch(url, {
        headers: authHeaders(),
        signal: controller.signal,
        next: { revalidate: 3600 },
      })
    } finally {
      clearTimeout(timer)
    }
    if (!res.ok) return null
    const data = await res.json() as { data?: RawRecipe }
    if (!data.data) return null
    return mapDetail(data.data)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (!msg.includes('abort')) console.error(`[ymove/recipes] getRecipe error: ${msg}`)
    return null
  }
}
