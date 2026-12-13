import { describe, it, expect } from 'vitest'
import {
  formatPrescribed,
  hasSpecificTarget,
  computeLogDescription,
  findCurrentSet,
  findNextSet,
  buildActiveSetState,
  buildRestingState,
  type LASet,
  type LAExercise,
  type LAWorkout,
} from '../../lib/training/live-activity-state'

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeSet(overrides: Partial<LASet> & { id: string; setNumber: number; completed: boolean }): LASet {
  return {
    targetReps: null, targetRepsMin: null, targetRepsMax: null,
    targetWeightKg: null, targetDurationSeconds: null,
    ...overrides,
  }
}

function makeEx(id: string, name: string, sets: LASet[], overrides: Partial<LAExercise> = {}): LAExercise {
  return {
    id, exerciseId: id, trackingType: 'strength', restSeconds: 90,
    exercise: { id, name }, sets, ...overrides,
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

const workout: LAWorkout = { id: 'w1', title: 'Push / Pull', exercises: [bench, row] }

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
    expect(formatPrescribed(s)).toBe('30 s')
  })

  it('returns empty string for no targets', () => {
    expect(formatPrescribed(makeSet({ id: 'x', setNumber: 1, completed: false }))).toBe('')
  })
})

// ── hasSpecificTarget ─────────────────────────────────────────────────────────

describe('hasSpecificTarget', () => {
  it('true for exact reps', () => {
    expect(hasSpecificTarget(makeSet({ id: 'x', setNumber: 1, completed: false, targetReps: 10 }))).toBe(true)
  })

  it('true for duration', () => {
    expect(hasSpecificTarget(makeSet({ id: 'x', setNumber: 1, completed: false, targetDurationSeconds: 30 }))).toBe(true)
  })

  it('true for single-value rep range (min === max)', () => {
    const s = makeSet({ id: 'x', setNumber: 1, completed: false, targetRepsMin: 10, targetRepsMax: 10 })
    expect(hasSpecificTarget(s)).toBe(true)
  })

  it('treats an explicit rep range as ambiguous even when targetReps mirrors its lower bound', () => {
    expect(hasSpecificTarget(makeSet({
      id: 'x', setNumber: 1, completed: false, targetReps: 8, targetRepsMin: 8, targetRepsMax: 12,
    }))).toBe(false)
  })

  it('false for rep range (min !== max)', () => {
    const s = makeSet({ id: 'x', setNumber: 1, completed: false, targetRepsMin: 8, targetRepsMax: 12 })
    expect(hasSpecificTarget(s)).toBe(false)
  })

  it('false when no targets at all', () => {
    expect(hasSpecificTarget(makeSet({ id: 'x', setNumber: 1, completed: false }))).toBe(false)
  })
})

// ── computeLogDescription ─────────────────────────────────────────────────────

describe('computeLogDescription', () => {
  it('formats reps × weight', () => {
    const s = makeSet({ id: 'x', setNumber: 1, completed: false, targetReps: 10, targetWeightKg: 60 })
    expect(computeLogDescription(s)).toBe('10 × 60 kg')
  })

  it('formats reps only', () => {
    const s = makeSet({ id: 'x', setNumber: 1, completed: false, targetReps: 8 })
    expect(computeLogDescription(s)).toBe('8 reps')
  })

  it('formats duration in seconds', () => {
    const s = makeSet({ id: 'x', setNumber: 1, completed: false, targetDurationSeconds: 30 })
    expect(computeLogDescription(s)).toBe('30 s')
  })

  it('returns empty for rep range (not specific)', () => {
    const s = makeSet({ id: 'x', setNumber: 1, completed: false, targetRepsMin: 8, targetRepsMax: 12 })
    expect(computeLogDescription(s)).toBe('')
  })

  it('returns empty when no targets', () => {
    expect(computeLogDescription(makeSet({ id: 'x', setNumber: 1, completed: false }))).toBe('')
  })
})

// ── findCurrentSet ────────────────────────────────────────────────────────────

describe('findCurrentSet', () => {
  it('returns the first uncompleted set of the first exercise', () => {
    const result = findCurrentSet([bench, row])
    expect(result?.exerciseName).toBe('Bench Press')
    expect(result?.set.setNumber).toBe(1)
    expect(result?.totalSets).toBe(3)
    expect(result?.set.id).toBe('s1')
  })

  it('skips completed sets', () => {
    const done = makeEx('bench', 'Bench Press', [
      makeSet({ id: 's1', setNumber: 1, completed: true }),
      makeSet({ id: 's2', setNumber: 2, completed: false, targetReps: 8 }),
    ])
    expect(findCurrentSet([done, row])?.set.setNumber).toBe(2)
  })

  it('advances to the next exercise when first is fully done', () => {
    const doneBench = makeEx('bench', 'Bench Press', benchSets.map(s => ({ ...s, completed: true })))
    const result = findCurrentSet([doneBench, row])
    expect(result?.exerciseName).toBe('Barbell Row')
    expect(result?.set.setNumber).toBe(1)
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
    expect(findCurrentSet([cardio, row])?.exerciseName).toBe('Barbell Row')
  })
})

