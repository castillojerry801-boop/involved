import type { ResolvedPrescription } from './prescription'

export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60)
  if (m < 60) return `${m}m`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

export function formatTargetTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  if (minutes === 0) return `${remainder} sec`
  return remainder ? `${minutes} min ${remainder} sec` : `${minutes} min`
}
export function formatProgramTarget(target: ResolvedPrescription, distance: string | null): string {
  const time = target.durationSeconds === null ? null : formatTargetTime(target.durationSeconds)
  const effort = time ?? distance
  if (effort !== null) {
    const parts = [target.sets > 1 ? `${target.sets} × ${effort}` : effort]
    if (time !== null && distance !== null) parts.push(distance)
    if (target.load !== null) parts.push(`${target.load} kg`)
    if (target.targetRpe !== null) parts.push(`RPE ${target.targetRpe}`)
    if (target.sets > 1 && target.restSeconds) parts.push(`${formatTargetTime(target.restSeconds)} recovery`)
    return parts.join(' · ')
  }

  const { repsMin, repsMax } = target
  const reps = repsMin !== null && repsMax !== null && repsMin !== repsMax
    ? `${repsMin}–${repsMax}`
    : repsMin ?? repsMax ?? '—'
  const parts = [`${target.sets} × ${reps}`]
  if (target.targetRir !== null) parts.push(`RIR ${target.targetRir}`)
  if (target.load !== null) parts.push(`${target.load} kg`)
  return parts.join(' · ')
}
