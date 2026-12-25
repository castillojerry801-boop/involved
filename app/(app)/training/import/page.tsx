'use client'

import { useState } from 'react'
import Link from 'next/link'
import ExercisePicker from '@/components/training/ExercisePicker'
import { defaultSet, inferTrackingType, type ProgramDay } from '@/components/training/ProgramBuilder'
import type { ExerciseMeta } from '@/lib/exercises'
import { parsePlan, normalized } from '@/lib/training/import-plan'
import { cleanGroups } from '@/lib/training/groups'
import NewProgramForm from '../programs/new/new-program-form'

const example = `Monday — Upper body
A1. Barbell bench press 3 x 8 @ 135 lb
A2. Dumbbell row 3 x 10
Rest 90 seconds
Hammer curl 3 x 10-12

Wednesday — Legs
Barbell squat 4 x 8
Plank 3 x 30 seconds`
const action = 'w-full rounded-xl bg-emerald-500 px-4 py-3 font-semibold text-black disabled:opacity-40'
const field = 'block w-full rounded-xl border border-zinc-500/40 bg-transparent p-3 mt-1'
type Plan = ReturnType<typeof parsePlan>
type Matches = Record<string,ExerciseMeta>
async function findMatches(plan:Plan) {
  const config = await fetch('/api/training/exercises/config')
  if(!config.ok) throw Error('Sign in again or retry the library search.')
  const {ymove}=await config.json()
  const names=[...new Set(plan.days.flatMap(d=>d.moves.map(m=>m.name)))]
  const found:Matches=Object.create(null)
  for(let i=0;i<names.length;i+=4){
    await Promise.all(names.slice(i,i+4).map(async name=>{
      const params=new URLSearchParams({q:name.replace(/\bdb\b/gi,'dumbbell').replace(/\bbb\b/gi,'barbell'),limit:'20'})
      if(!ymove) params.set('includeCustom','true')
      const res=await fetch('/api/training/exercises'+(ymove?'/ymove':'')+'?'+params)
      if(!res.ok) return
      const data=await res.json()
      const list:ExerciseMeta[]=(ymove?data.items:data.exercises)??[]
      const exact=list.filter(e=>normalized(e.name)===normalized(name))
      if(exact.length===1) found[normalized(name)]=exact[0]
    }))
  }
  return {...found}
}

