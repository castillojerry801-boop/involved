import { expect,it } from 'vitest'
import {parsePlan,normalized} from '@/lib/training/import-plan'
import {cleanGroups,groupId,toggleLink,nextInGroup,groupLabel} from '@/lib/training/groups'
import {resolveExercisePrescriptionForWeek} from '@/lib/training/prescription'
import {findNextSet,findCurrentSet,type LAExercise} from '@/lib/training/live-activity-state'

it('reads common markdown from a chat',()=>{
  const result=parsePlan('**Monday — Chest & Biceps**\n- Barbell bench press — 4×8 @ 135 lbs\n- Incline dumbbell press — 3×10\n- Cable fly — 3×12\n- Hammer curls — 3×12\nRest 90 seconds between sets')
  expect(result.warnings).toEqual([])
  expect(result.days[0].weekday).toBe(0)
  expect(result.days[0].moves).toHaveLength(4)
  expect(result.days[0].moves[0]).toMatchObject({name:'Barbell bench press',sets:4,repsMin:8,load:61.235,rest:90})
})
it('reads repeated weeks, timed sets, rest and range',()=>{
  const plan=parsePlan('6-week program\nDay 1: Pull\n1. DB row 3 sets of 8–12 @ 20kg rest 2 min\nDay 2: Core\nPlank 3 x 30 sec')
  expect(plan.duration).toBe(6)
  expect(plan.days[0].moves[0]).toMatchObject({sets:3,repsMin:8,repsMax:12,rest:120,load:20})
  expect(plan.days[1].moves[0].durationSeconds).toBe(30)
  expect(normalized('DB row')).toBe(normalized('Dumbbell Row'))
})
it('passes weekly overrides to the actual resolver',()=>{
  const p=parsePlan('Week 1\nSquat 3x10 50 kg\nWeek 2\nSquat 4x8 60 kg')
  expect(p.duration).toBe(2)
  expect(resolveExercisePrescriptionForWeek({sets:[],weekProgressions:p.days[0].moves[0].weeks},2)).toMatchObject({sets:4,repsMin:8,load:60})
})
it('rejects unsupported schedules and unsafe counts',()=>{
  for(const input of ['Week 1\nSquat 3x5\nWeek 2\nCurl 4x10','Week 53\nSquat 2x6','Bench 999999x12','Plank 2x0','a'.repeat(30001)]) expect(()=>parsePlan(input)).toThrow()
  expect(parsePlan('Bench 2x8\nUnrecognized line').warnings).toEqual(['Unrecognized line'])
})
it('parses circuits, stops grouping after rest and preserves separate pairs',()=>{
  const moves=parsePlan('Circuit 3 rounds\nSquat 10 reps\nPlank 30 sec\nLunges 10 reps\nRest 2 minutes\nBench 3x8\nA1. Curl 3x10\nA2. Press 3x10\nB1. Row 3x8\nB2. Fly 3x8').days[0].moves
  expect(moves).toHaveLength(8)
  expect(moves[1]).toMatchObject({durationSeconds:30,sets:3,rest:120})
  expect(moves[2].group).toBe(moves[0].group)
  expect(moves[3].group).toBeUndefined()
  expect(moves[4].group).toBe(moves[5].group)
  expect(moves[6].group).not.toBe(moves[5].group)
})
const rows=['a','b','c','d'].map(id=>({id,sequencingGroup:null as string|null,sets:[1,2].map(setNumber=>({setNumber,completed:false}))}))
it('joins pairs, splits groups and cleans up orphaned links',()=>{
  const pair=toggleLink(rows,1,'fit-a')
  const four=toggleLink(toggleLink(pair,3,'fit-b'),2,'fit-c')
  expect(new Set(four.map(groupId)).size).toBe(1)
  const split=toggleLink(four,2,'fit-z')
  expect(split.map(groupId)).toEqual(['fit-a','fit-a','fit-z','fit-z'])
  expect(cleanGroups(split.slice(1)).map(groupId)).toEqual([null,'fit-z','fit-z'])
  expect([2,3,4].map(groupLabel)).toEqual(['Superset','Tri-set','Circuit'])
})
it('alternates on checkoff, rests once per round and stops after the final set',()=>{
  const session=toggleLink(structuredClone(rows),1,'fit-pair')
  const la=session.map(e=>({...e,trackingType:'strength',exerciseId:e.id})) as unknown as LAExercise[]
  for(const i of [0,1]){
    session[0].sets[i].completed=true
    expect(nextInGroup(session,session[0])).toMatchObject({next:{row:{id:'b'},round:i+1},rest:false})
    expect(findCurrentSet(la)?.exerciseId).toBe('b')
    session[1].sets[i].completed=true
    expect(nextInGroup(session,session[1])?.rest).toBe(i===0)
    expect(findNextSet(la,'b',i+1)?.exerciseId).toBe(i===0?'a':'c')
  }
  expect(nextInGroup(session,session[1])?.next).toBeUndefined()
  expect(nextInGroup(session,session[2])).toBeNull()
})
