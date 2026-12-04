import type { ProgramDay, ProgramExercise } from '@/components/training/ProgramBuilder'
import { getExerciseById } from '@/lib/exercises'
import { defaultPrescription, quickEntryToSets } from './program-scheduling'

interface StarterExercise {
  id: string
  reps: [number, number]
  trackingType?: ProgramExercise['trackingType']
  restSeconds?: number
  notes?: string
}

const dumbbellAccessories: StarterExercise[] = [
  { id: '0292', reps: [8, 12], notes: 'Reps per arm. Support your free hand on the bench.' },
  { id: '1459', reps: [8, 12] },
  {
    id: '0276', reps: [6, 10], trackingType: 'bodyweight', restSeconds: 45,
    notes: 'Reps per side. Move slowly and keep your lower back steady.',
  },
]

const dumbbellWorkoutA = {
  name: 'Full Body A',
  focus: 'Full-body strength',
  exercises: [
    { id: '1760', reps: [8, 12] },
    { id: '0289', reps: [8, 12] },
    ...dumbbellAccessories,
  ] satisfies StarterExercise[],
}

const dumbbellWorkoutB = {
  name: 'Full Body B',
  focus: 'Full-body strength',
  exercises: [
    { id: '0381', reps: [8, 10], notes: 'Reps per leg. Start with bodyweight if you need to practice balance.' },
    { id: '0404', reps: [8, 12] },
    ...dumbbellAccessories,
  ] satisfies StarterExercise[],
}

export const starterPrograms = [{
  slug: 'dumbbell-foundations',
  name: 'Dumbbell Foundations',
  summary: 'Beginner · 3 days a week · Dumbbells and a bench',
  description: 'Build a full-body strength routine on three nonconsecutive days. Start with weights that leave about 2–3 reps in reserve. Once every set reaches the top of its rep range with good form, try the next small weight increase and work back up from the low end.',
  schedule: [
    { weekday: 0, workout: dumbbellWorkoutA },
    { weekday: 2, workout: dumbbellWorkoutB },
    { weekday: 4, workout: dumbbellWorkoutA },
  ],
}]

function buildExercise(
  key: string,
  { id: exerciseId, reps: [repsMin, repsMax], trackingType = 'strength', restSeconds = 90, notes = '' }: StarterExercise,
): ProgramExercise {
  const exercise = getExerciseById(exerciseId)
  if (!exercise) throw new Error(`Starter program exercise ${exerciseId} is missing from the catalog`)

  const sets = quickEntryToSets({
    ...defaultPrescription(trackingType),
    sets: 2,
    repsMin,
    repsMax,
    rest: restSeconds,
  }).map(set => ({ ...set, notes: null }))

  return { key, exerciseId, exercise, trackingType, notes, restSeconds, sets }
}

export function getStarterProgram(slug: string) {
  const program = starterPrograms.find(item => item.slug === slug)
  if (!program) return null

  const days: ProgramDay[] = program.schedule.map(({ weekday, workout }, dayIndex) => {
    const key = `day-${dayIndex}`
    return {
      key,
      name: workout.name,
      focus: workout.focus,
      weekday,
      exercises: workout.exercises.map((exercise, index) => buildExercise(`${key}-exercise-${index}`, exercise)),
    }
  })

  return { name: program.name, description: program.description, days }
}
