// Only remove contradictory provider tags. Never infer a restricted diet
// from an incomplete ingredient list.
type Recipe = {
  title?: string
  ingredients?: string | Array<{ name?: string } | string>
}

export function ingredientText(recipe: Recipe) {
  return Array.isArray(recipe.ingredients)
    ? recipe.ingredients.map(i => typeof i === 'string' ? i : i?.name).join(', ')
    : recipe.ingredients ?? ''
}

const meats = [
  /\b(?:bison|beef|veal|venison|elk|pork|lamb|mutton|goat meat|rabbit|boar|oxtails?|tripe|lard|tallow|gelatin)\b/,
  /\b(?:chickens?|turkey|poultry|duck|goose|quail|pheasant|hens?|drumsticks?|buffalo wings?)\b/,
  /\b(?:steaks?|ribs?|ribeyes?|rib eyes?|sirloin|tenderloin|brisket|filet mignon|porterhouse|meatloaf|meatballs?|ground meat)\b/,
  /\b(?:ham|bacon|pancetta|prosciutto|pepperoni|chorizo|salami|sausages?|bratwurst|kielbasa|carnitas|barbacoa)\b/,
  /\b(?:seafood|fish|shellfish|salmon|tuna|tilapia|cod|haddock|trout|halibut|snapper|anchov(?:y|ies)|sardines?|mahi mahi|catfish|swordfish|sea bass|mackerel)\b/,
  /\b(?:shrimp|prawns?|lobsters?|crab|scallops?|oysters?|clams?|mussels?|squid|calamari|octopus|bonito)\b/,
]
const animalProducts = /\b(?:eggs?|milk|butter|ghee|cream|cheese|cheddar|parmesan|mozzarella|ricotta|feta|paneer|yogurt|yoghurt|honey|whey|casein|mayonnaise|mayo)\b/

export function conflicts(recipe: Recipe, diet: string) {
  if (diet !== 'vegan' && diet !== 'vegetarian') return false
  const food = [recipe.title, ingredientText(recipe)].join(', ').toLowerCase()
    .replace(/[-‐‑–—\s]+/g, ' ')
    .replace(/\b(?:vegan|plant based|vegetarian|mock|meatless|beyond|impossible) (?:ground )?(?:beef|chicken|pork|turkey|sausages?|chorizo|bacon|meatballs?|meatloaf|steaks?|fish|tuna|cheese|cream cheese|butter|milk|yogurt|mayo|mayonnaise|eggs?)\b/g, '')
    .replace(/\b(?:peanut|almond|cashew|sunflower|apple|cocoa|seed|nut) butter\b|\b(?:coconut|almond|oat|soy|rice|cashew|dairy free) (?:milk|cream|yogurt|cheese)\b/g, '')
    .replace(/\b(?:beefsteak tomatoes?|egg replacer|flax eggs?|butter beans?|butter lettuce|oyster mushrooms?|steak seasoning|cream of tartar|(?:lentil|tofu|mushroom|soy|seitan|veggie) (?:meatballs?|steaks?|meatloaf|sausages?|chorizo)|cauliflower steaks?|cabbage steaks?|eggplant steaks?|chicken of the woods|poultry seasoning|ribs? of celery|celery ribs?|duck sauce)\b/g, '')
  return meats.some(pattern => pattern.test(food)) || (diet === 'vegan' && animalProducts.test(food))
}
