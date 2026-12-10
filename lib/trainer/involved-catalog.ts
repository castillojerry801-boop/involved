/**
 * Static catalog of Involved-curated training programs.
 *
 * These programs live in code, not the database. Each can be previewed and
 * assigned by any trainer to any of their active clients.  When assigned,
 * the routine is deep-copied into the client's own Program record so
 * customisations on one client's copy are independent of every other copy.
 *
 * Exercise IDs reference the exercisedb library bundled at data/exercises.json.
 */

export interface CatalogSet {
  setNumber:    number
  targetRepsMin?: number
  targetRepsMax?: number
  targetWeightKg?: number
  restSeconds?: number
}

export interface CatalogExercise {
  exerciseId:   string
  sortOrder:    number
  trackingType: 'strength' | 'bodyweight' | 'cardio'
  notes?:       string
  restSeconds?: number
  sets:         CatalogSet[]
}

export interface CatalogDay {
  name:      string
  sortOrder: number
  exercises: CatalogExercise[]
}

export interface CatalogProgram {
  slug:            string
  name:            string
  description:     string
  level:           'beginner' | 'intermediate' | 'advanced'
  durationWeeks:   number
  sessionsPerWeek: number
  tags:            string[]
  days:            CatalogDay[]
}

// ─── Programs ─────────────────────────────────────────────────────────────────