function toDays(plan:Plan, matches:Matches):ProgramDay[]{
  return plan.days.map((d,i)=>({
    key:'import-day-'+i, name:d.name, weekday:d.weekday, focus:'',
    exercises:cleanGroups(d.moves.map((m,j)=>{
      const exercise=matches[normalized(m.name)]
      const type=inferTrackingType(exercise)
      return {
        key:'import-'+i+'-'+j, exercise,exerciseId:exercise.id,
        trackingType:m.durationSeconds && !['carry','intervals','cardio'].includes(type) ? 'isometric' as const : type,
        notes:m.notes, restSeconds:m.rest, sequencingGroup:m.group, weekProgressions:m.weeks.length?m.weeks:undefined,
        sets:Array.from({length:m.sets},(_,k)=>({...defaultSet(k+1),targetRepsMin:m.repsMin??null,targetRepsMax:m.repsMax??null,
          targetWeightKg:m.load??null, targetDurationSeconds:m.durationSeconds??null,restSeconds:m.rest}))
      }
    }))
  }))
}
export default function ImportWorkout(){
  const [text,setText]=useState('')
  const [name,setName]=useState('')
  const [plan,setPlan]=useState<Plan>()
  const [matches,setMatches]=useState<Matches>({})
  const [picker,setPicker]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [review,setReview]=useState(false)
  const [accepted,setAccepted]=useState(false)
  const [duration,setDuration]=useState('1')
  async function parse(){
    setBusy(true)
    setError('')
    setAccepted(false)
    try {
      const result=parsePlan(text)
      setMatches(await findMatches(result))
      setDuration(String(result.duration))
      setName(result.days.length===1?result.days[0].name:'Imported program')
      setPlan(result)
    }catch(e){setError(e instanceof Error?e.message:'Unable to read this workout.')}
    finally{setBusy(false)}
  }
  if(plan && review) return <NewProgramForm starter={{name,days:toDays(plan,matches),description:'',durationWeeks:Number(duration)}}/>
  if(picker) return <ExercisePicker title={'Match '+picker} selectionMode="swap" onClose={()=>setPicker('')}
    onSelect={ex=>{setMatches({...matches,[normalized(picker)]:ex});setPicker('')}}/>
  const unresolved=plan?.days.flatMap(d=>d.moves).filter(m=>!Object.hasOwn(matches,normalized(m.name))).length
  return <main className="mx-auto max-w-xl space-y-5 px-4 pt-5 pb-32">
    <Link href="/training" className="text-sm">← Training</Link>
    <h1 className="text-2xl font-bold">Import workout</h1>
    {!plan ? <>
      <p className="text-sm">Paste a workout from ChatGPT, Claude or your notes. Use one exercise per line with sets × reps. Add day headings for a program and Week 1, Week 2 for changing targets. Use A1 and A2 for supersets.</p>
      <label className="block text-sm font-semibold">Workout text
        <textarea className={field+' h-72 text-base font-normal'} value={text} onChange={e=>setText(e.target.value)} maxLength={30000} placeholder={example} disabled={busy}/>
      </label>
      {!text && <button className="text-sm font-medium text-emerald-600" onClick={()=>setText(example)}>Try the example</button>}
      <p className="text-xs">Only exercise names are searched in the library. Leave out personal details. Nothing is saved until you confirm in the builder.</p>
      {error && <p role="alert" className="text-red-500">{error}</p>}
      <button className={action} disabled={busy||!text.trim()} onClick={parse}>{busy?'Matching exercises…':'Review workout'}</button>
    </> : <>
      <button onClick={()=>setPlan(undefined)} className="text-sm underline">Edit pasted text</button>
      <label className="block">Program name<input className={field} value={name} maxLength={200} onChange={e=>setName(e.target.value)}/></label>
      <label className="block">Weeks<input className={field} type="number" min={plan.duration} max={52} value={duration} onChange={e=>setDuration(e.target.value)}/></label>
      <p className="text-sm">Days repeat each week unless you supplied new targets. A single workout saves as a reusable one-day program.</p>
      {!!plan.warnings.length && <section className="rounded-xl border border-amber-500 p-3 text-sm">
        <strong>Check these lines. They won’t become exercises.</strong>
        {plan.warnings.map((line,i)=><p className="break-words" key={i}>{line}</p>)}
        <label><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/> Continue with the exercises below</label>
      </section>}
      {plan.days.map((day,i)=><section key={i}><h2 className="font-bold">{day.name}</h2>
        {day.moves.map((m,j)=>{
          const key=normalized(m.name)
          return <button className={field+' text-left text-sm'} key={j} onClick={()=>setPicker(m.name)}>
            <strong>{m.name}</strong> · {m.sets} × {m.durationSeconds?m.durationSeconds+' sec':m.repsMin+(m.repsMax!==m.repsMin?'–'+m.repsMax:'')} · {m.rest}s rest
            <span className="block font-semibold text-emerald-600 dark:text-emerald-400">{Object.hasOwn(matches,key)?matches[key].name+' · Change':'Choose exercise →'}</span>
          </button>
        })}
      </section>)}
      {!!unresolved && <p role="status">Choose a library match for {unresolved} remaining exercise(s).</p>}
      <button className={action} disabled={!!unresolved||!name.trim()||!Number.isInteger(+duration)||+duration<plan.duration||+duration>52||(!accepted&&!!plan.warnings.length)} onClick={()=>setReview(true)}>Edit in program builder</button>
    </>}
  </main>
}
