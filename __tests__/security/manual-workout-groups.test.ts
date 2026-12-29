import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addGroupedExercise, cleanGroups, groupId, toggleLink, nextInGroup, validWorkoutGroups, groupedRoundRest, syncGroupedRest } from '@/lib/training/groups'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/workouts/route'
import { GET } from '@/app/api/workouts/[id]/route'
import { POST as reuse } from '@/app/api/workouts/reuse/route'
import { POST as saveTemplate } from '@/app/api/workouts/[id]/save-as-template/route'
import { POST as startTemplate } from '@/app/api/templates/[id]/start/route'

const f = vi.hoisted(() => ({
  auth: vi.fn(), create: vi.fn(), find: vi.fn(), prev: vi.fn(), program: vi.fn(), templateFind: vi.fn(), templateCreate: vi.fn(),
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({auth:{ getUser: f.auth }}) }))
vi.mock('@/lib/prisma', () => ({prisma:{
  workout:{create:f.create,findFirst:f.find},
  workoutExercise:{findMany:f.prev},
  programExercise:{findMany:f.program},
  workoutTemplate:{findFirst:f.templateFind,create:f.templateCreate},
}}))
vi.mock('@/lib/ymove/resolver', () => ({ resolveExerciseMeta: vi.fn(async () => null), verifyYmvIds: vi.fn(async () => true) }))
vi.mock('@/lib/health/link-workout', () => ({linkOrCreateHealthActivity:vi.fn()}))
const group = 'fit-123'
const group2 = 'fit-456'
const a = { id:'a', sequencingGroup:null as string|null }, b = {...a,id:'b'}, c = {...a,id:'c'}, d = {...a,id:'d'}
const exercise = (id: string, order: number, sequencingGroup: string | null) => ({
  id:'row-'+order, exerciseId:id, order, sequencingGroup, targetSets:2, trackingType:'strength', restSeconds:90, notes:null,
  sets:[{setNumber:1, targetReps:10, completed:true, completedAt:new Date(), actualReps:10, actualWeightKg:25, setType:'working'}],
})
const rows = [exercise('0025',0,group),exercise('0443',1,group),exercise('1760',2,null)]
const params = {params:Promise.resolve({id:'41000000-0000-4000-8000-000000000001'})}
const request = (body: unknown) => new NextRequest('http://localhost/api/workouts',{method:'POST',body:JSON.stringify(body)})
beforeEach(() => {
  vi.resetAllMocks()
  f.auth.mockResolvedValue({data:{user:{id:'owner'}}})
  f.create.mockResolvedValue({id:'new',exercises:rows})
  f.find.mockResolvedValue({id:'existing',title:'Chest',status:'planned',exercises:rows,programDayId:null})
  f.prev.mockResolvedValue([])
  f.program.mockResolvedValue([])
  f.templateFind.mockResolvedValue({id:'tpl',name:'Chest',exercises:rows})
  f.templateCreate.mockResolvedValue({id:'new-template'})
})
describe('manual exercise pairing', () => {
  it('pairs immediately after a selected exercise without rearranging unrelated exercises', () => {
    const result = addGroupedExercise([a,c],0,b,group)
    expect(result.map(row=>row.id)).toEqual(['a','b','c'])
    expect(result.map(groupId)).toEqual([group,group,null])
    expect(validWorkoutGroups(result)).toBe(true)
  })
  it('extends an existing pair to a tri-set, then cleans singleton groups on removal', () => {
    const pair = addGroupedExercise([a,d],0,b,group)
    const tri = addGroupedExercise(pair,0,c,group2)
    expect(tri.map(row=>row.id)).toEqual(['a','b','c','d'])
    expect(tri.map(groupId)).toEqual([group,group,group,null])
    expect(cleanGroups(tri.filter(row=>!['a','b'].includes(row.id))).map(groupId)).toEqual([null,null])
  })
  it('links and unlinks adjacent existing exercises', () => {
    expect(toggleLink(toggleLink([a,b],1,group),1,group2).map(groupId)).toEqual([null,null])
  })
  it('rejects singleton, non-contiguous, invalid identifiers, and duplicate ordering', () => {
    expect(validWorkoutGroups([{sequencingGroup:group}])).toBe(false)
    expect(validWorkoutGroups([{sequencingGroup:group},{},{sequencingGroup:group}])).toBe(false)
    expect(validWorkoutGroups([{sequencingGroup:'invalid'},{sequencingGroup:'invalid'}])).toBe(false)
    expect(validWorkoutGroups([{sequencingGroup:group,order:1},{sequencingGroup:group,order:1}])).toBe(false)
    expect(validWorkoutGroups([{},{},{}])).toBe(true)
  })
  it('moves to partner before resting, then to next round', () => {
    const session = [a,b].map(row=>({...row,sequencingGroup:group,sets:[{setNumber:1,completed:false},{setNumber:2,completed:false}]}))
    session[0].sets[0].completed=true
    expect(nextInGroup(session,session[0])).toMatchObject({next:{row:{id:'b'},round:1},rest:false})
    session[1].sets[0].completed=true
    expect(nextInGroup(session,session[1])).toMatchObject({next:{row:{id:'a'},round:2},rest:true})
  })

  it('handles unequal set counts — partner skips extra rounds, rest fires before bonus round', () => {
    const exA = {...a, sequencingGroup:group, sets:[{setNumber:1,completed:false},{setNumber:2,completed:false},{setNumber:3,completed:false}]}
    const exB = {...b, sequencingGroup:group, sets:[{setNumber:1,completed:false},{setNumber:2,completed:false}]}
    const session = [exA, exB]

    // After A.set1 done: go to B.set1, no rest (round 1 not fully done)
    session[0].sets[0].completed = true
    expect(nextInGroup(session, session[0])).toMatchObject({next:{row:{id:'b'},round:1}, rest:false})

    // After B.set1 done: go to A.set2 with rest (round 1 complete)
    session[1].sets[0].completed = true
    expect(nextInGroup(session, session[1])).toMatchObject({next:{row:{id:'a'},round:2}, rest:true})

    // After A.set2 and B.set2 done: A.set3 is next with rest (round 2 complete, bonus round)
    session[0].sets[1].completed = true
    session[1].sets[1].completed = true
    expect(nextInGroup(session, session[1])).toMatchObject({next:{row:{id:'a'},round:3}, rest:true})

    // After A.set3 done: nothing open, rest=false
    session[0].sets[2].completed = true
    const result = nextInGroup(session, session[0])
    expect(result?.next).toBeUndefined()
    expect(result?.rest).toBe(false)
  })
})
describe('persisted grouping through the workout lifecycle', () => {
  const body = {title:'Manual Superset',scheduledDate:'2026-12-30',startNow:false,exercises:rows.map(({exerciseId,order,sequencingGroup})=>({exerciseId,order,sequencingGroup,sets:[{setNumber:1,targetReps:10}]}))}
  it('saves a planned workout and preserves exercise groups',async()=>{
    expect((await POST(request(body))).status).toBe(201)
    expect(f.create.mock.calls[0][0].data).toMatchObject({userId:'owner',status:'planned',exercises:{create:[{sequencingGroup:group},{sequencingGroup:group},{sequencingGroup:null}]}})
  })
  it('rejects a broken group without writing',async()=>{
    expect((await POST(request({...body,exercises:[body.exercises[0],body.exercises[2]]}))).status).toBe(400)
    expect(f.create).not.toHaveBeenCalled()
  })
  it('requires authentication',async()=>{
    f.auth.mockResolvedValueOnce({data:{user:null}})
    expect((await POST(request(body))).status).toBe(401)
    expect(f.create).not.toHaveBeenCalled()
  })
  it('loads stored groups on a planned workout without looking up a program',async()=>{
    const response=await GET(new NextRequest('http://localhost/api/workouts/existing'),params)
    expect(response.status).toBe(200)
    const data=await response.json()
    expect(data.workout.exercises.map(groupId)).toEqual([group,group,null])
    expect(f.find.mock.calls[0][0].where).toMatchObject({userId:'owner'})
    expect(f.program).not.toHaveBeenCalled()
  })
  it('copies saved groups when repeating past workouts',async()=>{
    f.find.mockResolvedValueOnce({title:'Chest',status:'completed',exercises:rows})
    expect((await reuse(request({source:{kind:'recent',id:(await params.params).id}}))).status).toBe(201)
    expect(f.create.mock.calls[0][0].data.exercises.create.map(groupId)).toEqual([group,group,null])
  })
  it('keeps supersets through save-as-template and start template',async()=>{
    expect((await saveTemplate(request({name:'Chest'}),params)).status).toBe(201)
    expect(f.templateCreate.mock.calls[0][0].data.exercises.create.map(groupId)).toEqual([group,group,null])
    expect((await startTemplate(request({}),params)).status).toBe(201)
    expect(f.create.mock.calls[0][0].data.exercises.create.map(groupId)).toEqual([group,group,null])
  })
})

