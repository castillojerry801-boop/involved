import { supportsDistanceTracking } from '@/lib/training/athletic-classification'
import { defaultPrescription, quickEntryToSets } from '@/lib/training/program-scheduling'
import { validDistanceM } from '@/lib/training/distance'
import { getTrackingFields, type TrackingType } from '@/lib/training/tracking-types'

export function trainerTrackingFields(name: string, trackingType: string, existingDistance = false) {
  return {
    ...getTrackingFields(trackingType as TrackingType),
    showDistance: existingDistance || supportsDistanceTracking(name, trackingType),
  }
}

export function trainerDefaultSets(name: string, trackingType: string) {
  return quickEntryToSets(defaultPrescription(trackingType, name)).map(s => ({
    setNumber: s.setNumber,
    targetRepsMin: s.targetRepsMin ?? undefined,
    targetRepsMax: s.targetRepsMax ?? undefined,
    targetWeightKg: s.targetWeightKg ?? undefined,
    targetDurationSeconds: s.targetDurationSeconds ?? undefined,
    targetDistanceM: s.targetDistanceM ?? undefined,
    restSeconds: s.restSeconds ?? undefined,
  }))
}

/** Validate athletic fields at every trainer write boundary. Accept null/absent
 * targets and the existing duration convention of nonnegative integer seconds. */
export function validTrainerSetTargets(sets: unknown): boolean {
  if (!Array.isArray(sets)) return false
  return sets.every(set => {
    if (!set || typeof set !== 'object') return false
    const { targetDistanceM: distance, targetDurationSeconds: duration } = set
    return (distance == null || validDistanceM(distance)) &&
      (duration == null || (typeof duration === 'number' && Number.isInteger(duration) && duration >= 0 && duration <= 2147483647))
  })
}

export function validTrainerProgramTargets(days: unknown): boolean {
  if (!Array.isArray(days)) return false
  return days.every(day => day && typeof day === 'object' && Array.isArray(day.exercises) &&
    day.exercises.every((ex: unknown) => !!ex && typeof ex === 'object' && 'sets' in ex && validTrainerSetTargets(ex.sets)))
}
