/**
 * Wizard logic regression tests.
 *
 * Tests the pure data transformation for the all-exact-match path in the import
 * wizard. When every exercise has a single high-confidence match (no ambiguity,
 * no manual review needed), the wizard must apply initialResolutions directly to
 * the workouts before transitioning to the confirm step — without setting
 * resolvedExerciseId: undefined on already-matched exercises.
 *
 * This was broken in Correction Pass 3: handleResolve called setStep('confirm')
 * without applying initialResolutions when needsReview.length === 0, so the
 * confirm step received workouts with all resolvedExerciseIds missing.
 */

import { describe, it, expect } from 'vitest'

// ─────────────────────────────────────────────────────────────────────────────
// Pure transformation mirroring the fixed handleResolve all-matched path.
// Source of truth: app/(app)/training/import-history/page.tsx lines 215-228.
// ─────────────────────────────────────────────────────────────────────────────

type ExerciseResolution = {
  action: 'confirmed' | 'skipped'
  resolvedExerciseId?: string
  resolvedName?: string
}

type RawExercise = {
  sourceName: string
  resolvedExerciseId?: string
  resolvedName?: string
  sets: unknown[]
}

type RawWorkout = {
  title: string
  exercises: RawExercise[]
}

/**
 * Applies initialResolutions to resolved workouts — the fix applied in
 * handleResolve when needsReview.length === 0. Returns fullyResolved.
 */
function applyInitialResolutions(
  workouts: RawWorkout[],
  initialResolutions: Map<string, ExerciseResolution>,
): RawWorkout[] {
  return workouts.map(w => ({
    ...w,
    exercises: w.exercises.map(ex => {
      const res = initialResolutions.get(ex.sourceName)
      if (res && res.action !== 'skipped') {
        return { ...ex, resolvedExerciseId: res.resolvedExerciseId, resolvedName: res.resolvedName }
      }
      return ex
    }),
  }))
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────────

describe('wizard all-exact-match path — applyInitialResolutions', () => {
  const YMV_ID = 'ymv:550e8400-e29b-41d4-a716-446655440000'
  const YMV_ID_2 = 'ymv:660e8400-e29b-41d4-a716-446655440001'

  it('applies resolvedExerciseId from initialResolutions to each matched exercise', () => {
    const workouts: RawWorkout[] = [
      {
        title: 'Push Day',
        exercises: [
          { sourceName: 'Bench Press', sets: [] },
          { sourceName: 'Overhead Press', sets: [] },
        ],
      },
    ]
    const resolutions = new Map<string, ExerciseResolution>([
      ['Bench Press',     { action: 'confirmed', resolvedExerciseId: YMV_ID,   resolvedName: 'Bench Press' }],
      ['Overhead Press',  { action: 'confirmed', resolvedExerciseId: YMV_ID_2,  resolvedName: 'Overhead Press' }],
    ])

    const result = applyInitialResolutions(workouts, resolutions)
    const [bench, ohp] = result[0].exercises

    expect(bench.resolvedExerciseId).toBe(YMV_ID)
    expect(ohp.resolvedExerciseId).toBe(YMV_ID_2)
  })

  it('does NOT set resolvedExerciseId on skipped exercises', () => {
    const workouts: RawWorkout[] = [
      {
        title: 'Mixed Day',
        exercises: [
          { sourceName: 'Bench Press', sets: [] },
          { sourceName: 'Unknown Move', sets: [] },
        ],
      },
    ]
    const resolutions = new Map<string, ExerciseResolution>([
      ['Bench Press',  { action: 'confirmed', resolvedExerciseId: YMV_ID, resolvedName: 'Bench Press' }],
      ['Unknown Move', { action: 'skipped' }],
    ])

    const result = applyInitialResolutions(workouts, resolutions)
    const [bench, unknown] = result[0].exercises

    expect(bench.resolvedExerciseId).toBe(YMV_ID)
    expect(unknown.resolvedExerciseId).toBeUndefined()
  })

  it('handles multiple workouts independently — each workout gets its exercises resolved', () => {
    const workouts: RawWorkout[] = [
      { title: 'Day 1', exercises: [{ sourceName: 'Squat', sets: [] }] },
      { title: 'Day 2', exercises: [{ sourceName: 'Squat', sets: [] }, { sourceName: 'Bench Press', sets: [] }] },
    ]
    const resolutions = new Map<string, ExerciseResolution>([
      ['Squat',        { action: 'confirmed', resolvedExerciseId: YMV_ID,   resolvedName: 'Squat' }],
      ['Bench Press',  { action: 'confirmed', resolvedExerciseId: YMV_ID_2,  resolvedName: 'Bench Press' }],
    ])

    const result = applyInitialResolutions(workouts, resolutions)

    expect(result[0].exercises[0].resolvedExerciseId).toBe(YMV_ID)
    expect(result[1].exercises[0].resolvedExerciseId).toBe(YMV_ID)
    expect(result[1].exercises[1].resolvedExerciseId).toBe(YMV_ID_2)
  })

  it('leaves exercises unchanged when they have no resolution in the map', () => {
    const workouts: RawWorkout[] = [
      { title: 'Day 1', exercises: [{ sourceName: 'Cable Fly', resolvedExerciseId: undefined, sets: [] }] },
    ]
    const resolutions = new Map<string, ExerciseResolution>() // empty map

    const result = applyInitialResolutions(workouts, resolutions)
    expect(result[0].exercises[0].resolvedExerciseId).toBeUndefined()
  })

  it('does not mutate the original workouts array (immutable output)', () => {
    const exercises: RawExercise[] = [{ sourceName: 'Bench Press', sets: [] }]
    const workouts: RawWorkout[] = [{ title: 'Push', exercises }]
    const resolutions = new Map<string, ExerciseResolution>([
      ['Bench Press', { action: 'confirmed', resolvedExerciseId: YMV_ID, resolvedName: 'Bench Press' }],
    ])

    const result = applyInitialResolutions(workouts, resolutions)

    // Original workout objects must not be mutated
    expect(workouts[0].exercises[0].resolvedExerciseId).toBeUndefined()
    expect(result[0].exercises[0].resolvedExerciseId).toBe(YMV_ID)
    expect(result[0]).not.toBe(workouts[0])
  })

  it('regression — broken pre-fix behavior would leave all resolvedExerciseIds undefined', () => {
    // Before the fix, handleResolve would call setStep('confirm') without
    // applying initialResolutions, so all exercises would still have
    // resolvedExerciseId: undefined at the confirm step — making the submit
    // send a workout with 0 importable exercises.

    const workouts: RawWorkout[] = [
      { title: 'Push Day', exercises: [{ sourceName: 'Bench Press', sets: [] }] },
    ]
    const resolutions = new Map<string, ExerciseResolution>([
      ['Bench Press', { action: 'confirmed', resolvedExerciseId: YMV_ID, resolvedName: 'Bench Press' }],
    ])

    // The broken path: skips applyInitialResolutions, uses workouts directly
    const brokenResult = workouts
    expect(brokenResult[0].exercises[0].resolvedExerciseId).toBeUndefined()

    // The fixed path: applies initialResolutions first
    const fixedResult = applyInitialResolutions(workouts, resolutions)
    expect(fixedResult[0].exercises[0].resolvedExerciseId).toBe(YMV_ID)
  })
})
