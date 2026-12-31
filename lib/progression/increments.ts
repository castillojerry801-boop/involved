// Equipment-aware minimum weight-increment table (kg).
// Keys are normalized lower-case equipment strings.
const INCREMENT_TABLE: Record<string, number> = {
  'barbell':          2.5,
  'olympic barbell':  2.5,
  'dumbbell':         2.0,
  'cable':            2.5,
  'leverage machine': 2.5,
  'machine':          2.5,
  'kettlebell':       4.0,
}

export const DEFAULT_INCREMENT_KG = 2.5

// Returns the minimum recommended weight increment for the given equipment string.
// Falls back to DEFAULT_INCREMENT_KG for unrecognised equipment.
// customIncrementKg, when positive, overrides the equipment-based lookup.
export function getWeightIncrement(equipment: string, customIncrementKg?: number): number {
  if (customIncrementKg != null && customIncrementKg > 0) return customIncrementKg
  const key = equipment.trim().toLowerCase().replace(/[-_]/g, ' ').replace(/\s+/g, ' ')
  return INCREMENT_TABLE[key] ?? DEFAULT_INCREMENT_KG
}
