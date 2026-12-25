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

it('moves everyday meals up, preserves ties, page contents and response shape', async () => {
  mockPage()
  const result = await searchRecipes({ page: 2, limit: 6 })
  expect(result.recipes.map(r => r.id)).toEqual(['3','4','6','2','1','5'])
  expect(result.pagination).toEqual(pagination)
  expect(result.recipes[0]).not.toHaveProperty('ingredients')
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each([{ q: 'tongue' }, { diet: 'vegan' }, { mealType: 'snack' }, { minProtein: 20 }, { maxCalories: 400 }])('preserves provider ordering for %j', async params => {
  mockPage()
  const result = await searchRecipes(params)
  expect(result.recipes.map(r => r.id)).toEqual(data.map(r => r.id))
})

it('keeps plantain cakes available but puts staple meals ahead of them', async () => {
  const meals = [
    { id: '7', title: 'Plantain Cakes', mealType: 'breakfast' },
    { id: '8', title: 'Chicken and rice', mealType: 'dinner' },
  ]
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: meals, pagination })))
  expect((await searchRecipes()).recipes.map(r => r.id)).toEqual(['8', '7'])
  expect((await searchRecipes({ q: 'plantain' })).recipes.map(r => r.id)).toEqual(['7', '8'])
})
