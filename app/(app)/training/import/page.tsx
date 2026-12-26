'use client'

import { useState } from 'react'
import Link from 'next/link'
import ExercisePicker from '@/components/training/ExercisePicker'
import { defaultSet, inferTrackingType, type ProgramDay } from '@/components/training/ProgramBuilder'
import type { ExerciseMeta } from '@/lib/exercises'
import { parsePlan, normalized, importTitle } from '@/lib/training/import-plan'
import { catalogSearch, catalogMatches } from '@/lib/training/import-matches'
import { cleanGroups, groupLabel } from '@/lib/training/groups'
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
  const choices:Record<string,ExerciseMeta[]>=Object.create(null)
  const found:Matches=Object.create(null)
  for(let i=0;i<names.length;i+=4){
    await Promise.all(names.slice(i,i+4).map(async name=>{
      const params=new URLSearchParams({q:ymove?catalogSearch(name):name,limit:'40'})
      if(!ymove) params.set('includeCustom','true')
      const res=await fetch('/api/training/exercises'+(ymove?'/ymove':'')+'?'+params)
      if(!res.ok) return
      const data=await res.json()
      const list:ExerciseMeta[]=(ymove?data.items:data.exercises)??[]
      const {match,options}=catalogMatches(name,list)
      if(match) found[normalized(name)]=match
      else choices[normalized(name)]=options
    }))
  }
  return {found,choices}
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
  const [choices,setChoices]=useState<Record<string,ExerciseMeta[]>>({})
  const [picker,setPicker]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [review,setReview]=useState(false)
  const [accepted,setAccepted]=useState(false)
  const [duration,setDuration]=useState('1')
  const [translated,setTranslated]=useState(false)
  async function parse(withCoach:boolean){
    setBusy(true)
    setError('')
    setAccepted(false)
    setTranslated(false)
    setPlan(undefined)
    try {
      let draft=text
      if(withCoach){
        const res=await fetch('/api/training/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})})
        if(res.status===429) throw Error('Monthly AI import limit reached. You can still review formatted text for free.')
        if(!res.ok) throw Error('Coach V couldn’t verify this workout. Edit the text, try again, or review formatted text for free.')
        draft=(await res.json()).draft
      }
      const result=parsePlan(draft)
      if(withCoach) result.warnings.unshift('Coach V translated this workout. Compare the original with the exercises, targets, rest times and groups below before continuing.')
      const resultMatches=await findMatches(result)
      setMatches(resultMatches.found)
      setChoices(resultMatches.choices)
      setDuration(String(result.duration))
      setName(importTitle(text) ?? (result.days.length===1?result.days[0].name:'Imported program'))
      setTranslated(withCoach)
      setPlan(result)
    }catch(e){setError(e instanceof Error?e.message:'Unable to read this workout.')}
    finally{setBusy(false)}
  }
  if(plan && review) return <NewProgramForm starter={{name,days:toDays(plan,matches),description:'',durationWeeks:Number(duration)}}/>
  if(picker) return <ExercisePicker initialQuery={catalogSearch(picker)} title={'Match '+picker} selectionMode="swap" onClose={()=>setPicker('')}
    onSelect={ex=>{setMatches({...matches,[normalized(picker)]:ex});setPicker('')}}/>
  const unresolved=plan?.days.flatMap(d=>d.moves).filter(m=>!Object.hasOwn(matches,normalized(m.name))).length
  return <main className="mx-auto max-w-xl space-y-5 px-4 pt-5 pb-32">
    <Link href="/training" className="text-sm">← Training</Link>
    <h1 className="text-2xl font-bold">Import workout</h1>
    {!plan ? <>
      <p className="text-sm">Paste a workout from ChatGPT, Claude or your notes. Coach V translates exercise names, sets, reps, rest times and supersets, then matches exercises to the library.</p>
      <label className="block text-sm font-semibold">Workout text
        <textarea className={field+' h-72 text-base font-normal'} value={text} onChange={e=>setText(e.target.value)} maxLength={30000} placeholder={example} disabled={busy}/>
      </label>
      {!text && <button className="text-sm font-medium text-emerald-600" onClick={()=>setText(example)}>Try the example</button>}
      <p className="text-xs">AI imports use a separate monthly allowance from Coach V messages. Leave out personal details. Nothing is saved until you confirm in the builder.</p>
      {error && <p role="alert" className="text-red-500">{error}</p>}
      {text.length>6000 && <p className="text-sm">Coach V accepts up to 6,000 characters per import. Split a longer workout or review formatted text for free below.</p>}
      <button className={action} disabled={busy||!text.trim()||text.length>6000} onClick={()=>parse(true)}>{busy?'Preparing workout…':'Translate with Coach V'}</button>
      <button className="block w-full text-sm underline" disabled={busy||!text.trim()} onClick={()=>parse(false)}>Review formatted text for free</button>
    </> : <>
      <button disabled={busy} onClick={()=>setPlan(undefined)} className="text-sm underline">Edit pasted text</button>
      {translated && <details open><summary>Compare with original</summary><pre className="whitespace-pre-wrap break-words text-sm">{text}</pre></details>}
      <label className="block">Program name<input className={field} value={name} maxLength={200} onChange={e=>setName(e.target.value)}/></label>
      <label className="block">Weeks<input className={field} type="number" min={plan.duration} max={52} value={duration} onChange={e=>setDuration(e.target.value)}/></label>
      <p className="text-sm">Days repeat each week unless you supplied new targets. A single workout saves as a reusable one-day program.</p>
      {!!plan.warnings.length && <section className="rounded-xl border border-amber-500 p-3 text-sm">
        <strong>Review these instructions and any skipped lines before continuing.</strong>
        {plan.warnings.map((line,i)=><p className="break-words" key={i}>{line}</p>)}
        {error && <p role="alert">{error}</p>}
        <label><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/> Continue with the exercises below</label>
      </section>}
      {plan.days.map((day,i)=><section key={i}><h2 className="font-bold">{day.name}</h2>
        {day.moves.map((m,j)=>{
          const key=normalized(m.name)
          const members=m.group?day.moves.filter(item=>item.group===m.group):[]
          const grouped=members.length>1
          return <div className={field+' text-sm'} key={j}>
            {grouped && <p className="mb-1 font-semibold text-emerald-600 dark:text-emerald-400">
              {groupLabel(members.length)} {String.fromCharCode(65+Array.from(new Set(day.moves.map(item=>item.group).filter(Boolean))).indexOf(m.group))}{members.indexOf(m)+1} · {members.at(-1)?.rest}s between rounds
            </p>}
            <button className="w-full text-left" onClick={()=>setPicker(m.name)}>
            <strong>{m.name}</strong> · {m.sets} × {m.durationSeconds?m.durationSeconds+' sec':m.repsMin+(m.repsMax!==m.repsMin?'–'+m.repsMax:'')}{!grouped && ' · '+m.rest+'s rest'}{m.notes && <span className="block text-xs">{m.notes}</span>}
            <span className="block font-semibold text-emerald-600 dark:text-emerald-400">{Object.hasOwn(matches,key)?matches[key].name+' · Change':'Choose exercise →'}</span>
            </button>
            {!Object.hasOwn(matches,key) && !!choices[key]?.length && <div className="mt-2 flex flex-wrap gap-2">
              {choices[key].map(option=><button key={option.id}
                className="rounded-xl border border-emerald-500/50 px-3 py-3 text-left text-sm font-semibold"
                onClick={()=>setMatches(prev=>({...prev,[key]:option}))}>{option.name}</button>)}
            </div>}
          </div>
        })}
      </section>)}
      {!!unresolved && <p role="status">Choose a match for {unresolved} more {unresolved===1?'exercise':'exercises'}.</p>}
      <button className={action} disabled={busy||!!unresolved||!name.trim()||!Number.isInteger(+duration)||+duration<plan.duration||+duration>52||(!accepted&&!!plan.warnings.length)} onClick={()=>setReview(true)}>Edit in program builder</button>
    </>}
  </main>
}
