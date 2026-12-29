import { describe, expect, it } from 'vitest'
import { gymAllowsEquipment, ymoveEquipmentForGym } from '@/lib/training/gym-equipment'
import { movementForSwap, rankExerciseAlternatives } from '@/lib/training/exercise-alternatives'
import { createGymSchema, parseGymItems, patchGymSchema } from '@/lib/training/gym-profile-input'
import type { ExerciseMeta } from '@/lib/exercises'

const ex = (id: string, name: string, equipment: string, target = 'chest'): ExerciseMeta => ({
  id, name, equipment, target, bodyPart: target, secondaryMuscles: [], instructions: [], description: '',
})
const original = ex('original', 'Barbell Bench Press', 'barbell')
const candidates = [
  original, ex('db', 'Dumbbell Bench Press', 'dumbbell'),
  ex('db2', 'Dumbell Bench Press', 'dumbbell'),
  ex('machine', 'Machine Chest Press', 'machine'),
  ex('push', 'Push Up', 'bodyweight'),
  ex('incline', 'Incline Dumbbell Bench Press', 'dumbbell'),
  ex('fly', 'Dumbbell Chest Fly', 'dumbbell'),
  ex('wrong', 'Dumbbell Bench Press', 'dumbbell', 'triceps'),
  ex('unknown', 'Chest Press', 'unknown'),
]
const opts = (equipment: string[] | null = null, excluded: string[] = [], favorites: string[] = []) =>
  ({ equipment, excluded: new Set(excluded), favorites: new Set(favorites) })

describe('My Gym filtering', () => {
  it('maps legacy and YMove aliases without treating cardio machines like strength machines', () => {
    expect(gymAllowsEquipment('machine', ['leverage machine'])).toBe(true)
    expect(gymAllowsEquipment('stationary bike', ['leverage machine'])).toBe(false)
    expect(gymAllowsEquipment('bodyweight', [])).toBe(true)
    expect(gymAllowsEquipment('dumbbell', [])).toBe(false)
    expect(gymAllowsEquipment('unknown', null)).toBe(false)
    expect(ymoveEquipmentForGym(['pull up bar', 'band', 'leverage machine'])).toEqual(expect.arrayContaining(['pull up bar', 'bodyweight', 'mini band', 'machine']))
  })
  it('validates profile shapes, duplicate equipment, and unknown items', () => {
    expect(createGymSchema.safeParse({ name: 'Home', equipmentItems: 'dumbbell' }).success).toBe(false)
    expect(patchGymSchema.safeParse({ isActive: 'false' }).success).toBe(false)
    expect(patchGymSchema.safeParse({ name: '   ' }).success).toBe(false)
    expect(parseGymItems({ equipment: ['dumbbell', 'dumbbell'] })).toBeNull()
    expect(parseGymItems({ equipment: ['nonexistent_equipment'] })).toBeNull()
    expect(parseGymItems({ equipment: ['pull up bar', 'dumbbell'] })).toHaveLength(2)
    expect(parseGymItems({ isActive: true })).toBeUndefined()
  })
})
describe('Quick alternatives', () => {
  it('matches movement and exact target and deduplicates misspelled names', () => {
    const alternatives = rankExerciseAlternatives(original, candidates, opts())
    expect(alternatives.map(a => a.exerciseId).sort()).toEqual(['db','machine','push'].sort())
  })
  it('respects the active gym and always includes bodyweight', () => {
    expect(rankExerciseAlternatives(original, candidates, opts(['dumbbell'])).map(a => a.exerciseId).sort()).toEqual(['db','push'])
    expect(rankExerciseAlternatives(original, candidates, opts([])).map(a => a.exerciseId)).toEqual(['push'])
  })
  it('does not recommend marked exercises or other workout rows', () => {
    expect(rankExerciseAlternatives(original, candidates, opts(['dumbbell'], ['db','db2','push']))).toEqual([])
  })
  it('does not confuse incline and flat press, curls or unrelated moves', () => {
    expect(movementForSwap('Incline Dumbbell Bench Press')).toBe('incline press')
    expect(movementForSwap('Seated Leg Curl')).toBe('leg curl')
    expect(movementForSwap('Romanian Deadlift')).toBe('rdl')
    expect(movementForSwap('Triceps Stretch')).toBeNull()
    expect(rankExerciseAlternatives(ex('u', 'Mystery Movement', 'barbell'), candidates, opts())).toEqual([])
  })
  it(' excludes timed/cardio exercises even if names and targets match', () => {
    const cardio = {...ex('cardio', 'Dumbbell Chest Press', 'dumbbell'), ymoveCategory: 'cardio'}
    const timed = {...ex('timed', 'Dumbbell Chest Press', 'dumbbell'), trackingType: 'isometric'}
    expect(rankExerciseAlternatives(original, [cardio,timed], opts())).toEqual([])
  })
})
