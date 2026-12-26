export const favorites = ['american','mexican','italian']
export const cuisineOptions = [
  ['everyday','Everyday Favorites'], ['american','American'], ['mexican','Mexican'],
  ['italian','Italian'], ['mediterranean','Mediterranean'], ['asian','Asian'], ['all','All Recipes'],
] as const

export function broadSearch(q = '') {
  return !q.trim() || /^(?:high[ -]?)?protein(?: meals?| recipes?)?$/i.test(q.trim())
}
