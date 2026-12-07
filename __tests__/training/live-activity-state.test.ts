import { describe, it, expect } from 'vitest'
import {
  formatPrescribed,
  findCurrentSet,
  findNextInfo,
  buildActiveSetState,
  type LASet,
  type LAExercise,
  type LAWorkout,
} from '../../lib/training/live-activity-state'

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeSet(overrides: Partial<LASet> & { id: string; setNumber: number; completed: boolean }): LASet {
  return {
    targetReps: null,
    targetRepsMin: null,
    targetRepsMax: null,
    targetWeightKg: null,
    targetDurationSeconds: null,
    ...overrides,
  }
}

function makeEx(id: string, name: string, sets: LASet[], overrides: Partial<LAExercise> = {}): LAExercise {
  return {
    id,
    exerciseId: id,
    trackingType: 'strength',
    restSeconds: 90,
    exercise: { id, name },
    sets,
    ...overrides,
  }
}

const benchSets: LASet[] = [
  makeSet({ id: 's1', setNumber: 1, completed: false, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 60 }),
  makeSet({ id: 's2', setNumber: 2, completed: false, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 60 }),
  makeSet({ id: 's3', setNumber: 3, completed: false, targetRepsMin: 8, targetRepsMax: 12, targetWeightKg: 60 }),
]

const rowSets: LASet[] = [
  makeSet({ id: 'r1', setNumber: 1, completed: false, targetReps: 10, targetWeightKg: 50 }),
  makeSet({ id: 'r2', setNumber: 2, completed: false, targetReps: 10, targetWeightKg: 50 }),
]

const bench = makeEx('bench', 'Bench Press', benchSets)
const row   = makeEx('row',   'Barbell Row',  rowSets)

const workout: LAWorkout = {
  id: 'w1',
  title: 'Push / Pull',
  exercises: [bench, row],
}

// ── formatPrescribed ──────────────────────────────────────────────────────────

describe('formatPrescribed', () => {
  it('formats rep range with weight', () => {
    expect(formatPrescribed(benchSets[0])).toBe('8–12 reps · 60 kg')
  })

  it('formats exact reps with weight', () => {
    const s = makeSet({ id: 'x', setNumber: 1, completed: false, targetReps: 10, targetWeightKg: 50 })
    expect(formatPrescribed(s)).toBe('10 reps · 50 kg')
  })

  it('formats duration only', () => {
    const s = makeSet({ id: 'x', setNumber: 1, completed: false, targetDurationSeconds: 30 })
    expect(formatPrescribed(s)).toBe('30s')
  })

  it('returns empty string for no targets', () => {
    const s = makeSet({ id: 'x', setNumber: 1, completed: false })
    expect(formatPrescribed(s)).toBe('')
  })
})

// ── findCurrentSet ────────────────────────────────────────────────────────────

describe('findCurrentSet', () => {
  it('returns the first uncompleted set of the first exercise', () => {
    const result = findCurrentSet([bench, row])
    expect(result?.exerciseName).toBe('Bench Press')
    expect(result?.setNumber).toBe(1)
    expect(result?.totalSets).toBe(3)
    expect(result?.currentSetId).toBe('s1')
  })

  it('skips completed sets', () => {
    const done = makeEx('bench', 'Bench Press', [
      makeSet({ id: 's1', setNumber: 1, completed: true }),
      makeSet({ id: 's2', setNumber: 2, completed: false, targetReps: 8 }),
    ])
    const result = findCurrentSet([done, row])
    expect(result?.setNumber).toBe(2)
  })

  it('advances to the next exercise when first is fully done', () => {
    const doneBench = makeEx('bench', 'Bench Press', benchSets.map(s => ({ ...s, completed: true })))
    const result = findCurrentSet([doneBench, row])
    expect(result?.exerciseName).toBe('Barbell Row')
    expect(result?.setNumber).toBe(1)
  })

  it('returns null when all sets are complete', () => {
    const doneBench = makeEx('bench', 'Bench Press', benchSets.map(s => ({ ...s, completed: true })))
    const doneRow   = makeEx('row',   'Barbell Row',  rowSets.map(s => ({ ...s, completed: true })))
    expect(findCurrentSet([doneBench, doneRow])).toBeNull()
  })

  it('skips cardio exercises', () => {
    const cardio = makeEx('tread', 'Treadmill', [
      makeSet({ id: 'c1', setNumber: 1, completed: false, targetDurationSeconds: 1200 }),
    ], { trackingType: 'cardio' })
    const result = findCurrentSet([cardio, row])
    expect(result?.exerciseName).toBe('Barbell Row')
  })

  it('marks pending sets (pending- prefix) as currentSetId = ""', () => {
    const ex = makeEx('bench', 'Bench Press', [
      makeSet({ id: 'pending-0', setNumber: 1, completed: false }),
    ])
    const result = findCurrentSet([ex])
    expect(result?.currentSetId).toBe('')
  })
})

