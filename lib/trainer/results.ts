export const metricLabels = {
  weight: 'Heaviest weight', reps: 'Most reps', duration: 'Longest duration',
  distance: 'Longest distance', estimated_1rm: 'Estimated 1RM', volume_kg: 'Total volume',
}

export function bestRecords<T extends { workoutId: string | null; exerciseId: string; metric: string; value: unknown }>(records: T[]) {
  const best = new Map<string | number, T>()
  records.forEach((record, index) => {
    const key = record.workoutId ? JSON.stringify([record.workoutId, record.exerciseId, record.metric]) : index
    const prior = best.get(key)
    if (!prior || Number(prior.value) < Number(record.value)) best.set(key, record)
  })
  return [...best.values()]
}

export type ResultSet = {
  setNumber: number
  targetReps: number | null
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetWeightKg: string | null
  targetDurationSeconds: number | null
  targetDistanceM: string | null
  actualReps: number | null
  actualWeightKg: string | null
  actualDurationSeconds: number | null
  actualDistanceM: string | null
  completed: boolean
}

export function describeResult(s: ResultSet, target: boolean, weight: (kg: number) => string) {
  if (!target && !s.completed) return 'Pending'
  const kg = target ? s.targetWeightKg : s.actualWeightKg
  const reps = target ? s.targetRepsMin ?? s.targetReps : s.actualReps
  const seconds = target ? s.targetDurationSeconds : s.actualDurationSeconds
  const distance = target ? s.targetDistanceM : s.actualDistanceM
  const range = target && s.targetRepsMax != null && s.targetRepsMax !== reps ? '–' + s.targetRepsMax : ''
  return [
    kg != null && weight(Number(kg)),
    reps != null && reps + range + ' reps',
    seconds != null && seconds + ' s',
    distance != null && distance + ' m',
  ].filter(Boolean).join(' · ') || '—'
}
