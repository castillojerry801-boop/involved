import { formatDistanceM } from './distance'
/**
 * Helpers for previous-session history display on the workout page.
 */

export type TrackingType =
  | 'strength' | 'bodyweight' | 'assisted' | 'cardio'
  | 'carry' | 'isometric' | 'intervals'

export interface HistorySet {
  setNumber: number
  setType: string
  actualReps: number | null
  actualWeightKg: number | null
  actualDurationSeconds: number | null
  actualDistanceM?: number | null
  rpe?: number | null
  rir?: number | null
}

/** Minimal shape accepted by sessionHasActualData — compatible with Prisma's Decimal type. */
export interface HasActualDataSet {
  actualReps: number | null
  actualWeightKg: { toNumber?: () => number } | number | null
  actualDurationSeconds: number | null
  actualDistanceM?: { toNumber?: () => number } | number | null
}

/**
 * Returns true if at least one set has recorded actual performance data.
 * Sets completed via voice "complete_set" are marked completed=true but have
 * all actual fields as null — those sessions must be skipped for display.
 * Accepts Prisma Decimal or plain number for actualWeightKg.
 */
export function sessionHasActualData(sets: HasActualDataSet[]): boolean {
  return sets.some(
    s => s.actualReps !== null || s.actualWeightKg !== null || s.actualDurationSeconds !== null || s.actualDistanceM != null,
  )
}

/**
 * Format a single historical set for display.
 * Never substitutes target/prescribed values for missing actuals.
 * Returns '—' when no actual data is recorded.
 */
export function formatSetSummary(
  s: HistorySet,
  tracking: TrackingType,
  display: (kg: number) => string,
  distanceDisplay: (m: number) => string = formatDistanceM,
): string {
  const parts: string[] = []
  if (
    (tracking === 'strength' || tracking === 'assisted' || tracking === 'carry') &&
    s.actualWeightKg != null
  )
    parts.push(display(s.actualWeightKg))
  if (
    (tracking === 'strength' || tracking === 'bodyweight' || tracking === 'assisted') &&
    s.actualReps != null
  )
    parts.push(`× ${s.actualReps}`)
  if (
    (tracking === 'cardio' || tracking === 'isometric' || tracking === 'intervals' || tracking === 'carry') &&
    s.actualDurationSeconds != null
  )
    parts.push(`${s.actualDurationSeconds}s`)
  if (s.actualDistanceM != null && Number(s.actualDistanceM) > 0) parts.push(distanceDisplay(s.actualDistanceM))
  return parts.join(' ') || '—'
}
