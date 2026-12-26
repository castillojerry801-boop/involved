import { afterEach, expect, it, vi } from 'vitest'
import { everydayFirst } from '@/lib/ymove/discovery'
import { getRecipe, searchRecipes } from '@/lib/ymove/recipes'

afterEach(() => vi.unstubAllGlobals())

it.each(['vegetarian', 'vegan'])('rejects meat even on a named %s search', diet => {
  for (const title of [
    'Grilled Spiced Cornish Game Hen', 'High-Protein Bison Loaf', 'Smoked Prime Rib',
    'Bison Burgers with Caramelized Onions', 'Herb-Crusted Grilled Ribeye',
    'Pan-Seared Sirloin', 'Roasted Duck', 'Grilled Swordfish', 'Mushroom Chicken',
  ]) {
    expect(everydayFirst([{ title }], { diet, q: title })).toEqual([])
    expect(everydayFirst([{ title }])).toEqual([{ title }])
  }
  expect(everydayFirst([
    { title: 'Soup', ingredients: 'water, chicken broth' },
    { title: 'Pasta', ingredients: [{ name: 'pancetta' }] },
    { title: 'Salad', ingredients: 'anchovy paste' },
  ], { diet })).toEqual([])
})

it('keeps egg and dairy vegetarian, and preserves plant alternatives', () => {
  const ziti = { title: 'Baked Ziti', ingredients: 'pasta, egg, ricotta' }
  const plants = [
    { title: 'Oyster Mushroom Tacos', ingredients: 'vegan chorizo' },
    { title: 'Cauliflower Steaks', ingredients: 'vegan butter' },
    { title: 'Lentil Meatballs', ingredients: 'flax egg, oat milk, peanut butter' },
    { title: 'Vegetable Curry', ingredients: 'coconut cream, tofu' },
  ]
  expect(everydayFirst([ziti], { diet: 'vegetarian' })).toEqual([ziti])
  expect(everydayFirst([ziti, ...plants], { diet: 'vegan' })).toHaveLength(plants.length)
  expect(everydayFirst([ziti], { diet: 'vegan' })).toEqual([])
})

it('corrects badges on unfiltered cards and details without adding new diet claims', async () => {
  const meat = { id: '1', title: 'Bison Burger', dietTags: ['high_protein', 'vegan', 'vegetarian'] }
  const ziti = { ...meat, id: '2', title: 'Ziti', ingredients: [{ name: 'egg' }] }
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ data: [meat] }))
    .mockResolvedValueOnce(Response.json({ data: ziti })))
  expect((await searchRecipes()).recipes[0].dietTags).toEqual(['high_protein'])
  expect((await getRecipe('2'))?.dietTags).toEqual(['high_protein', 'vegetarian'])
})