export const INVOLVED_CATALOG: CatalogProgram[] = [
  {
    slug:            'dumbbell-foundations',
    name:            'Dumbbell Foundations',
    description:     'A 3-day full-body program using only dumbbells. Perfect for home training or gym beginners.',
    level:           'beginner',
    durationWeeks:   4,
    sessionsPerWeek: 3,
    tags:            ['dumbbells', 'full body', 'beginner'],
    days: [
      {
        name:      'Day A — Push / Legs',
        sortOrder: 0,
        exercises: [
          {
            exerciseId:   '0289',   // dumbbell bench press
            sortOrder:    0,
            trackingType: 'strength',
            restSeconds:  90,
            sets: [
              { setNumber: 1, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
              { setNumber: 2, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
              { setNumber: 3, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
            ],
          },
          {
            exerciseId:   '0286',   // dumbbell alternate side press (shoulders)
            sortOrder:    1,
            trackingType: 'strength',
            restSeconds:  60,
            sets: [
              { setNumber: 1, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
              { setNumber: 2, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
              { setNumber: 3, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
            ],
          },
          {
            exerciseId:   '1760',   // dumbbell goblet squat
            sortOrder:    2,
            trackingType: 'strength',
            restSeconds:  90,
            sets: [
              { setNumber: 1, targetRepsMin: 10, targetRepsMax: 15, restSeconds: 90 },
              { setNumber: 2, targetRepsMin: 10, targetRepsMax: 15, restSeconds: 90 },
              { setNumber: 3, targetRepsMin: 10, targetRepsMax: 15, restSeconds: 90 },
            ],
          },
          {
            exerciseId:   '0407',   // dumbbell side bend (core)
            sortOrder:    3,
            trackingType: 'strength',
            restSeconds:  45,
            sets: [
              { setNumber: 1, targetRepsMin: 12, targetRepsMax: 15, restSeconds: 45 },
              { setNumber: 2, targetRepsMin: 12, targetRepsMax: 15, restSeconds: 45 },
            ],
          },
        ],
      },
      {
        name:      'Day B — Pull / Hinge',
        sortOrder: 1,
        exercises: [
          {
            exerciseId:   '0293',   // dumbbell bent over row
            sortOrder:    0,
            trackingType: 'strength',
            restSeconds:  90,
            sets: [
              { setNumber: 1, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
              { setNumber: 2, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
              { setNumber: 3, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
            ],
          },
          {
            exerciseId:   '0285',   // dumbbell alternate biceps curl
            sortOrder:    1,
            trackingType: 'strength',
            restSeconds:  60,
            sets: [
              { setNumber: 1, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
              { setNumber: 2, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
              { setNumber: 3, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
            ],
          },
          {
            exerciseId:   '1459',   // dumbbell romanian deadlift
            sortOrder:    2,
            trackingType: 'strength',
            restSeconds:  90,
            notes:        'Keep back flat, hinge at hips.',
            sets: [
              { setNumber: 1, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 90 },
              { setNumber: 2, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 90 },
              { setNumber: 3, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 90 },
            ],
          },
        ],
      },
      {
        name:      'Day C — Full Body',
        sortOrder: 2,
        exercises: [
          {
            exerciseId:   '0314',   // dumbbell incline bench press
            sortOrder:    0,
            trackingType: 'strength',
            restSeconds:  90,
            sets: [
              { setNumber: 1, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
              { setNumber: 2, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
              { setNumber: 3, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
            ],
          },
          {
            exerciseId:   '0292',   // dumbbell one arm bent-over row
            sortOrder:    1,
            trackingType: 'strength',
            restSeconds:  60,
            sets: [
              { setNumber: 1, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
              { setNumber: 2, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
              { setNumber: 3, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
            ],
          },
          {
            exerciseId:   '0361',   // dumbbell one arm shoulder press
            sortOrder:    2,
            trackingType: 'strength',
            restSeconds:  60,
            sets: [
              { setNumber: 1, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
              { setNumber: 2, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
              { setNumber: 3, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
            ],
          },
          {
            exerciseId:   '1760',   // dumbbell goblet squat
            sortOrder:    3,
            trackingType: 'strength',
            restSeconds:  90,
            sets: [
              { setNumber: 1, targetRepsMin: 12, targetRepsMax: 15, restSeconds: 90 },
              { setNumber: 2, targetRepsMin: 12, targetRepsMax: 15, restSeconds: 90 },
            ],
          },
        ],
      },
    ],
  },

  {
    slug:            'bodyweight-essentials',
    name:            'Bodyweight Essentials',
    description:     'No equipment needed. Build strength and control with fundamental bodyweight movements — anywhere.',
    level:           'beginner',
    durationWeeks:   4,
    sessionsPerWeek: 3,
    tags:            ['bodyweight', 'no equipment', 'beginner'],
    days: [
      {
        name:      'Day 1 — Upper Push',
        sortOrder: 0,
        exercises: [
          {
            exerciseId:   '3216',   // chest tap push-up
            sortOrder:    0,
            trackingType: 'bodyweight',
            restSeconds:  60,
            sets: [
              { setNumber: 1, targetRepsMin: 8, targetRepsMax: 15, restSeconds: 60 },
              { setNumber: 2, targetRepsMin: 8, targetRepsMax: 15, restSeconds: 60 },
              { setNumber: 3, targetRepsMin: 8, targetRepsMax: 15, restSeconds: 60 },
            ],
          },
          {
            exerciseId:   '3544',   // bodyweight incline side plank
            sortOrder:    1,
            trackingType: 'bodyweight',
            notes:        'Hold for time, 20–30 s each side.',
            restSeconds:  45,
            sets: [
              { setNumber: 1, targetRepsMin: 20, targetRepsMax: 30, restSeconds: 45 },
              { setNumber: 2, targetRepsMin: 20, targetRepsMax: 30, restSeconds: 45 },
            ],
          },
        ],
      },
      {
        name:      'Day 2 — Lower Body',
        sortOrder: 1,
        exercises: [
          {
            exerciseId:   '3168',   // bodyweight squatting row
            sortOrder:    0,
            trackingType: 'bodyweight',
            restSeconds:  60,
            sets: [
              { setNumber: 1, targetRepsMin: 10, targetRepsMax: 15, restSeconds: 60 },
              { setNumber: 2, targetRepsMin: 10, targetRepsMax: 15, restSeconds: 60 },
              { setNumber: 3, targetRepsMin: 10, targetRepsMax: 15, restSeconds: 60 },
            ],
          },
          {
            exerciseId:   '3470',   // forward lunge
            sortOrder:    1,
            trackingType: 'bodyweight',
            restSeconds:  60,
            sets: [
              { setNumber: 1, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
              { setNumber: 2, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
              { setNumber: 3, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
            ],
          },
        ],
      },
      {
        name:      'Day 3 — Pull / Core',
        sortOrder: 2,
        exercises: [
          {
            exerciseId:   '3293',   // archer pull up
            sortOrder:    0,
            trackingType: 'bodyweight',
            notes:        'Scale with resistance band if needed.',
            restSeconds:  90,
            sets: [
              { setNumber: 1, targetRepsMin: 3, targetRepsMax: 8, restSeconds: 90 },
              { setNumber: 2, targetRepsMin: 3, targetRepsMax: 8, restSeconds: 90 },
              { setNumber: 3, targetRepsMin: 3, targetRepsMax: 8, restSeconds: 90 },
            ],
          },
          {
            exerciseId:   '0001',   // 3/4 sit-up
            sortOrder:    1,
            trackingType: 'bodyweight',
            restSeconds:  45,
            sets: [
              { setNumber: 1, targetRepsMin: 15, targetRepsMax: 20, restSeconds: 45 },
              { setNumber: 2, targetRepsMin: 15, targetRepsMax: 20, restSeconds: 45 },
              { setNumber: 3, targetRepsMin: 15, targetRepsMax: 20, restSeconds: 45 },
            ],
          },
        ],
      },
    ],
  },

  {
    slug:            'full-gym-strength',
    name:            'Full Gym Strength',
    description:     'A 4-day upper/lower split using barbells and dumbbells. Focused on progressive overload.',
    level:           'intermediate',
    durationWeeks:   8,
    sessionsPerWeek: 4,
    tags:            ['barbell', 'strength', 'upper/lower', 'intermediate'],
    days: [
      {
        name:      'Upper A — Push Focus',
        sortOrder: 0,
        exercises: [
          {
            exerciseId:   '0025',   // barbell bench press
            sortOrder:    0,
            trackingType: 'strength',
            restSeconds:  120,
            notes:        'Primary compound. Drive through legs.',
            sets: [
              { setNumber: 1, targetRepsMin: 5, targetRepsMax: 6, restSeconds: 120 },
              { setNumber: 2, targetRepsMin: 5, targetRepsMax: 6, restSeconds: 120 },
              { setNumber: 3, targetRepsMin: 5, targetRepsMax: 6, restSeconds: 120 },
              { setNumber: 4, targetRepsMin: 5, targetRepsMax: 6, restSeconds: 120 },
            ],
          },
          {
            exerciseId:   '0091',   // barbell seated overhead press
            sortOrder:    1,
            trackingType: 'strength',
            restSeconds:  90,
            sets: [
              { setNumber: 1, targetRepsMin: 8, targetRepsMax: 10, restSeconds: 90 },
              { setNumber: 2, targetRepsMin: 8, targetRepsMax: 10, restSeconds: 90 },
              { setNumber: 3, targetRepsMin: 8, targetRepsMax: 10, restSeconds: 90 },
            ],
          },
          {
            exerciseId:   '0314',   // dumbbell incline bench press
            sortOrder:    2,
            trackingType: 'strength',
            restSeconds:  75,
            sets: [
              { setNumber: 1, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 75 },
              { setNumber: 2, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 75 },
              { setNumber: 3, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 75 },
            ],
          },
        ],
      },
      {
        name:      'Lower A — Squat Focus',
        sortOrder: 1,
        exercises: [
          {
            exerciseId:   '0042',   // barbell front squat
            sortOrder:    0,
            trackingType: 'strength',
            restSeconds:  150,
            notes:        'Primary compound. Keep chest up.',
            sets: [
              { setNumber: 1, targetRepsMin: 4, targetRepsMax: 6, restSeconds: 150 },
              { setNumber: 2, targetRepsMin: 4, targetRepsMax: 6, restSeconds: 150 },
              { setNumber: 3, targetRepsMin: 4, targetRepsMax: 6, restSeconds: 150 },
              { setNumber: 4, targetRepsMin: 4, targetRepsMax: 6, restSeconds: 150 },
            ],
          },
          {
            exerciseId:   '1459',   // dumbbell romanian deadlift
            sortOrder:    1,
            trackingType: 'strength',
            restSeconds:  90,
            notes:        'Accessory hinge. Control the eccentric.',
            sets: [
              { setNumber: 1, targetRepsMin: 8, targetRepsMax: 10, restSeconds: 90 },
              { setNumber: 2, targetRepsMin: 8, targetRepsMax: 10, restSeconds: 90 },
              { setNumber: 3, targetRepsMin: 8, targetRepsMax: 10, restSeconds: 90 },
            ],
          },
          {
            exerciseId:   '3470',   // forward lunge
            sortOrder:    2,
            trackingType: 'bodyweight',
            restSeconds:  60,
            sets: [
              { setNumber: 1, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
              { setNumber: 2, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 60 },
            ],
          },
        ],
      },
      {
        name:      'Upper B — Pull Focus',
        sortOrder: 2,
        exercises: [
          {
            exerciseId:   '0027',   // barbell bent over row
            sortOrder:    0,
            trackingType: 'strength',
            restSeconds:  120,
            sets: [
              { setNumber: 1, targetRepsMin: 5, targetRepsMax: 6, restSeconds: 120 },
              { setNumber: 2, targetRepsMin: 5, targetRepsMax: 6, restSeconds: 120 },
              { setNumber: 3, targetRepsMin: 5, targetRepsMax: 6, restSeconds: 120 },
              { setNumber: 4, targetRepsMin: 5, targetRepsMax: 6, restSeconds: 120 },
            ],
          },
          {
            exerciseId:   '0293',   // dumbbell bent over row
            sortOrder:    1,
            trackingType: 'strength',
            restSeconds:  75,
            notes:        'Unilateral — do both sides.',
            sets: [
              { setNumber: 1, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 75 },
              { setNumber: 2, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 75 },
              { setNumber: 3, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 75 },
            ],
          },
          {
            exerciseId:   '0285',   // dumbbell biceps curl
            sortOrder:    2,
            trackingType: 'strength',
            restSeconds:  60,
            sets: [
              { setNumber: 1, targetRepsMin: 12, targetRepsMax: 15, restSeconds: 60 },
              { setNumber: 2, targetRepsMin: 12, targetRepsMax: 15, restSeconds: 60 },
              { setNumber: 3, targetRepsMin: 12, targetRepsMax: 15, restSeconds: 60 },
            ],
          },
        ],
      },
      {
        name:      'Lower B — Hinge Focus',
        sortOrder: 3,
        exercises: [
          {
            exerciseId:   '0032',   // barbell deadlift
            sortOrder:    0,
            trackingType: 'strength',
            restSeconds:  180,
            notes:        'Primary compound. Brace hard.',
            sets: [
              { setNumber: 1, targetRepsMin: 4, targetRepsMax: 5, restSeconds: 180 },
              { setNumber: 2, targetRepsMin: 4, targetRepsMax: 5, restSeconds: 180 },
              { setNumber: 3, targetRepsMin: 4, targetRepsMax: 5, restSeconds: 180 },
            ],
          },
          {
            exerciseId:   '1760',   // dumbbell goblet squat
            sortOrder:    1,
            trackingType: 'strength',
            restSeconds:  75,
            notes:        'Accessory squat pattern.',
            sets: [
              { setNumber: 1, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 75 },
              { setNumber: 2, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 75 },
              { setNumber: 3, targetRepsMin: 10, targetRepsMax: 12, restSeconds: 75 },
            ],
          },
        ],
      },
    ],
  },
]

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function getCatalogProgram(slug: string): CatalogProgram | undefined {
  return INVOLVED_CATALOG.find(p => p.slug === slug)
}
