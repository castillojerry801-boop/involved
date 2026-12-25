interface DiscoveryItem {
  title?: string
  mealType?: string
  ingredients?: string | Array<{ name?: string }>
}

// Search currently returns comma-separated ingredients, while detail uses objects.
// Rank by the dish and groceries, irrespective of cuisine.
const specialty = /\b(plantain cakes?|tongues?|lengua|tripe|oxtails?|offal|gizzards?|sweetbreads|chitterlings|kidneys|beef liver|chicken liver|pork liver|beef heart)\b/i
const staple = /\b(chicken|turkey|ground beef|ground pork|salmon|tuna|eggs?|beans?|lentils?|tofu|oats?|greek yogurt|potatoes?|pasta|rice|tortillas?)\b/i
const everydayDish = /\b(tacos?|burritos?|quesadillas?|wraps?|sandwich(?:es)?|sliders?|burgers?|spaghetti|macaroni|lasagna|chili|casseroles?|enchiladas?|pancakes?|omelettes?|omelets?|meatloaf|stir[- ]fry|fajitas?|rice bowls?|oatmeal)\b/i

function priority(item: DiscoveryItem) {
  const title = item.title ?? ''
  const ingredients = Array.isArray(item.ingredients)
    ? item.ingredients.map(i => i?.name).join(', ')
    : item.ingredients ?? ''
  const text = title + ', ' + ingredients
  if (specialty.test(text)) return -2
  if (/^(drink|condiment)$/i.test(item.mealType ?? '') || /\bdry rub\b/i.test(title)) return -1
  const meal = /^(breakfast|lunch|dinner)$/i.test(item.mealType ?? '')
  return (meal ? 3 : 0) + (everydayDish.test(title) ? 2 : 0) + (staple.test(text) ? 1 : 0)
}

// Keep the same page membership and the provider's order for ties.
export function everydayFirst<T extends DiscoveryItem>(page: T[]): T[] {
  return page.map(item => ({ item, score: priority(item) }))
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item)
}
