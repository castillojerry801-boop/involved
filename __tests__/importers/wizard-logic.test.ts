import { describe, it, expect } from 'vitest'
import { applyResolutions, makeChunks, canFinalize } from '@/lib/importers/wizard-logic'
import type { ImportedWorkout } from '@/lib/importers/types'
const set = { order: 0, weightKg: 20, reps: 10, durationSecs: null, distanceM: null, rpe: null, notes: null, setType: 'working' as const }
const workout: ImportedWorkout = { title: 'Test', sourceId: 'a', contentHash: '', rawSourceTimestamp: '2024-01-01', startedAt: new Date('2024-01-01'), endedAt: null, durationSecs: null, notes: null, exercises: [{ sourceName: 'Squat', sets: [set] }, { sourceName: 'Row', sets: [set] }] }
describe('production wizard helpers', () => {
  it('applies both automatic and manual matches', () => {
    const result = applyResolutions([workout], new Map([['Squat', { action: 'confirmed', resolvedExerciseId: 'a' }], ['Row', { action: 'created', resolvedExerciseId: 'b' }]]))
    expect(result[0].exercises.map(e => e.resolvedExerciseId)).toEqual(['a', 'b'])
    expect(workout.exercises[0].resolvedExerciseId).toBeUndefined()
  })
  it('skips explicitly rejected exercises and normalizes set order', () => {
    const result = applyResolutions([workout], new Map([['Squat', { action: 'confirmed', resolvedExerciseId: 'a' }], ['Row', { action: 'skipped' }]]))
    const chunks = makeChunks(result)
    expect(chunks[0][0].exercises).toHaveLength(1)
    expect(chunks[0][0].exercises[0].sets[0].order).toBe(1)
  })
  it('omits a fully skipped workout', () => expect(makeChunks([workout])).toEqual([]))
  it('caps chunks at five workouts', () => {
    const matched = applyResolutions([workout], new Map([['Squat', { action: 'confirmed', resolvedExerciseId: 'a' }]]))
    expect(makeChunks(Array.from({length: 12}, () => matched[0])).map(c => c.length)).toEqual([5, 5, 2])
  })
  it('allows completion only when processing and all workouts accounted for', () => {
    const batch = { id: 'a', source: 'hevy', status: 'processing', importedCount: 2, skippedCount: 1, totalWorkouts: 3 }
    expect(canFinalize(batch)).toBe(true)
    expect(canFinalize({ ...batch, skippedCount: 0 })).toBe(false)
    expect(canFinalize({ ...batch, status: 'rolling_back' })).toBe(false)
  })
})
