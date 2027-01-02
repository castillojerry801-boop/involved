import { describe, expect, it } from 'vitest'
import { distanceInputText, distanceLabel, parseDistanceInput, runningPace, validDistanceM, DISTANCE_UNITS } from '@/lib/training/distance'
import { defaultAthleticDistanceUnit } from '@/lib/training/athletic-classification'
import { defaultPrescription, prescriptionFromSets, quickEntryToSets, setsForExerciseSwap } from '@/lib/training/program-scheduling'
import { resizeSets } from '@/lib/training/numeric-input-draft'

describe('athletic distance units', () => {
  it.each([
    ['m', '20', 20], ['yd', '40', 36.58], ['ft', '7.5', 2.29],
    ['mi', '1', 1609.34], ['km', '5', 5000],
  ] as const)('converts %s to canonical metres', (unit, input, expected) => {
    expect(parseDistanceInput(input, unit)).toBe(expected)
  })
  it.each(DISTANCE_UNITS)('preserves cm precision across unit conversions (%s)', unit => {
    for (const metres of [0.01, 2.35, 36.58, 1609.34, 999999.99]) {
      expect(parseDistanceInput(distanceInputText(metres, unit), unit)).toBe(metres)
    }
  })
  it.each(['-1', '0', '1e4', 'Infinity', '9abc', '1.2.3', '9999999'])('marks invalid input %s', input => {
    const value = parseDistanceInput(input, 'm')
    expect(Number.isNaN(value)).toBe(true)
    expect(validDistanceM(value)).toBe(false)
  })
  it('treats a cleared field as optional rather than invalid', () => {
    expect(parseDistanceInput('', 'mi')).toBeNull()
  })
  it('uses preferred endurance units but sensible short-drill defaults', () => {
    expect(defaultAthleticDistanceUnit('Running', 'cardio', 'mi')).toBe('mi')
    expect(defaultAthleticDistanceUnit('Broad Jump', 'bodyweight', 'km')).toBe('m')
    expect(defaultAthleticDistanceUnit('5-10-5 Shuttle', 'intervals', 'mi')).toBe('m')
  })
  it('computes pace only from logged distance and duration', () => {
    expect(runningPace(1609.34, 480, 'mi')).toBe('8:00 /mi')
    expect(runningPace(5000, 1500, 'km')).toBe('5:00 /km')
    expect(runningPace(null, 480, 'mi')).toBeNull()
    expect(runningPace(5000, null, 'km')).toBeNull()
    expect(runningPace(0, 100, 'mi')).toBeNull()
    expect(runningPace(5000, -100, 'km')).toBeNull()
    expect(distanceLabel(36.58, 'yd')).toBe('40 yd')
  })
})
describe('athletic program prescriptions', () => {
  it('defaults continuous runs to one set and jump measurements to one rep per attempt', () => {
    expect(defaultPrescription('cardio', 'Run')).toMatchObject({sets:1, rest:0, duration:null, repsMin:null})
    expect(defaultPrescription('bodyweight', 'Broad Jump')).toMatchObject({repsMin:1, repsMax:1})
  })
  it('round-trips distance and duration through quick program sets', () => {
    const input = {...defaultPrescription('intervals', '5-10-5 Shuttle'), distanceM:18.29, duration:10}
    const sets = quickEntryToSets(input)
    expect(sets).toHaveLength(3)
    expect(sets[0]).toMatchObject({targetDistanceM:18.29, targetDurationSeconds:10, targetRepsMin:null})
    const { prescription, mode } = prescriptionFromSets(sets)
    expect(mode).toBe('quick')
    expect(quickEntryToSets(prescription)).toEqual(sets)
  })
  it('keeps distinct distances and durations in advanced mode', () => {
    const sets = quickEntryToSets({...defaultPrescription('intervals'), distanceM:20})
    expect(prescriptionFromSets(sets.map((s,i) => i === 1 ? {...s,targetDistanceM:40} : s)).mode).toBe('advanced')
    expect(prescriptionFromSets(sets.map((s,i) => i === 1 ? {...s,targetDurationSeconds:50} : s)).mode).toBe('advanced')
  })
  it('preserves distance and duration on round count changes', () => {
    const sets = quickEntryToSets({...defaultPrescription('intervals'), distanceM:20})
    const resized = resizeSets(sets, 4, () => sets[0])
    expect(resized[3]).toMatchObject({targetDistanceM:20, targetDurationSeconds:30, setNumber:4})
  })
  it('clears obsolete distance when swapping to a timed ladder drill', () => {
    const sets = quickEntryToSets({...defaultPrescription('intervals'), distanceM:20})
    expect(setsForExerciseSwap(sets, 'intervals', 'intervals', 'Ladder Icky Shuffle').every(s => s.targetDistanceM === null)).toBe(true)
  })
})

import { buildProgramWorkoutSetSpecs } from '@/lib/training/prescription'

describe('starting a saved athletic program', () => {
  const sets = [
    {setNumber:1,setType:'warmup' as const,targetDistanceM:'18.29',targetDurationSeconds:12,restSeconds:30},
    {setNumber:2,setType:'working' as const,targetDistanceM:'36.58',targetDurationSeconds:24,restSeconds:60},
    {setNumber:3,setType:'working' as const,targetDistanceM:'54.86',targetDurationSeconds:35,restSeconds:90},
  ]
  it('does not flatten distinct manual rounds', () => {
    const specs = buildProgramWorkoutSetSpecs({sets},1)
    expect(specs.map(s => [s.setType,s.targetDistanceM,s.targetDurationSeconds,s.restSeconds])).toEqual([
      ['warmup',18.29,12,30], ['working',36.58,24,60], ['working',54.86,35,90],
    ])
  })
  it('continues honoring multi-week deliberate overrides', () => {
    const specs = buildProgramWorkoutSetSpecs({sets,weekProgressions:[{week:2,sets:2,distance:25,durationSeconds:30}]},2)
    expect(specs).toHaveLength(2)
    expect(specs.every(s => s.targetDistanceM === 25 && s.targetDurationSeconds === 30)).toBe(true)
  })
})