describe('grouped round timer and linked prescriptions', () => {
  it('uses the actual round interval, including zero and unequal set counts', () => {
    const r = [a,b].map((row, i) => ({
      ...row, sequencingGroup:group, restSeconds:90,
      sets:[{setNumber:1,completed:false,restSeconds:45},{setNumber:2,completed:false,restSeconds:0},
        ...(i===0?[{setNumber:3,completed:false,restSeconds:30}]:[])],
    }))
    r[0].sets[0].completed=true
    expect(groupedRoundRest(r,r[0],1)).toBeNull()
    r[1].sets[0].completed=true
    expect(groupedRoundRest(r,r[1],1)).toBe(45)
    r[0].sets[1].completed=true
    r[1].sets[1].completed=true
    expect(groupedRoundRest(r,r[1],2)).toBe(0)
    r[0].sets[2].completed=true
    expect(groupedRoundRest(r,r[0],3)).toBeNull()
  })
  it('synchronizes newly linked partners while retaining explicit zero', () => {
    const r = [a,b].map((row, i) => ({
      ...row, sequencingGroup:group, restSeconds:i===0?60:90,
      sets:[{setNumber:1,restSeconds:i===0?0:90},{setNumber:2,restSeconds:i===0?45:90}],
    }))
    expect(syncGroupedRest(r).map(ex=>[ex.restSeconds,...ex.sets.map(s=>s.restSeconds)])).toEqual([[60,0,45],[60,0,45]])
  })
})
