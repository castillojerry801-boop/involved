import {expect,it} from 'vitest'
import {parsePlan} from '@/lib/training/import-plan'
import {catalogMatches,catalogSearch} from '@/lib/training/import-matches'

const workout = `Create a chest, biceps, and core workout using the following supersets.
Superset 1
Cable Flyes
Standing Cable Flyes
Superset 2
Dumbbell Curls
Pallof Press
Superset 3
Hammer Curls
Incline Press
Finisher
Isolation Curls
Perform 4 sets of 10–12 reps per exercise. Complete both exercises within each superset back-to-back with minimal rest between exercises. Rest 60–90 seconds between rounds. Do not rearrange, substitute, or add exercises.`
it('reads the seven movements, three pairs, finisher and shared targets',()=>{
  const {days,warnings}=parsePlan(workout)
  const moves=days[0].moves
  expect(moves.map(m=>m.name)).toEqual(['Cable Flyes','Standing Cable Flyes','Dumbbell Curls','Pallof Press','Hammer Curls','Incline Press','Isolation Curls'])
  expect(moves.map(m=>m.group)).toEqual([1,1,2,2,3,3,0].map(n=>n?'fit-block-'+n:undefined))
  for(const m of moves) expect(m).toMatchObject({sets:4,repsMin:10,repsMax:12,rest:60})
  expect(warnings.join(' ')).toContain('60–90')
})
it('handles spoken numbers, paired names and explicit overrides',()=>{
  const moves=parsePlan('Superset squats with lunges\nBench press 2x8\nDo four sets of ten to twelve reps each').days[0].moves
  expect(moves).toHaveLength(3)
  expect(moves[0]).toMatchObject({name:'squats',sets:4,repsMin:10,repsMax:12,group:'fit-block-1'})
  expect(moves[1].group).toBe(moves[0].group)
  expect(moves[2]).toMatchObject({name:'Bench press',sets:2,repsMin:8})
})
it('keeps days separate and reads a target below a movement',()=>{
  const days=parsePlan('Monday\nSquats\nDo three sets of ten\nTuesday\nRows, curls and lunges for four sets of eight').days
  expect(days[0].moves[0]).toMatchObject({name:'Squats',sets:3,repsMin:10})
  expect(days[1].moves.map(m=>m.sets)).toEqual([4,4,4])
})
it('never creates an instruction or guesses conflicting targets',()=>{
  for(const s of ['Perform 4 sets of 10 per exercise','Skip curls 3x8','Squats\nDo 3 sets of 10 each\nDo 4 sets of 8 each','Do not do squats\nDo 3 sets of 10 each']) expect(()=>parsePlan(s)).toThrow()
})
it('filters unrelated suggestions and handles spelling variants',()=>{
  expect(catalogSearch('Palof presses')).toBe('Pallof Press')
  expect(catalogSearch('Dumbell curls')).toBe('Dumbbell curl')
  const rows=['Broad Jump','Flat Cable Fly','Standing Cable Fly'].map(name=>({name,equipment:'cable'}))
  expect(catalogMatches('Cable flys',rows).options.map(r=>r.name)).toEqual(['Standing Cable Fly','Flat Cable Fly'])
})

it('matches the live concentration curl names without changing equipment or variant',()=>{
  const rows=[
    {name:'Concentration Curl',equipment:'dumbbell'},
    {name:'Dumbbell Concentration Curl',equipment:'dumbbell'},
    {name:'Cable Concentration Curl',equipment:'cable'},
    {name:'Concentration Hammer Curl',equipment:'dumbbell'},
  ]
  expect(catalogSearch('Isolation Curls')).toBe('Concentration Curl')
  expect(catalogMatches('Isolation curls',rows).match).toEqual(rows[0])
  expect(catalogMatches('Concentration curl',rows).match).toEqual(rows[0])
  expect(catalogMatches('DB isolation curls',rows).match).toEqual(rows[1])
  expect(catalogMatches('Cable isolation curls',rows).match).toEqual(rows[2])
  expect(catalogMatches('Isolation curl',rows.slice(2)).match).toBeUndefined()
  expect(catalogSearch('Pull-off press')).toBe('Pallof Press')
})
