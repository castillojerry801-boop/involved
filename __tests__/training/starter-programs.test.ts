import { describe, expect, it } from 'vitest'
import { getStarterProgram, starterPrograms } from '@/lib/training/starter-programs'

describe('starter programs', () => {
  it('builds editable days with catalog exercises and unique keys for each starter', () => {
    for (const { slug, name } of starterPrograms) {
      const program = getStarterProgram(slug)
      expect(program?.name).toBe(name)
      const days = program!.days
      expect(days.length).toBeGreaterThan(0)
      const exercises = days.flatMap(day => day.exercises)
      expect(new Set(exercises.map(exercise => exercise.key)).size).toBe(exercises.length)
      for (const day of days) {
        expect(day.exercises.length).toBeGreaterThan(0)
        for (const exercise of day.exercises) {
          expect(exercise.exercise?.id).toBe(exercise.exerciseId)
          expect(exercise.sets.length).toBeGreaterThan(0)
        }
      }
    }
  })

  it('schedules Dumbbell Foundations on Monday, Wednesday, and Friday', () => {
    const program = getStarterProgram('dumbbell-foundations')
    expect(program?.days.map(day => [day.weekday, day.name])).toEqual([
      [0, 'Full Body A'],
      [2, 'Full Body B'],
      [4, 'Full Body A'],
    ])
    expect(program?.days.every(day => day.exercises.length === 5)).toBe(true)
    expect(program?.days.flatMap(day => day.exercises).every(exercise => exercise.sets.length === 2)).toBe(true)
  })

  it('returns no program for an unknown starter', () => {
    expect(getStarterProgram('unknown')).toBeNull()
  })
})