// ── findNextSet ───────────────────────────────────────────────────────────────

describe('findNextSet', () => {
  it('returns next set in same exercise', () => {
    const next = findNextSet([bench, row], 'bench', 1)
    expect(next?.exerciseName).toBe('Bench Press')
    expect(next?.set.setNumber).toBe(2)
    expect(next?.totalSets).toBe(3)
  })

  it('returns first set of next exercise after last set of current', () => {
    const next = findNextSet([bench, row], 'bench', 3)
    expect(next?.exerciseName).toBe('Barbell Row')
    expect(next?.set.setNumber).toBe(1)
    expect(next?.totalSets).toBe(2)
  })

  it('returns null when nothing comes after the last set of the last exercise', () => {
    expect(findNextSet([bench, row], 'row', 2)).toBeNull()
  })

  it('skips already-completed sets in the same exercise', () => {
    const ex = makeEx('bench', 'Bench Press', [
      makeSet({ id: 's1', setNumber: 1, completed: true }),
      makeSet({ id: 's2', setNumber: 2, completed: true }),
      makeSet({ id: 's3', setNumber: 3, completed: false }),
    ])
    const next = findNextSet([ex, row], 'bench', 2)
    expect(next?.set.setNumber).toBe(3)
  })

  it('returns null for unknown workoutExerciseId', () => {
    expect(findNextSet([bench, row], 'unknown', 1)).toBeNull()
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

  it('marks rep-range sets as hasSpecificTarget = false with empty logDescription', () => {
    const state = buildActiveSetState(workout, [bench, row])
    expect(state!.hasSpecificTarget).toBe(false)
    expect(state!.logDescription).toBe('')
    // currentSetId is populated (real set exists); the widget can check it off without recording metrics
    expect(state!.currentSetId).toBe('s1')
  })

  it('marks exact-rep sets as hasSpecificTarget = true with logDescription', () => {
    const state = buildActiveSetState(workout, [row, bench])
    expect(state!.hasSpecificTarget).toBe(true)
    expect(state!.logDescription).toBe('10 × 50 kg')
    expect(state!.currentSetId).toBe('r1')
  })

  it('returns null when all sets complete', () => {
    const doneBench = makeEx('bench', 'Bench Press', benchSets.map(s => ({ ...s, completed: true })))
    const doneRow   = makeEx('row',   'Barbell Row',  rowSets.map(s => ({ ...s, completed: true })))
    expect(buildActiveSetState(workout, [doneBench, doneRow])).toBeNull()
  })
})

// ── buildRestingState ─────────────────────────────────────────────────────────

describe('buildRestingState', () => {
  const restEndsAt = 1_700_000_000_000

  it('populates ALL fields with the NEXT set data', () => {
    const state = buildRestingState(workout, [bench, row], 'bench', 1, restEndsAt, 90)
    expect(state.isResting).toBe(true)
    expect(state.isFinished).toBe(false)
    expect(state.restEndsAt).toBe(restEndsAt)
    // next set is bench set 2 (still a rep range)
    expect(state.exerciseName).toBe('Bench Press')
    expect(state.setNumber).toBe(2)
    expect(state.totalSets).toBe(3)
    expect(state.hasSpecificTarget).toBe(false)
    // currentSetId populated; the widget can check it off without recording metrics
    expect(state.currentSetId).toBe('s2')
  })

  it('transitions to next exercise after last set of an exercise', () => {
    const state = buildRestingState(workout, [bench, row], 'bench', 3, restEndsAt, 90)
    expect(state.exerciseName).toBe('Barbell Row')
    expect(state.setNumber).toBe(1)
    expect(state.hasSpecificTarget).toBe(true)
    expect(state.logDescription).toBe('10 × 50 kg')
    expect(state.currentSetId).toBe('r1')
  })

  it('returns empty-action resting state when last set of last exercise is done', () => {
    const state = buildRestingState(workout, [bench, row], 'row', 2, restEndsAt, 90)
    expect(state.isResting).toBe(true)
    expect(state.currentSetId).toBe('')
    expect(state.hasSpecificTarget).toBe(false)
  })
})

// ── Idempotency guard: expectedSetId semantics ────────────────────────────────

describe('stale tap guard (currentSetId)', () => {
  it('advances currentSetId when a set is completed so a delayed tap hits the wrong ID', () => {
    const state1 = buildActiveSetState(workout, [row, bench])
    expect(state1!.currentSetId).toBe('r1')

    const afterSet1 = makeEx('row', 'Barbell Row', [
      makeSet({ id: 'r1', setNumber: 1, completed: true }),
      ...rowSets.slice(1),
    ])
    const state2 = buildActiveSetState(workout, [afterSet1, bench])
    expect(state2!.currentSetId).toBe('r2')

    // A delayed tap with expectedSetId=r1 would be rejected because r1.completed = true
    expect(state2!.currentSetId).not.toBe(state1!.currentSetId)
  })
})
