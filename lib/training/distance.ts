// All stored distances are metres. These bounds fit the existing Decimal(10,2) columns.
export const MAX_DISTANCE_M = 1_000_000
export function validDistanceM(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_DISTANCE_M
}
export function parseDistanceM(input: string): number | null {
  if (!input.trim()) return null
  const n = Number(input)
  if (!validDistanceM(n)) return null
  const rounded = Math.round(n * 100) / 100
  return validDistanceM(rounded) ? rounded : null
}
export function formatDistanceM(distance: number | string): string {
  const m = Number(distance)
  return m >= 1000 ? `${Number((m / 1000).toFixed(3))} km` : `${Number(m.toFixed(2))} m`
}

// Metres remain the single persisted unit. Short drills can be entered in yards
// or feet without changing the user's global running distance preference.
export const DISTANCE_UNITS = ['m', 'yd', 'ft', 'km', 'mi'] as const
export type AthleticDistanceUnit = typeof DISTANCE_UNITS[number]
const METRES_PER_UNIT: Record<AthleticDistanceUnit, number> = {
  m: 1, yd: 0.9144, ft: 0.3048, km: 1000, mi: 1609.344,
}

/** Blank is an intentionally unset distance; NaN is a visible invalid draft.
 * Callers must reject NaN before serializing (JSON converts it to null). */
export function parseDistanceInput(input: string, unit: AthleticDistanceUnit): number | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)) return NaN
  const metres = Math.round(Number(trimmed) * METRES_PER_UNIT[unit] * 100) / 100
  return validDistanceM(metres) ? metres : NaN
}

export function distanceInputText(metres: number | string | null | undefined, unit: AthleticDistanceUnit): string {
  if (metres == null || !validDistanceM(Number(metres))) return ''
  // Up to six decimal places for large units preserves centimetre resolution
  // within a few millimetres when the user switches between units.
  return String(Number((Number(metres) / METRES_PER_UNIT[unit]).toFixed(6)))
}

export function distanceLabel(metres: number | string, unit: AthleticDistanceUnit): string {
  if (!validDistanceM(Number(metres))) return '—'
  const decimals = unit === 'mi' || unit === 'km' ? 3 : 2
  const rounded = Number((Number(metres) / METRES_PER_UNIT[unit]).toFixed(decimals))
  return rounded > 0 ? `${rounded} ${unit}` : formatDistanceM(metres)
}

/** Pace is derived only from actual, positive elapsed time and distance. */
export function runningPace(metres: number | string | null | undefined, seconds: number | null | undefined, unit: 'mi' | 'km'): string | null {
  if (metres == null || !validDistanceM(Number(metres)) || typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null
  const paceSeconds = Math.round(seconds * METRES_PER_UNIT[unit] / Number(metres))
  if (!Number.isSafeInteger(paceSeconds) || paceSeconds <= 0) return null
  return `${Math.floor(paceSeconds / 60)}:${String(paceSeconds % 60).padStart(2, '0')} /${unit}`
}