// ── findNextInfo ──────────────────────────────────────────────────────────────

describe('findNextInfo', () => {
  it('returns next set in same exercise', () => {
    const { nextExerciseName, nextSetLabel } = findNextInfo([bench, row], 'bench', 1)
    expect(nextExerciseName).toBe('Bench Press')
    expect(nextSetLabel).toBe('Set 2 of 3')
  })

  it('returns first set of next exercise after last set of current', () => {
    const { nextExerciseName, nextSetLabel } = findNextInfo([bench, row], 'bench', 3)
    expect(nextExerciseName).toBe('Barbell Row')
    expect(nextSetLabel).toBe('Set 1 of 2')
  })

  it('returns empty strings when nothing comes after the last set of the last exercise', () => {
    const { nextExerciseName, nextSetLabel } = findNextInfo([bench, row], 'row', 2)
    expect(nextExerciseName).toBe('')
    expect(nextSetLabel).toBe('')
  })

  it('skips already-completed sets in the same exercise', () => {
    const ex = makeEx('bench', 'Bench Press', [
      makeSet({ id: 's1', setNumber: 1, completed: true }),
      makeSet({ id: 's2', setNumber: 2, completed: true }),
      makeSet({ id: 's3', setNumber: 3, completed: false }),
    ])
    const { nextExerciseName, nextSetLabel } = findNextInfo([ex, row], 'bench', 2)
    expect(nextSetLabel).toBe('Set 3 of 3')
  })
})

// ── buildActiveSetState ───────────────────────────────────────────────────────

describe('buildActiveSetState', () => {
  it('builds state for the first uncompleted set', () => {
    const state = buildActiveSetState(workout, [bench, row])
    expect(state).not.toBeNull()
    expect(state!.exerciseName).toBe('Bench Press')
    expect(state!.setNumber).toBe(1)
    expect(state!.totalSets).toBe(3)
    expect(state!.prescribedDisplay).toBe('8–12 reps · 60 kg')
    expect(state!.isResting).toBe(false)
    expect(state!.isFinished).toBe(false)
    expect(state!.workoutId).toBe('w1')
    expect(state!.workoutTitle).toBe('Push / Pull')
  })

  it('includes "up next" info for mid-exercise sets', () => {
    const state = buildActiveSetState(workout, [bench, row])
    expect(state!.nextExerciseName).toBe('Bench Press')
    expect(state!.nextSetLabel).toBe('Set 2 of 3')
  })

  it('shows next exercise as "up next" after last set of an exercise', () => {
    const almostDone = makeEx('bench', 'Bench Press', [
      makeSet({ id: 's1', setNumber: 1, completed: true }),
      makeSet({ id: 's2', setNumber: 2, completed: true }),
      makeSet({ id: 's3', setNumber: 3, completed: false }),
    ])
    const state = buildActiveSetState(workout, [almostDone, row])
    expect(state!.nextExerciseName).toBe('Barbell Row')
    expect(state!.nextSetLabel).toBe('Set 1 of 2')
  })

  it('returns null when all sets complete', () => {
    const doneBench = makeEx('bench', 'Bench Press', benchSets.map(s => ({ ...s, completed: true })))
    const doneRow   = makeEx('row',   'Barbell Row',  rowSets.map(s => ({ ...s, completed: true })))
    expect(buildActiveSetState(workout, [doneBench, doneRow])).toBeNull()
  })
})

// ── Idempotency guard: expectedSetId semantics ────────────────────────────────

describe('stale tap guard (currentSetId)', () => {
  it('advances currentSetId when a set is completed so a delayed tap hits the wrong ID', () => {
    // Set 1 is current → currentSetId = s1
    const state1 = buildActiveSetState(workout, [bench, row])
    expect(state1!.currentSetId).toBe('s1')

    // After completing set 1, set 2 becomes current → currentSetId = s2
    const afterSet1 = makeEx('bench', 'Bench Press', [
      makeSet({ id: 's1', setNumber: 1, completed: true }),
      ...benchSets.slice(1),
    ])
    const state2 = buildActiveSetState(workout, [afterSet1, row])
    expect(state2!.currentSetId).toBe('s2')

    // A delayed tap with expectedSetId=s1 would be rejected by the API
    // because s1.completed = true (idempotency guard)
    expect(state2!.currentSetId).not.toBe(state1!.currentSetId)
  })
})
