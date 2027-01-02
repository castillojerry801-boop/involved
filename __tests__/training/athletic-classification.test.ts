import { describe, expect, it } from 'vitest'
import { athleticProfile, supportsDistanceTracking } from '@/lib/training/athletic-classification'
import { athleticExercises, searchAthleticExercises } from '@/lib/exercises/athletic'
import { getExerciseById } from '@/lib/exercises'
import { classifyYmoveExercise } from '@/lib/ymove/classify'
import { replacementTrackingType } from '@/lib/training/exercise-alternatives'
import { parseDistanceM, validDistanceM } from '@/lib/training/distance'
import { formatSetSummary, sessionHasActualData } from '@/lib/training/session-history'

describe('athletic catalog', () => {
  it.each([
    ['Run', 'Core', 'fam_running', 'cardio'],
    ['Pogo Hops', 'HIIT-Cardio', 'fam_plyometrics', 'bodyweight'],
    ['Single-Leg Lateral Hops', 'Cardio', 'fam_plyometrics', 'bodyweight'],
    ['Broad jumps', 'Full Body', 'fam_plyometrics', 'bodyweight'],
    ['DOT Drill', 'Plyometric', 'fam_agility', 'intervals'],
    ['T-Drill', null, 'fam_agility', 'intervals'],
  ])('corrects %s despite its upstream category', (name, category, family, tracking) => {
    const result = classifyYmoveExercise({ name, category, equipment: 'bodyweight' })
    expect(result.movementFamilyId).toBe(family)
    expect(athleticProfile(name, category)?.trackingType).toBe(tracking)
    expect(result.movementFamilyIds).toContain(family)
  })
  it('resolves plain running under cardio as well', () => {
    expect(classifyYmoveExercise({name:'Run', category:'Core', equipment:'bodyweight'}).movementFamilyIds).toContain('fam_cardio')
  })
  it('does not mistake sprinter lunges or ladder machine for running/agility', () => {
    expect(athleticProfile('Sprinter Lunge')).toBeNull()
    expect(athleticProfile('Ladder Climber Machine')).toBeNull()
  })
  it('every first-party entry has a stable resolvable ID and athletic classification', () => {
    expect(new Set(athleticExercises.map(e => e.id)).size).toBe(athleticExercises.length)
    for (const exercise of athleticExercises) {
      expect(getExerciseById(exercise.id)?.name).toBe(exercise.name)
      expect(athleticProfile(exercise.name)).not.toBeNull()
      expect(replacementTrackingType(exercise)).toBe(exercise.trackingType)
    }
  })
  it('finds ladder, 5-10-5 and T-drill by common names', () => {
    expect(searchAthleticExercises({q:'ladder', movement:'fam_agility'}).length).toBeGreaterThanOrEqual(5)
    expect(searchAthleticExercises({q:'5-10-5'}).some(e => /shuttle/i.test(e.name))).toBe(true)
    expect(searchAthleticExercises({q:'T drill'}).length).toBeGreaterThan(0)
  })
  it('honors the equipment profile and equipment filters', () => {
    expect(searchAthleticExercises({q:'ladder', gymEquipment:['body weight']})).toHaveLength(0)
    expect(searchAthleticExercises({equipment:'agility ladder', gymEquipment:['agility ladder']}).length).toBeGreaterThan(0)
  })
  it('distinguishes distance rounds from rep and time drills', () => {
    expect(supportsDistanceTracking('Run','cardio')).toBe(true)
    expect(supportsDistanceTracking('5-10-5 Shuttle','intervals')).toBe(true)
    expect(supportsDistanceTracking('Broad Jumps','bodyweight')).toBe(true)
    expect(supportsDistanceTracking('Pogo Hops','bodyweight')).toBe(false)
    expect(supportsDistanceTracking('Ladder Icky Shuffle','intervals')).toBe(false)
  })
})
describe('distance values', () => {
  it('shows a distance-only previous session without fabricating reps or weight', () => {
    const set = { setNumber: 1, setType: 'working', actualReps: null, actualWeightKg: null, actualDurationSeconds: null, actualDistanceM: 1500 }
    expect(sessionHasActualData([set])).toBe(true)
    expect(formatSetSummary(set, 'cardio', String)).toBe('1.5 km')
  })
  it('keeps weight tracking for weighted jump variations', () => {
    expect(replacementTrackingType({ name: 'Barbell Jump Squat', equipment: 'barbell', bodyPart: 'upper legs' })).toBe('strength')
  })
  it.each(['', '0', '-1', 'Infinity', 'NaN', '1000001', '9abc'])('rejects invalid distance %s', value => expect(parseDistanceM(value)).toBeNull())
  it('accepts fractional and ordinary distances in metres', () => {
    expect(parseDistanceM('2.4')).toBe(2.4)
    expect(validDistanceM(5000)).toBe(true)
  })
})
