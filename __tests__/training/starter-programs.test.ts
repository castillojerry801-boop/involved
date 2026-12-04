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

  it('schedules Home Strength on three days with only bodyweight and band exercises', () => {
    const program = getStarterProgram('home-strength')
    expect(program?.days.map(day => [day.weekday, day.name])).toEqual([
      [0, 'Home Full Body A'],
      [2, 'Home Full Body B'],
      [4, 'Home Full Body A'],
    ])
    for (const day of program!.days) {
      expect(day.exercises).toHaveLength(5)
      for (const exercise of day.exercises) {
        expect(['body weight', 'band', 'resistance band']).toContain(exercise.exercise?.equipment)
        expect(exercise.sets).toHaveLength(2)
      }
    }
  })

  it('alternates gym upper and lower days and preserves distinct working-set prescriptions', () => {
    const program = getStarterProgram('gym-strength-and-muscle')
    expect(program?.days.map(day => [day.weekday, day.name])).toEqual([
      [0, 'Upper A'],
      [1, 'Lower A'],
      [3, 'Upper B'],
      [4, 'Lower B'],
    ])
    const [upperA, lowerA, upperB, lowerB] = program!.days
    expect([upperA, lowerA, upperB, lowerB].map(day => day.exercises[0].exerciseId))
      .toEqual(['0025', '0043', '0314', '0739'])
    expect(upperA.exercises[0].sets).toHaveLength(3)
    expect(upperA.exercises[0].sets[0]).toMatchObject({
      targetRepsMin: 5,
      targetRepsMax: 8,
      restSeconds: 150,
    })
    expect(upperA.exercises[3].sets).toHaveLength(2)
  })

  it('returns no program for an unknown starter', () => {
    expect(getStarterProgram('unknown')).toBeNull()
  })
})
