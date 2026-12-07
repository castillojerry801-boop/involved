import { describe, expect, it } from 'vitest'
import { getStarterProgram, starterPrograms } from '@/lib/training/starter-programs'
import { resolveExercisePrescriptionForWeek } from '@/lib/training/prescription'
import { validProgramWeeks } from '@/lib/training/program-week-schema'
import { formatProgramTarget } from '@/lib/training/format'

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

  it('builds Classic Strength Split as a repeatable four-day straight-set routine', () => {
    const program = getStarterProgram('classic-strength-split')!
    expect(program.days.map(day => [day.weekday, day.name])).toEqual([
      [0, 'Chest & Biceps'],
      [1, 'Back & Triceps'],
      [3, 'Legs'],
      [4, 'Shoulders'],
    ])
    expect(program.durationWeeks).toBeUndefined()
    for (const exercise of program.days.flatMap(day => day.exercises)) {
      expect(exercise.weekProgressions).toBeUndefined()
      expect(exercise.sets.every(set =>
        set.setType === 'working' &&
        set.targetRepsMin === exercise.sets[0].targetRepsMin &&
        set.targetRepsMax === exercise.sets[0].targetRepsMax,
      )).toBe(true)
    }
  })

  it('returns no program for an unknown starter', () => {
    expect(getStarterProgram('unknown')).toBeNull()
  })

  it('builds Walk to 5K from short intervals to an eight-week 5K target', () => {
    const program = getStarterProgram('walk-to-5k')!
    expect(program.durationWeeks).toBe(8)
    expect(program.days.map(day => day.weekday)).toEqual([0, 2, 5])
    const [intervals, easyWalk, longWalk] = program.days.map(day => day.exercises[0])
    expect(resolveExercisePrescriptionForWeek(intervals, 1)).toMatchObject({
      durationSeconds: 30, restSeconds: 90, sets: 6, repsMin: null,
    })
    expect(resolveExercisePrescriptionForWeek(intervals, 8)).toMatchObject({ durationSeconds: 180, sets: 7 })
    expect(resolveExercisePrescriptionForWeek(easyWalk, 1)).toMatchObject({ durationSeconds: 900, sets: 1 })
    expect(resolveExercisePrescriptionForWeek(longWalk, 8)).toMatchObject({ distanceM: 5000, durationSeconds: 3300, sets: 1 })
    expect(validProgramWeeks(program.durationWeeks, [intervals, easyWalk, longWalk])).toBe(true)
    expect(validProgramWeeks(6, [intervals])).toBe(false)
  })

  it('builds a six-week bike plan with one timed effort per ride', () => {
    const program = getStarterProgram('bike-endurance')!
    expect(program.durationWeeks).toBe(6)
    const rides = program.days.map(day => day.exercises[0])
    expect(rides.map(ride => ride.trackingType)).toEqual(['cardio', 'cardio', 'cardio'])
    expect(rides.map(ride => resolveExercisePrescriptionForWeek(ride, 1).durationSeconds)).toEqual([900, 900, 1200])
    expect(rides.map(ride => resolveExercisePrescriptionForWeek(ride, 6).durationSeconds)).toEqual([1500, 1500, 2100])
    expect(rides.every(ride => ride.sets.length === 1)).toBe(true)
    expect(validProgramWeeks(program.durationWeeks, rides)).toBe(true)
  })

  it('reduces work in Hybrid Foundations week four and repeats the week-one benchmark in week eight', () => {
    const program = getStarterProgram('hybrid-foundations')!
    expect(program.durationWeeks).toBe(8)
    expect(program.days.map(day => [day.weekday, day.exercises[0].trackingType])).toEqual([
      [0, 'strength'], [1, 'cardio'], [2, 'strength'], [4, 'strength'], [5, 'cardio'],
    ])
    const squat = program.days[0].exercises[0]
    const carry = program.days[3].exercises.at(-1)!
    const benchmark = program.days[4].exercises[0]
    const lighterSquat = resolveExercisePrescriptionForWeek(squat, 4)
    expect(lighterSquat).toMatchObject({ sets: 2, targetRir: 4, deload: true })
    expect(formatProgramTarget(lighterSquat, null)).toBe('2 × 5–8 · RIR 4')
    expect(resolveExercisePrescriptionForWeek(squat, 6)).toMatchObject({ sets: 4, targetRir: 2 })
    expect(resolveExercisePrescriptionForWeek(carry, 4)).toMatchObject({ sets: 1, durationSeconds: 20 })
    expect(resolveExercisePrescriptionForWeek(carry, 7)).toMatchObject({ sets: 2, durationSeconds: 40 })
    expect([1, 4, 7, 8].map(week => resolveExercisePrescriptionForWeek(benchmark, week).durationSeconds))
      .toEqual([1500, 1380, 2520, 1500])
    expect(program.description).toContain('Do Squat Focus, Press & Row Focus, and Steady Endurance')
    expect(validProgramWeeks(program.durationWeeks, program.days.flatMap(day => day.exercises))).toBe(true)
  })
})
