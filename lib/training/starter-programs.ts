import type { ProgramDay, ProgramExercise } from '@/components/training/ProgramBuilder'
import { getExerciseById } from '@/lib/exercises'
import { defaultPrescription, quickEntryToSets } from './program-scheduling'
import type { PersistedWeekProgression } from './prescription'
import { starterEndurancePrograms } from './starter-endurance'
import { starterHybridProgram } from './starter-hybrid'

interface StarterExercise {
  id: string
  reps?: [number, number]
  sets?: number
  durationSeconds?: number
  weekProgressions?: PersistedWeekProgression[]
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

const gymUpperA = {
  name: 'Upper A',
  focus: 'Bench press and upper-body strength',
  exercises: [
    { id: '0025', reps: [5, 8], sets: 3, restSeconds: 150 },
    { id: '0861', reps: [8, 12], sets: 3, restSeconds: 120 },
    { id: '0198', reps: [8, 12], sets: 3 },
    { id: '0334', reps: [12, 15], restSeconds: 60 },
    { id: '0201', reps: [10, 15], restSeconds: 60 },
    { id: '0294', reps: [10, 15], restSeconds: 60 },
  ] satisfies StarterExercise[],
}

const gymLowerA = {
  name: 'Lower A',
  focus: 'Squat and hinge strength',
  exercises: [
    { id: '0043', reps: [5, 8], sets: 3, restSeconds: 150 },
    { id: '0085', reps: [6, 10], sets: 3, restSeconds: 120 },
    { id: '0586', reps: [10, 15] },
    { id: '0417', reps: [10, 15], restSeconds: 60 },
    { id: '0276', reps: [6, 10], trackingType: 'bodyweight', restSeconds: 45, notes: 'Reps per side.' },
  ] satisfies StarterExercise[],
}

const gymUpperB = {
  name: 'Upper B',
  focus: 'Incline pressing, back and arms',
  exercises: [
    { id: '0314', reps: [8, 12], sets: 3, restSeconds: 120 },
    { id: '0327', reps: [8, 12], sets: 3, restSeconds: 120 },
    { id: '0405', reps: [8, 12], sets: 3 },
    { id: '0198', reps: [10, 15] },
    { id: '1724', reps: [10, 15], restSeconds: 60 },
    { id: '0313', reps: [10, 15], restSeconds: 60 },
  ] satisfies StarterExercise[],
}

const gymLowerB = {
  name: 'Lower B',
  focus: 'Leg press, single-leg work and hamstrings',
  exercises: [
    { id: '0739', reps: [8, 12], sets: 3, restSeconds: 120 },
    { id: '0381', reps: [8, 12], restSeconds: 90, notes: 'Reps per leg.' },
    { id: '0599', reps: [10, 15], sets: 3 },
    { id: '0585', reps: [10, 15], restSeconds: 60 },
    { id: '0594', reps: [12, 15], restSeconds: 60 },
  ] satisfies StarterExercise[],
}

const classicChestAndBiceps = {
  name: 'Chest & Biceps',
  focus: 'Chest presses, flyes and curls',
  exercises: [
    { id: '0025', reps: [5, 8], sets: 3, restSeconds: 150 },
    { id: '0314', reps: [8, 12], sets: 3, restSeconds: 120 },
    { id: '0308', reps: [10, 15], restSeconds: 75 },
    { id: '0294', reps: [8, 12], sets: 3, restSeconds: 75 },
    { id: '0313', reps: [10, 15], restSeconds: 75 },
  ] satisfies StarterExercise[],
}

const classicBackAndTriceps = {
  name: 'Back & Triceps',
  focus: 'Rows, pulldowns and triceps work',
  exercises: [
    { id: '0861', reps: [8, 12], sets: 3, restSeconds: 120 },
    { id: '0198', reps: [8, 12], sets: 3, restSeconds: 90 },
    { id: '0327', reps: [10, 12], restSeconds: 90 },
    { id: '0201', reps: [10, 15], sets: 3, restSeconds: 75 },
    { id: '1724', reps: [10, 15], restSeconds: 75 },
  ] satisfies StarterExercise[],
}

const classicLegs = {
  name: 'Legs',
  focus: 'Quads, hamstrings, glutes and calves',
  exercises: [
    { id: '0043', reps: [5, 8], sets: 3, restSeconds: 150 },
    { id: '1459', reps: [8, 12], sets: 3, restSeconds: 120 },
    { id: '0585', reps: [10, 15], restSeconds: 75 },
    { id: '0599', reps: [10, 15], restSeconds: 75 },
    { id: '0417', reps: [10, 15], sets: 3, restSeconds: 75 },
  ] satisfies StarterExercise[],
}

const classicShoulders = {
  name: 'Shoulders',
  focus: 'Overhead press, side delts, rear delts and traps',
  exercises: [
    { id: '0405', reps: [6, 10], sets: 3, restSeconds: 120 },
    { id: '0334', reps: [12, 15], sets: 3, restSeconds: 60 },
    { id: '0383', reps: [12, 15], sets: 3, restSeconds: 60 },
    { id: '0406', reps: [10, 15], restSeconds: 75 },
  ] satisfies StarterExercise[],
}

export const starterPrograms = [{
  slug: 'dumbbell-foundations',
  name: 'Dumbbell Foundations',
  category: 'Strength',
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
  category: 'Strength',
  summary: 'Beginner · 3 days a week · About 25 min · Long resistance band',
  description: 'Repeat this schedule for six weeks, with a rest day between workouts. In week one, start at the low end of each rep range and finish each set feeling like you could do 2–3 more reps. Add reps as you get stronger. Once both sets reach the top of the range with good form, try a stronger band or a harder variation and start at the low end again. If you miss a workout, do it on your next available day and keep a rest day between sessions.',
  schedule: [
    { weekday: 0, workout: homeWorkoutA },
    { weekday: 2, workout: homeWorkoutB },
    { weekday: 4, workout: homeWorkoutA },
  ],
}, {
  slug: 'gym-strength-and-muscle',
  name: 'Gym Strength & Muscle',
  category: 'Strength',
  summary: 'Regular lifters · 4 days a week · About 45–60 min · Full gym',
  description: 'Repeat this upper/lower split for six weeks. Do a few lighter warm-up sets before the first lift. In week one, pick loads that leave 2–3 reps in reserve. Add reps within the range over time. Once every working set reaches the top of its range with good form, make the smallest available weight increase and work up from the low end again. If you miss a day, pick up with that workout the next time you train and keep a day between sessions that train the same muscles.',
  schedule: [
    { weekday: 0, workout: gymUpperA },
    { weekday: 1, workout: gymLowerA },
    { weekday: 3, workout: gymUpperB },
    { weekday: 4, workout: gymLowerB },
  ],
}, {
  slug: 'classic-strength-split',
  name: 'Classic Strength Split',
  category: 'Strength',
  summary: '4 days a week · Muscle-group split · Straight sets',
  description: 'Repeat this gym split each week. Do a few lighter warm-up sets before the first lift, then complete all working sets for one exercise before moving to the next. Use the same weight for your working sets and aim to finish with about 2 reps in reserve. When every set reaches the top of its rep range with good form, use the smallest available weight increase next time.',
  schedule: [
    { weekday: 0, workout: classicChestAndBiceps },
    { weekday: 1, workout: classicBackAndTriceps },
    { weekday: 3, workout: classicLegs },
    { weekday: 4, workout: classicShoulders },
  ],
}, ...starterEndurancePrograms, starterHybridProgram]

function buildExercise(
  key: string,
  {
    id: exerciseId,
    reps,
    sets: workingSets = 2,
    durationSeconds,
    weekProgressions,
    trackingType = 'strength',
    restSeconds = 90,
    notes = '',
  }: StarterExercise,
): ProgramExercise {
  const exercise = getExerciseById(exerciseId)
  if (!exercise) throw new Error(`Starter program exercise ${exerciseId} is missing from the catalog`)

  const sets = quickEntryToSets({
    ...defaultPrescription(trackingType),
    sets: workingSets,
    repsMin: reps?.[0] ?? null,
    repsMax: reps?.[1] ?? null,
    duration: durationSeconds ?? null,
    rest: restSeconds,
  }).map(set => ({ ...set, notes: null }))

  return { key, exerciseId, exercise, trackingType, notes, restSeconds, sets, weekProgressions }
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

  const durationWeeks = 'durationWeeks' in program ? program.durationWeeks : undefined
  return { name: program.name, description: program.description, days, durationWeeks }
}
