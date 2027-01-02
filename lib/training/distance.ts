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
