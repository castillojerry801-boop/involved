import { cardioWorkout, minutes } from './starter-endurance'

function lift(id: string, reps: [number, number], mainLift = false, notes?: string) {
  return {
    id,
    reps,
    notes,
    sets: mainLift ? 3 : 2,
    restSeconds: mainLift ? 150 : 90,
    weekProgressions: [
      { week: 1, targetRir: 3 },
      { week: 2, targetRir: 3 },
      { week: 3, targetRir: 2 },
      { week: 4, sets: mainLift ? 2 : 1, targetRir: 4, deload: true },
      { week: 5, targetRir: 2 },
      { week: 6, sets: mainLift ? 4 : 2, targetRir: 2 },
      { week: 7, sets: mainLift ? 4 : 2, targetRir: 2 },
      { week: 8, sets: 2, targetRir: 3 },
    ],
  }
}

const squatDay = {
  name: 'Squat Focus',
  focus: 'Full-body strength',
  exercises: [
    lift('0043', [5, 8], true), // Barbell squat
    lift('0289', [8, 12]), // Dumbbell bench press
    lift('0861', [8, 12]), // Seated cable row
    lift('1459', [8, 12]), // Dumbbell Romanian deadlift
  ],
}

const pressDay = {
  name: 'Press & Row Focus',
  focus: 'Full-body strength',
  exercises: [
    lift('0025', [5, 8], true), // Barbell bench press
    lift('0327', [8, 12]), // Chest-supported dumbbell row
    lift('0381', [8, 10], false, 'Reps per leg.'), // Dumbbell rear lunge
    lift('0599', [10, 15]), // Seated leg curl
  ],
}

const hingeDay = {
  name: 'Hinge & Carry Focus',
  focus: 'Full-body strength',
  exercises: [
    lift('0085', [6, 10], true), // Barbell Romanian deadlift
    lift('0314', [8, 12]), // Incline dumbbell bench press
    lift('0198', [8, 12]), // Lat pulldown
    lift('0739', [8, 12]), // Leg press
    {
      id: '2133',
      trackingType: 'carry' as const,
      sets: 2,
      durationSeconds: 30,
      restSeconds: 75,
      notes: 'Walk tall with a dumbbell in each hand. Use a weight you can carry steadily for the full time.',
      weekProgressions: [30, 30, 20, 30, 35, 40, 30].map((durationSeconds, index) => ({
        week: index + 2,
        durationSeconds,
        ...(index === 2 ? { sets: 1, deload: true } : {}),
      })),
    },
  ],
}

const easyDay = cardioWorkout(
  'Easy Endurance',
  '9001',
  minutes([15, 18, 20, 15, 22, 24, 26, 20]),
  'Walk outdoors, use a treadmill, or ride an exercise bike. Keep a pace where you can talk in full sentences.',
)

const steadyDay = cardioWorkout(
  'Steady Endurance',
  '9001',
  minutes([25, 28, 32, 23, 35, 38, 42, 25]),
  'Keep the effort conversational. Use the same route or bike in weeks 1 and 8. Record how far you go in 25 minutes and how it feels, or use the same pace and compare how it feels.',
)

export const starterHybridProgram = {
  slug: 'hybrid-foundations',
  name: 'Hybrid Foundations',
  category: 'Hybrid',
  summary: '8 weeks · 3 strength days + 2 endurance days · Gym and walk or bike',
  description: [
    'Weeks 1–3: Establish the routine. Warm up with lighter sets before your first lift. Start with about 3 reps in reserve and build reps within the listed ranges.',
    'Week 4: Lift fewer sets and shorten the endurance sessions. Keep the lifts comfortable.',
    'Weeks 5–7: Build again. Add weight in the smallest available step when you reach the top of a rep range across all working sets and still have the prescribed reps in reserve.',
    'Week 8: Ease back on lifting and repeat your week-one 25-minute walk or ride on the same route or bike. Compare distance or how it felt at the same effort.',
    'Only three days this week? Do Squat Focus, Press & Row Focus, and Steady Endurance on separate days. Use the targets for your current week, including the week-eight benchmark.',
    'For endurance, use an outdoor walk, treadmill, Airdyne, recumbent bike, or upright bike. Keep both sessions at a conversational pace. Swap exercises to match your equipment.',
  ].join('\n\n'),
  durationWeeks: 8,
  schedule: [
    { weekday: 0, workout: squatDay },
    { weekday: 1, workout: easyDay },
    { weekday: 2, workout: pressDay },
    { weekday: 4, workout: hingeDay },
    { weekday: 5, workout: steadyDay },
  ],
}
