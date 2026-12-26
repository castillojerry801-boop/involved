import {vi,it,expect,beforeEach} from 'vitest'
import {parsePlan,importTitle} from '@/lib/training/import-plan'
import {catalogMatches} from '@/lib/training/import-matches'
import {POST} from '@/app/api/training/import/route'

const mocks=vi.hoisted(()=>({auth:vi.fn(),usage:vi.fn(),create:vi.fn(),log:vi.fn()}))
vi.mock('@/lib/supabase/server',()=>({createClient:async()=>({auth:{getUser:mocks.auth}})}))
vi.mock('@/lib/subscription/entitlements',()=>({getUserEntitlement:async()=>({tier:'free'})}))
vi.mock('@/lib/v/usage',()=>({checkAndConsumeVUsage:mocks.usage}))
vi.mock('@/lib/ai/client',()=>({getOpenAI:()=>({chat:{completions:{create:mocks.create}}})}))
vi.mock('@/lib/ai/request-logger',()=>({buildTokenLog:vi.fn(),flushRequestLogs:mocks.log}))
vi.mock('server-only',()=>({}))
const send=(text='Squats for three sets of ten then rows for four sets of eight')=>POST(new Request('https://example.org/api/training/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})}))
function respond(content:string,finish_reason='stop'){
  mocks.create.mockResolvedValue({choices:[{message:{content},finish_reason}],usage:{}})
}
beforeEach(()=>{
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue({data:{user:{id:'test'}}})
  mocks.usage.mockResolvedValue({allowed:true})
})
it('does not call the model for anonymous, oversized or blocked requests',async()=>{
  mocks.auth.mockResolvedValueOnce({data:{user:null}})
  expect((await send()).status).toBe(401)
  expect((await send('a'.repeat(6001))).status).toBe(400)
  expect(mocks.usage).not.toHaveBeenCalled()
  mocks.usage.mockResolvedValueOnce({allowed:false})
  expect((await send()).status).toBe(429)
  mocks.usage.mockResolvedValueOnce({dbError:true})
  expect((await send()).status).toBe(503)
  expect(mocks.create).not.toHaveBeenCalled()
})
it('charges one import credit (separate from chat) and returns an editable draft',async()=>{
  const draft='Squats 3x10\nRows 4x8'
  respond(draft)
  expect(await (await send()).json()).toEqual({draft})
  expect(mocks.usage).toHaveBeenCalledExactlyOnceWith('test','free','workout_import')
  expect(mocks.log).toHaveBeenCalledTimes(1)
})
it('rejects new exercises, reversed order, prose and truncated drafts',async()=>{
  for(const draft of ['Planks 4x8','Rows 4x8\nSquats 3x10','Perform 3 sets of 10']){
    respond(draft)
    expect((await send()).status).toBe(422)
  }
  respond('Squats 3x10','length')
  expect((await send()).status).toBe(422)
})

it('rejects omissions and altered targets when the original is fully parsed',async()=>{
  const input='Superset 1\nSquats 3x10 rest 60s\nRows 3x10 rest 60s\nEnd'
  for(const draft of ['Squats 3x10 rest 60s','Superset\nSquats 3x8 rest 60s\nRows 3x10 rest 60s\nEnd','Squats 3x10 rest 60s\nRows 3x10 rest 60s']){
    respond(draft)
    expect((await send(input)).status).toBe(422)
  }
  respond(input)
  expect((await send(input)).status).toBe(200)
})
it('preserves repeated movements and nicknames in the translated draft',async()=>{
  const input='Superset 1\nIsolation Curls 3x12 rest 60s\nPallof Press 3x12 rest 60s\nEnd\nIsolation Curls 3x12 rest 60s'
  respond(input)
  expect(await (await send(input)).json()).toEqual({draft:input})
})

const prompt = `Create a workout called Chest, Biceps & Core.

Superset 1:
- Standing cable flies — 4 sets of 12
- DB curls — 4 sets of 10

Superset 2:
- Pull-off press — 3 sets of 12 per side
- Hammer curls — 3 sets of 12

Superset 3:
- Incline DB press — 4 sets of 10
- Isolation curls — 4 sets of 12

Superset 4:
- Standing cable flies — 3 sets of 15
- Cable isolation curls — 3 sets of 12

Rest 60 seconds after each completed superset. No rest between paired exercises.

Keep all exercises in the exact order listed. Do not remove repeated exercises or combine supersets.`

const plausible = `Superset
Standing cable flies 4x12 rest 60 seconds
DB curls 4x10 rest 60 seconds
End
Superset
Pull-off press 3x12 per side rest 60 seconds
Hammer curls 3x12 rest 60 seconds
End
Superset
Incline DB press 4x10 rest 60 seconds
Isolation curls 4x12 rest 60 seconds
End
Superset
Standing cable flies 3x15 rest 60 seconds
Cable isolation curls 3x12 rest 60 seconds
End`


it('accepts the exact eight-exercise phone test with a per-side prescription',async()=>{
  respond(plausible)
  const response=await send(prompt)
  expect(response.status).toBe(200)
  const parsed=parsePlan((await response.json()).draft)
  const moves=parsed.days[0].moves
  expect(moves.map(m=>m.name)).toEqual(['Standing cable flies','DB curls','Pull-off press','Hammer curls','Incline DB press','Isolation curls','Standing cable flies','Cable isolation curls'])
  expect(moves.reduce((sum,m)=>sum+m.sets,0)).toBe(28)
  expect(new Set(moves.map(m=>m.group)).size).toBe(4)
  expect(moves.map(m=>m.rest)).toEqual(Array(8).fill(60))
  expect(moves[2]).toMatchObject({repsMin:12,repsMax:12,notes:'per side'})
  expect(parsed.warnings).toEqual([])
  expect(importTitle(prompt)).toBe('Chest, Biceps & Core')
  const source=parsePlan(prompt)
  expect(source.warnings).toEqual([])
  expect(source.days[0].moves.map(m=>m.rest)).toEqual(Array(8).fill(60))
  const names=[
    ['Standing Cable Fly','cable'],['Dumbbell Curl','dumbbell'],['Pallof Press','cable'],
    ['Hammer Curls','dumbbell'],['Incline Dumbbell Press','dumbbell'],['Concentration Curl','dumbbell'],
    ['Dumbbell Concentration Curl','dumbbell'],['Cable Concentration Curl','cable'],
  ].map(([name,equipment])=>({name,equipment}))
  expect(moves.map(m=>catalogMatches(m.name,names).match?.name)).toEqual([
    'Standing Cable Fly','Dumbbell Curl','Pallof Press','Hammer Curls','Incline Dumbbell Press','Concentration Curl','Standing Cable Fly','Cable Concentration Curl'
  ])
})
it('accepts equivalent side wording, explicit title and shared group rest',async()=>{
  const draft='Workout: Chest, Biceps & Core\n'+plausible
    .replaceAll(' rest 60 seconds','')
    .replace('per side','each side')
    +'\nRest 60 seconds after each completed superset.\nNo rest between paired exercises.'
  respond(draft)
  expect((await send(prompt)).status).toBe(200)
})
it('rejects losing per-side information, changed reps, missing repeats and wrong group rest',async()=>{
  for(const draft of [
    plausible.replace(' per side',''),
    plausible.replace('4x12','4x10'),
    plausible.replace('Standing cable flies 3x15 rest 60 seconds\n',''),
    plausible.replace('DB curls 4x10 rest 60 seconds','DB curls 4x10 rest 90 seconds')
  ]){
    respond(draft)
    expect((await send(prompt)).status).toBe(422)
  }
})
it('allows source-backed notes and rejects invented notes or unparsed lines',async()=>{
  const input='Squats 3x10 slow eccentric'
  respond(input)
  expect((await send(input)).status).toBe(200)
  respond('Squats 3x10 pause at bottom')
  expect((await send(input)).status).toBe(422)
  respond('Squats 3x10\nunknown line')
  expect((await send(input)).status).toBe(422)
})

