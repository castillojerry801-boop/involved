import { conflicts, ingredientText } from './diet'
import { broadSearch, favorites } from './cuisines'

interface DiscoveryItem {
  title?: string
  mealType?: string
  cuisineType?: string | null
  protein?: number
  ingredients?: string | Array<{ name?: string }>
}
interface Options { q?: string; diet?: string; cuisine?: string }

const specialty = /\b(plantains?|tongues?|lengua|tripe|oxtails?|offal|gizzards?|sweetbreads|chitterlings|kidneys|beef liver|chicken liver|pork liver|beef heart|corn(?:meal)? porridge|ethiopian fresh cheese)\b/i
const staple = /\b(chicken|turkey|ground beef|ground pork|salmon|tuna|eggs?|beans?|lentils?|tofu|oats?|greek yogurt|potatoes?|pasta|rice|tortillas?)\b/i
const everydayDish = /\b(tacos?|burritos?|quesadillas?|wraps?|sandwich(?:es)?|sliders?|burgers?|spaghetti|macaroni|lasagna|chili|casseroles?|enchiladas?|pancakes?|omelettes?|omelets?|meatloaf|stir[- ]fry|fajitas?|rice bowls?|oatmeal|cookie dough|muffins?|meatballs?|chicken breasts?|steak bowls?)\b/i
const seasoning = /\b(dry rubs?|spice (?:blends?|mix(?:es)?)|seasoning(?: blends?| mixes| mix)?|marinades?|barbecue rubs?|bbq rubs?)$/i
const condiment = /\b(sauce|dressing|vinaigrette|syrup|glaze|ketchup|mayonnaise|relish|chutney)$/i
const asksForSeasoning = /\b(bbq|barbe[qc]ue|rubs?|spices?|seasonings?|marinades?|condiments?|sauces?|dressings?|vinaigrette|syrup|glaze|ketchup|mayonnaise|relish|chutney)\b/i

function priority(item: DiscoveryItem, options: Options) {
  const title = item.title?.trim() ?? ''
  const text = title + ', ' + ingredientText(item)
  const q = options.q?.trim().toLowerCase() ?? ''
  const direct = !broadSearch(q)
  const exact = direct && title.toLowerCase().includes(q)
  if (options.diet && conflicts(item, options.diet)) return null
  const extra = seasoning.test(title) || item.mealType === 'condiment'
    || (condiment.test(title) && !/\b(with|in|over)\b/i.test(title))
  if (extra && !asksForSeasoning.test(q) && title.toLowerCase() !== q) return null
  if (exact) return title.toLowerCase() === q ? 2000 : 1000
  if (direct && specialty.test(q)) return text.toLowerCase().includes(q) ? 500 : 0
  const preferred = favorites.includes(item.cuisineType ?? '')
  if (options.cuisine === 'everyday' && !direct && specialty.test(text)) return null
  if (direct && !asksForSeasoning.test(q)) return preferred && options.cuisine === 'everyday' && !specialty.test(text) ? 1 : 0
  if (extra) return 100
  if (specialty.test(text)) return -2
  if (item.mealType === 'drink') return -1
  const meal = /^(breakfast|lunch|dinner)$/i.test(item.mealType ?? '')
  const protein = options.diet === 'high_protein' || !!q && broadSearch(q)
  return (meal ? 3 : 0) + (everydayDish.test(title) ? 4 : 0) + (staple.test(text) ? 1 : 0)
    + (protein && (item.protein ?? 0) >= 20 ? 5 : 0)
}

export function everydayFirst<T extends DiscoveryItem>(page: T[], options: Options = {}): T[] {
  return page.flatMap(item => {
    const score = priority(item, options)
    return score === null ? [] : [{ item, score }]
  }).sort((a,b) => b.score - a.score).map(({ item }) => item)
}
