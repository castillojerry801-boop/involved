import { describe, expect, it, vi } from 'vitest'
import { trainerDefaultSets, trainerTrackingFields, validTrainerSetTargets, validTrainerProgramTargets } from '@/lib/trainer/athletic-prescription'
import { getExerciseById } from '@/lib/exercises'
import { athleticExercises } from '@/lib/exercises/athletic'
import { resolveTrackingType } from '@/lib/trainer/normalize-exercise'
import { defaultExercise } from '@/components/trainer/ProgramBuilderForm'
import { assignProgramToClient, createTrainerProgram } from '@/lib/trainer/programs'
import { POST as startProgramDay } from '@/app/api/programs/[id]/days/[dayId]/start/route'

const db = vi.hoisted(() => ({
  trainerProgram: {findUnique:vi.fn(),create:vi.fn()},
  trainerClientRelationship:{findUnique:vi.fn()},
  program:{create:vi.fn()},
  programDay:{findFirst:vi.fn()},
  workout:{create:vi.fn()},
}))
vi.mock('@/lib/prisma', () => ({prisma:db}))
vi.mock('@/lib/supabase/server', () => ({createClient:async () => ({auth:{getUser:async () => ({data:{user:{id:'client'}}})}})}))
const shuttle = athleticExercises.find(e => e.name === '5-10-5 Shuttle')!
const ladder = athleticExercises.find(e => e.name === 'Ladder Icky Shuffle')!
describe('trainer builder athletic fields', () => {
  it('creates timed rounds for agility, not weight and reps', () => {
    const draft = defaultExercise(shuttle, 0)
    expect(draft.trackingType).toBe('intervals')
    expect(draft.sets).toHaveLength(3)
    expect(draft.sets[0].targetDurationSeconds).toBe(30)
    expect(draft.sets[0].targetRepsMin).toBeUndefined()
    expect(trainerTrackingFields(shuttle.name, draft.trackingType)).toMatchObject({showRounds:true,showDuration:true,showDistance:true,showReps:false,showWeight:false})
    expect(resolveTrackingType(undefined, shuttle.id)).toBe('intervals')
    expect(getExerciseById(shuttle.id)).toBeDefined()
  })
  it('distinguishes timed ladder drills from distance rounds', () => {
    const draft = defaultExercise(ladder, 0)
    expect(trainerTrackingFields(ladder.name, draft.trackingType)).toMatchObject({showDuration:true,showDistance:false,showReps:false})
  })
  it('defaults a continuous run to one bout without forced reps or rest', () => {
    expect(trainerDefaultSets('Run','cardio')).toEqual([expect.objectContaining({setNumber:1,restSeconds:0,targetDurationSeconds:undefined,targetRepsMin:undefined})])
  })
  it('uses reps and distance for broad jumps and reps only for pogos', () => {
    expect(trainerDefaultSets('Broad Jump','bodyweight')[0]).toMatchObject({targetRepsMin:1,targetRepsMax:1})
    expect(trainerTrackingFields('Broad Jump','bodyweight')).toMatchObject({showReps:true,showDistance:true,showDuration:false,showWeight:false})
    expect(trainerTrackingFields('Pogo Hops','bodyweight')).toMatchObject({showReps:true,showDistance:false,showDuration:false,showWeight:false})
  })
  it.each([0,-1,'40',Infinity,NaN,1000001])('rejects invalid distance %s', distance => {
    expect(validTrainerSetTargets([{targetDistanceM:distance}])).toBe(false)
  })
  it.each([-1,0.5,'30',Infinity,NaN,2147483648])('rejects invalid duration %s', seconds => {
    expect(validTrainerSetTargets([{targetDurationSeconds:seconds}])).toBe(false)
  })
  it('allows an unset target and preserves a zero-rest exercise', () => {
    expect(validTrainerProgramTargets([{exercises:[{sets:[{targetDistanceM:null,targetDurationSeconds:undefined,restSeconds:0}]}]}])).toBe(true)
    expect(validTrainerProgramTargets([{exercises:[{sets:[{targetDistanceM:36.58,targetDurationSeconds:12}]}]}])).toBe(true)
    expect(validTrainerProgramTargets([{exercises:[{sets:[null]}]}])).toBe(false)
  })
})
const targets = [
  {setNumber:1,setType:'warmup' as const,targetDistanceM:18.29,targetDurationSeconds:10,restSeconds:0},
  {setNumber:2,setType:'working' as const,targetDistanceM:36.58,targetDurationSeconds:20,restSeconds:30},
]
const days = [{name:'Speed',sortOrder:0,exercises:[{exerciseId:shuttle.id,trackingType:'intervals' as const,sortOrder:0,sets:targets}]}]
describe('trainer athletic targets across persistence', () => {
  it('creates a trainer template with each distinct round target', async () => {
    await createTrainerProgram('trainer',{name:'Speed',days})
    expect(db.trainerProgram.create.mock.lastCall![0].data.days.create[0].exercises.create[0].sets.create).toMatchObject(targets)
  })
  it('deep copies independent athletic targets to a client program', async () => {
    db.trainerProgram.findUnique.mockResolvedValue({id:'template',trainerId:'trainer',name:'Speed',days})
    db.trainerClientRelationship.findUnique.mockResolvedValue({status:'active',revokedAt:null})
    await assignProgramToClient('trainer','client','template')
    const data = db.program.create.mock.lastCall![0].data
    expect(data).toMatchObject({userId:'client',trainerCreatedById:'trainer'})
    expect(data.days.create[0].exercises.create[0].sets.create).toMatchObject(targets)
  })
  it('starts assigned program with preserved rounds and trainer assignment guard', async () => {
    db.programDay.findFirst.mockResolvedValue({...days[0],program:{name:'Speed',durationWeeks:null,trainerCreatedById:'trainer'}})
    db.workout.create.mockResolvedValue({id:'workout',title:'Speed'})
    const result=await startProgramDay(new Request('http://localhost/start',{method:'POST'}) as never,{params:Promise.resolve({id:'program',dayId:'day'})})
    expect(result.status).toBe(201)
    const data=db.workout.create.mock.lastCall![0].data
    expect(data).toMatchObject({userId:'client',assignedById:'trainer',source:'trainer_assigned'})
    expect(data.exercises.create[0].sets.create).toMatchObject(targets)
  })
})
