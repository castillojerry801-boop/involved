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

const homeAccessories: StarterExercise[] = [
  {
    id: '3144', reps: [8, 12], restSeconds: 60,
    notes: 'Sit tall and loop a long resistance band around the middle of both feet. Pull your elbows back and return slowly.',
  },
  {
    id: '3013', reps: [10, 15], trackingType: 'bodyweight', restSeconds: 60,
    notes: 'Keep your feet flat and pause briefly at the top.',
  },
  {
    id: '0276', reps: [6, 10], trackingType: 'bodyweight', restSeconds: 45,
    notes: 'Reps per side. Move slowly and keep your lower back steady.',
  },
]

const homeWorkoutA = {
  name: 'Home Full Body A',
  focus: 'Full-body strength',
  exercises: [
    { id: '3533', reps: [8, 12], trackingType: 'bodyweight', restSeconds: 60 },
    {
      id: '0493', reps: [6, 10], trackingType: 'bodyweight', restSeconds: 60,
      notes: 'Use a fixed countertop or a wall. A higher hand position makes the exercise easier.',
    },
    ...homeAccessories,
  ] satisfies StarterExercise[],
}

const homeWorkoutB = {
  name: 'Home Full Body B',
  focus: 'Full-body strength',
  exercises: [
    {
      id: '3470', reps: [6, 8], trackingType: 'bodyweight', restSeconds: 60,
      notes: 'Reps per leg. Use a fixed countertop for balance, or swap to a bodyweight squat.',
    },
    {
      id: '0997', reps: [8, 12], restSeconds: 60,
      notes: 'Stand on the middle of a long band and press both ends overhead. Use light tension for the first workout.',
    },
    ...homeAccessories,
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
}, {
  slug: 'home-strength',
  name: 'Home Strength',
  summary: 'Beginner · 3 days a week · About 25 min · Long resistance band',
  description: 'Repeat this schedule for six weeks, with a rest day between workouts. In week one, start at the low end of each rep range and finish each set feeling like you could do 2–3 more reps. Add reps as you get stronger. Once both sets reach the top of the range with good form, try a stronger band or a harder variation and start at the low end again. If you miss a workout, do it on your next available day and keep a rest day between sessions.',
  schedule: [
    { weekday: 0, workout: homeWorkoutA },
    { weekday: 2, workout: homeWorkoutB },
    { weekday: 4, workout: homeWorkoutA },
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
