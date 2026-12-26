import {vi,it,expect,beforeEach} from 'vitest'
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
it('charges one message and returns an editable draft',async()=>{
  const draft='Squats 3x10\nRows 4x8'
  respond(draft)
  expect(await (await send()).json()).toEqual({draft})
  expect(mocks.usage).toHaveBeenCalledExactlyOnceWith('test','free','coach_message')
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
