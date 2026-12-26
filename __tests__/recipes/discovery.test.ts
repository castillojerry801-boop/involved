import { afterEach, expect, it, vi } from 'vitest'
import { searchRecipes } from '@/lib/ymove/recipes'

const data = [
  { id: '1', title: 'Street tacos', ingredients: 'beef tongue, onion', mealType: 'dinner' },
  { id: '2', title: 'Quick Barbecue Dry Rub', mealType: 'dinner' },
  { id: '3', title: 'Rice bowl', ingredients: [{ name: 'kidney beans' }], mealType: 'lunch' },
  { id: '4', title: 'Chicken tacos', mealType: 'dinner' },
  { id: '5', title: 'Beef stew', ingredients: [{ name: 'oxtail' }], mealType: 'dinner' },
  { id: '6', title: 'Turkey and vegetables', mealType: 'lunch' },
]
const pagination = { page: 2, pageSize: 6, total: 12, totalPages: 2 }
function mockPage() {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data, pagination })))
}
afterEach(() => vi.unstubAllGlobals())

it('ranks meals, skips dry rubs and keeps specialty dishes in All Recipes', async () => {
  mockPage()
  const result = await searchRecipes({ cuisine: 'all', page: 2, limit: 6 })
  expect(result.recipes.map(r => r.id)).toEqual(['3', '4', '6', '1', '5'])
  expect(result.pagination).toEqual(pagination)
  expect(result.recipes[0]).not.toHaveProperty('ingredients')
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each(['vegan', 'vegetarian'])('screens clear meat conflicts and dry rubs for %s', async diet => {
  mockPage()
  const result = await searchRecipes({ cuisine: 'everyday', diet })
  expect(result.recipes.map(r => r.id)).toEqual(['3'])
})

it.each([['tongue', '1'], ['barbecue', '2'], ['dry rub', '2']])('finds %s across cuisines', async (q, id) => {
  mockPage()
  const result = await searchRecipes({ q, cuisine: 'everyday' })
  expect(result.recipes[0].id).toBe(id)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each(['', 'protein', 'high protein'])('combines preferred cuisines for "%s" and carries filters forward', async q => {
  const calls: URLSearchParams[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const sp = new URL(url).searchParams
    calls.push(sp)
    const cuisineType = sp.get('cuisine') ?? 'asian'
    return Response.json({ data: [
      { id: cuisineType, title: 'Rice bowl', cuisineType },
      { id: 'american', title: 'Chicken tacos', cuisineType: 'american' },
      { id: '7', title: 'Plantain cakes' },
    ], pagination: { ...pagination, totalPages: 1 } })
  }))
  const params = { q, cuisine: 'everyday', minProtein: 20, maxCalories: 500, mealType: 'lunch' }
  const result = await searchRecipes(params)
  expect(calls.map(s => s.get('cuisine'))).toEqual(['american', 'mexican', 'italian'])
  expect(result.recipes.map(r => r.id)).toEqual(['american', 'mexican', 'italian'])
  expect(result.next).toEqual({ page: 1, other: true })
  const rest = await searchRecipes({ ...params, ...result.next })
  expect(rest.recipes.map(r => r.id)).toEqual(['asian'])
  expect(rest.next).toBeNull()
  for (const sp of calls) {
    expect(Object.fromEntries(sp)).toMatchObject({ minProtein: '20', maxCalories: '500', mealType: 'lunch' })
  }
})

it('keeps named searches and skips an empty filtered page', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const page = Number(new URL(url).searchParams.get('page'))
    return Response.json({ data: page === 1 ? [data[1]] : [{ id: '7', title: 'Plantain Cakes' }], pagination: { ...pagination, page } })
  }))
  const result = await searchRecipes({ q: 'plantain', cuisine: 'everyday' })
  expect(result.recipes.map(r => r.id)).toEqual(['7'])
  expect(result.next).toBeNull()
})
