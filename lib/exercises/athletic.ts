import raw from '@/data/involved-athletic-exercises.json'
import type { ExerciseMeta } from '@/lib/exercises'
import { athleticBrowseFamilies, athleticProfile, normalizeAthleticName } from '@/lib/training/athletic-classification'
import { gymAllowsEquipment } from '@/lib/training/gym-equipment'

type OriginalExercise = ExerciseMeta & { aliases: string[]; originalVisualPath?: string }
export const athleticExercises: OriginalExercise[] = raw.map(ex => ({
  ...ex,
  trackingType: athleticProfile(ex.name)?.trackingType ?? 'bodyweight',
}))
const byId = new Map(athleticExercises.map(ex => [ex.id, ex]))
export function getAthleticExercise(id: string) { return byId.get(id) }

export function matchesAthleticName(ex: OriginalExercise, query: string): boolean {
  const q = normalizeAthleticName(query)
  if (!q) return !query.trim()
  return [ex.name, ...ex.aliases].some(name => normalizeAthleticName(name).includes(q))
}

export function searchAthleticExercises(opts: { q?: string; movement?: string; equipment?: string; gymEquipment?: readonly string[] | null }): OriginalExercise[] {
  return athleticExercises.filter(ex => {
    const profile = athleticProfile(ex.name)
    if (opts.movement && (!profile || !athleticBrowseFamilies(profile).some(family => family === opts.movement))) return false
    if (opts.equipment && ex.equipment.toLowerCase() !== opts.equipment.toLowerCase()) return false
    if (opts.gymEquipment != null && !gymAllowsEquipment(ex.equipment, opts.gymEquipment)) return false
    return matchesAthleticName(ex, opts.q ?? '')
  })
}
