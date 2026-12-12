export type UnitSystem = 'us' | 'metric'

// Weight
export function kgToLb(kg: number): number { return Math.round(kg * 2.20462 * 10) / 10 }
export function lbToKg(lb: number): number { return Math.round((lb / 2.20462) * 1000) / 1000 }

// Length (body measurements)
export function cmToIn(cm: number): number { return Math.round((cm / 2.54) * 10) / 10 }
export function inToCm(inches: number): number { return Math.round(inches * 2.54 * 10) / 10 }

// Height
export function cmToFtIn(cm: number): { ft: number; in: number } {
  const totalInches = cm / 2.54
  return { ft: Math.floor(totalInches / 12), in: Math.round(totalInches % 12) }
}
export function ftInToCm(ft: number, inches: number): number {
  return Math.round((ft * 12 + inches) * 2.54 * 10) / 10
}

// Display helpers
export function displayWeight(kg: number, system: UnitSystem): string {
  return system === 'us' ? `${kgToLb(kg)} lb` : `${kg} kg`
}
export function displayLength(cm: number, system: UnitSystem): string {
  return system === 'us' ? `${cmToIn(cm)} in` : `${cm} cm`
}
export function displayHeight(cm: number, system: UnitSystem): string {
  if (system === 'us') {
    const { ft, in: inches } = cmToFtIn(cm)
    return `${ft}′ ${inches}″`
  }
  return `${cm} cm`
}

// Default to 'us' when no preference stored
export function resolveUnitSystem(pref: string | null | undefined): UnitSystem {
  return pref === 'metric' ? 'metric' : 'us'
}

// Identity-safe save helper: returns the original SI value for untouched fields,
// converts only fields the user actually changed.
export function resolveFieldForSave({
  original,
  displayValue,
  isDirty,
  convertFn,
}: {
  original:     number | null
  displayValue: string
  isDirty:      boolean
  unitSystem:   UnitSystem  // kept in signature for test clarity; convert logic is in convertFn
  convertFn:    (v: number) => number
}): number | null {
  if (!isDirty) return original
  const n = parseFloat(displayValue)
  if (isNaN(n) || n <= 0) return null
  return convertFn(n)
}
