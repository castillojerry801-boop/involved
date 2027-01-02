import { athleticTrackingType } from '@/lib/training/athletic-classification'
import type { ExerciseMeta } from '@/lib/exercises'
import { gymAllowsEquipment, gymEquipmentKey } from './gym-equipment'
import type { TrackingType } from './tracking-types'

export type Alternative = {
  exerciseId: string
  name: string
  target: string
  equipment: string
  reason: string
  trackingType: TrackingType
}

// Match specific movement families, not merely broad body parts. Ambiguous
// exercises get no automatic recommendation rather than an unrelated swap.
export function movementForSwap(name: string): string | null {
  const n = name.toLowerCase().replace(/[-_]/g, ' ')
  if (/\b(stretch|mobility|warm up|activation|clean|snatch|jerk|thruster|jump|plyo|sprint|rehab|isometric|hold)\b/.test(n)) return null
  if (/\b(leg|hamstring|nordic)\s+curl\b/.test(n)) return 'leg curl'
  if (/\b(leg|knee)\s+extension\b/.test(n)) return 'leg extension'
  if (/\bhip thrust\b|\bglute bridge\b/.test(n)) return 'hip thrust'
  if (/\b(romanian|stiff leg|straight leg)\b.*\bdeadlift\b|\brdl\b/.test(n)) return 'rdl'
  if (/\bdeadlift\b/.test(n)) return 'deadlift'
  if (/\bgood morning\b/.test(n)) return 'good morning'
  if (/\bcalf (raise|press)\b/.test(n)) return 'calf raise'
  if (/\b(lunge|split squat|step up|bulgarian)\b/.test(n)) return 'lunge'
  if (/\b(squat|leg press)\b/.test(n)) return 'squat'
  if (/\b(front raise|front delt raise)\b/.test(n)) return 'front raise'
  if (/\b(lateral raise|side raise)\b/.test(n)) return 'lateral raise'
  if (/\b(rear delt|reverse fly|reverse pec deck|face pull)\b/.test(n)) return 'rear delt'
  if (/\bshrug\b/.test(n)) return 'shrug'
  if (/\b(shoulder press|overhead press|military press|arnold press)\b/.test(n)) return 'overhead press'
  if (/\b(fly|flye|flyes|flies|pec deck|crossover)\b/.test(n)) return 'chest fly'
  if (/\b(bench press|chest press|floor press|push\s?up)\b/.test(n)) {
    return /\bincline\b/.test(n) ? 'incline press' : /\bdecline\b/.test(n) ? 'decline press' : 'chest press'
  }
  if (/\b(upright row)\b/.test(n)) return 'upright row'
  if (/\b(row|rowing)\b/.test(n) && !/\b(machine|ergometer)\s+rowing\b/.test(n)) return 'row'
  if (/\b(pulldown|pull\s?up|chin\s?up)\b/.test(n)) return 'vertical pull'
  if (/\b(wrist|forearm)\b.*\bcurl\b/.test(n)) return 'wrist curl'
  if (/\b(curl|curls)\b/.test(n)) return 'biceps curl'
  if (/\b(triceps?|skull crusher|pushdown|kickback)\b/.test(n) && /\b(extension|pushdown|skull crusher|kickback)\b/.test(n)) return 'triceps extension'
  if (/\bhip abduction\b/.test(n)) return 'hip abduction'
  if (/\bhip adduction\b/.test(n)) return 'hip adduction'
  return null
}

export function swapMuscle(value: string): string {
  const target = value.toLowerCase().trim().replace(/_/g, ' ')
  if (/^(chest|pecs|pectorals)$/.test(target)) return 'chest'
  if (/^(back|lats|upper back|latissimus dorsi)$/.test(target)) return 'back'
  if (/^(shoulders|delts|deltoids)$/.test(target)) return 'shoulders'
  if (/^(quadriceps|quads)$/.test(target)) return 'quads'
  if (/^(biceps|bicep)$/.test(target)) return 'biceps'
  if (/^(triceps|tricep)$/.test(target)) return 'triceps'
  if (/^(calves|calf)$/.test(target)) return 'calves'
  return target
}

export function replacementTrackingType(exercise: Pick<ExerciseMeta, 'name' | 'equipment' | 'bodyPart' | 'ymoveCategory' | 'trackingType'>): TrackingType {
  if (/assisted/i.test(exercise.name + ' ' + exercise.equipment)) return 'assisted'
  if (exercise.trackingType && !isRepTracking(exercise.trackingType)) return exercise.trackingType as TrackingType
  const athletic = athleticTrackingType(exercise.name, exercise.ymoveCategory, exercise.equipment)
  if (athletic) return athletic
  if (exercise.bodyPart.toLowerCase() === 'cardio' || exercise.ymoveCategory?.toLowerCase() === 'cardio') return 'cardio'
  return gymEquipmentKey(exercise.equipment) === 'body weight' ? 'bodyweight' : 'strength'
}

export function isRepTracking(type: string): boolean {
  return ['strength', 'bodyweight', 'assisted'].includes(type)
}

function normalizedName(name: string): string {
  return name.toLowerCase().replace(/dumbell/g, 'dumbbell').replace(/[^a-z0-9]+/g, ' ').trim()
}

export function rankExerciseAlternatives(
  original: ExerciseMeta,
  candidates: ExerciseMeta[],
  options: { equipment: readonly string[] | null; excluded: Set<string>; favorites: Set<string>; limit?: number },
): Alternative[] {
  const movement = movementForSwap(original.name)
  const muscle = swapMuscle(original.target)
  if (!movement || !muscle || ['unknown', 'full body', 'cardio'].includes(muscle)) return []
  const originalEquipment = gymEquipmentKey(original.equipment)
  const seen = new Set([normalizedName(original.name)])
  const ranked = candidates.filter(candidate =>
    candidate.id !== original.id &&
    !options.excluded.has(candidate.id) &&
    movementForSwap(candidate.name) === movement &&
    swapMuscle(candidate.target) === muscle &&
    gymAllowsEquipment(candidate.equipment, options.equipment) &&
    !/^(rowing machine|treadmill|air bike|stationary bike|elliptical machine|stepmill machine)$/i.test(candidate.equipment) &&
    isRepTracking(replacementTrackingType(candidate)),
  ).map(candidate => ({
    candidate,
    score: (gymEquipmentKey(candidate.equipment) !== originalEquipment ? 100 : 0)
      + (options.favorites.has(candidate.id) ? 30 : 0)
      - Math.min(candidate.name.length, 100) / 10
      - (/dumbell/i.test(candidate.name) ? 5 : 0),
  })).sort((a, b) => b.score - a.score || a.candidate.name.localeCompare(b.candidate.name) || a.candidate.id.localeCompare(b.candidate.id))

  // First show different equipment types, then fill remaining slots with
  // legitimate variations. Avoid duplicate display names.
  const result: Alternative[] = []
  const usedTypes = new Set<string>()
  for (const diverse of [true, false]) {
    for (const { candidate } of ranked) {
      if (result.length >= (options.limit ?? 5)) return result
      const name = normalizedName(candidate.name)
      const equipment = gymEquipmentKey(candidate.equipment)
      if (seen.has(name) || (diverse && usedTypes.has(equipment))) continue
      seen.add(name)
      usedTypes.add(equipment)
      result.push({
        exerciseId: candidate.id, name: candidate.name, target: candidate.target,
        equipment: candidate.equipment, trackingType: replacementTrackingType(candidate),
        reason: equipment !== originalEquipment ? 'Same movement and target, different equipment' : 'Same movement and target',
      })
    }
  }
  return result
}
