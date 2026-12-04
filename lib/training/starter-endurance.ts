import type { PersistedWeekProgression } from './prescription'

type CardioTarget = Omit<PersistedWeekProgression, 'week'>

export function cardioWorkout(name: string, exerciseId: string, targets: CardioTarget[], notes: string, restSeconds = 0) {
  const first = targets[0]
  return {
    name,
    focus: 'Endurance',
    exercises: [{
      id: exerciseId,
      trackingType: 'cardio' as const,
      sets: first.sets ?? 1,
      durationSeconds: first.durationSeconds,
      restSeconds,
      notes,
      weekProgressions: targets.slice(1).map((target, index) => ({ ...target, week: index + 2 })),
    }],
  }
}

export const minutes = (values: number[]) => values.map(duration => ({ durationSeconds: duration * 60 }))

const walkIntervals = cardioWorkout(
  'Walk / Jog Intervals',
  '9001',
  [30, 45, 60, 75, 90, 120, 150, 180].map((durationSeconds, index) => ({
    durationSeconds,
    sets: index < 3 ? 6 : 7,
  })),
  'Walk easy for 5 minutes to warm up. For each timed set, brisk walk or jog at a controlled pace, then walk easy for 90 seconds. Finish with 5 minutes of easy walking.',
  90,
)

const easyWalk = cardioWorkout(
  'Easy Walk', '9001', minutes([15, 17, 18, 20, 22, 23, 25, 25]),
  'Walk at an easy pace where you can comfortably speak in full sentences.',
)

const longWalkTargets = minutes([20, 25, 30, 35, 40, 45, 50])
const longWalk = cardioWorkout(
  'Long Walk', '9001', [...longWalkTargets, { durationSeconds: 55 * 60, distance: 5000 }],
  'Keep the pace conversational. In week 8, aim for 5 km (3.1 mi) at your own pace. The 55 minutes is a planning estimate.',
)

const easyRide = cardioWorkout(
  'Easy Ride', '0798', minutes([15, 17, 19, 21, 23, 25]),
  'Use an Airdyne, a recumbent bike, or an upright exercise bike. Start and finish with a few easy minutes. Keep resistance light and pace conversational.',
)

const cadenceRide = cardioWorkout(
  'Cadence Ride', '0798', minutes([15, 17, 19, 21, 23, 25]),
  'Start with 5 easy minutes. Do 4 rounds of 1 minute of slightly quicker, smooth pedaling and 1 minute easy. Ride easy for the remaining time.',
)

const steadyRide = cardioWorkout(
  'Steady Ride', '0798', minutes([20, 23, 26, 29, 32, 35]),
  'Use an even, conversational pace. Keep resistance low enough to ride the full time steadily.',
)

export const starterEndurancePrograms = [{
  slug: 'walk-to-5k',
  name: 'Walk to 5K',
  category: 'Endurance',
  summary: '8 weeks · 3 days a week · Outdoors or treadmill',
  description: 'Build toward walking or walk/jogging 5 km (3.1 miles). Train on three nonconsecutive days. Jogging is optional. Brisk walking gives you the same work and recovery structure. Repeat the last comfortable week if you need more time before moving up.',
  durationWeeks: 8,
  schedule: [
    { weekday: 0, workout: walkIntervals },
    { weekday: 2, workout: easyWalk },
    { weekday: 5, workout: longWalk },
  ],
}, {
  slug: 'bike-endurance',
  name: 'Bike Endurance',
  category: 'Endurance',
  summary: '6 weeks · 3 days a week · Airdyne, recumbent or upright bike',
  description: 'Build steady indoor cycling endurance on an Airdyne, recumbent bike, or regular exercise bike. Ride for time and effort using the resistance that suits your bike. Keep the easy and steady rides conversational. Repeat the last comfortable week if the next step feels like too much.',
  durationWeeks: 6,
  schedule: [
    { weekday: 0, workout: easyRide },
    { weekday: 2, workout: cadenceRide },
    { weekday: 5, workout: steadyRide },
  ],
}]
