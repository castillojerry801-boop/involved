import { workoutLines } from './import-language'
import { WEEKDAY_FULL } from './program-scheduling'
export type Target = { sets:number; repsMin?:number; repsMax?:number; load?:number; durationSeconds?:number }
export type Movement = Target & {
  name:string; rest:number; group?:string; notes:string
  weeks:(Target & {week:number})[]
}
export type ParsedDay = { name:string; weekday:number|null; moves:Movement[] }
export function normalized(s:string) {
  return s.toLowerCase().replace(/\bdb\b/g,'dumbbell').replace(/\bbb\b/g,'barbell').replace(/[^a-z0-9]/g,'')
}
function titleFromLine(line:string) {
  const match=line.match(/^(?:create\s+(?:a\s+)?workout\s+called\s+|(?:workout|program)\s*:\s*)(.+)$/i)
  return match?.[1].trim().replace(/^["“']|["”'.]+$/g,'').trim().slice(0,200) || undefined
}
export function importTitle(text:string) {
  return text.split(/\r?\n/).map(line=>titleFromLine(line.replace(/^[#*\s]+|[*\s]+$/g,''))).find(Boolean)
}
// A per-side qualifier belongs to the prescription and must survive saving.
// Keep it as a note so the existing rep target remains the count for each side.
function sideNote(note:string) {
  const key=note.toLowerCase().replace(/[()\[\].,]/g,'').trim()
  const match=key.match(/^(?:per|each|\/)\s*(side|arm|leg)$/)
  return match ? 'per '+match[1] : undefined
}
function seconds(n:string,unit:string) {
  return Number(n)*(/^m/i.test(unit)?60:1)
}
export function parsePlan(text:string) {
  if(text.length>30000) throw Error('Please import up to 30,000 characters at once.')
  let week=1, duration=1, day:ParsedDay|undefined, group:string|undefined, rounds=0, serial=0
  const weeks = new Map<number,ParsedDay[]>([[1,[]]])
  const warnings:string[]=[]
  const explicitRest=new Set<Movement>()
  const startDay=(name:string,weekday:number|null)=>{
    group=undefined
    rounds=0
    day={name,weekday,moves:[]}
    weeks.get(week)!.push(day)
  }
  for(const line of workoutLines(text,warnings)){
    if(!day && week===1 && titleFromLine(line)) continue
    const length=line.match(/^(\d+)[ -]weeks?\b/i)
    if(length){duration=Number(length[1]);continue}
    const w=line.match(/^week\s+(\d+)\s*[:–—-]?\s*(.*)$/i)
    if(w){
      week=Number(w[1])
      if(week<1 || week>52) throw Error('Use weeks 1 through 52.')
      duration=Math.max(duration,week)
      if(!weeks.has(week)) weeks.set(week,[])
      day=undefined
      if(!w[2]) continue
    }
    const entry=w?.[2] || line
    const header=entry.match(/^(day\s+\d+|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i)
    if(header){
      if(/\d\s*[x×]\s*\d/i.test(entry)) {warnings.push(line);continue}
      const wd=WEEKDAY_FULL.findIndex(d=>d.toLowerCase()===header[1].toLowerCase())
      startDay(entry.slice(0,200),wd<0?null:wd)
      continue
    }
    if(!day) startDay('Workout',null)
    const current=day as ParsedDay
    if(/^(superset|tri[ -]?set|circuit)\b/i.test(entry) && !/\d\s*[x×]\s*\d/i.test(entry)){
      group='fit-block-'+(++serial)
      rounds=Number(entry.match(/(\d+)\s*rounds?/i)?.[1]??0)
      if(!/^(superset|tri[ -]?set|circuit)(?:\s+[a-z0-9])?[:\s–—()-]*(?:\d+\s*rounds?\)?)?$/i.test(entry)) warnings.push(line)
      continue
    }
    if(/^end\b|^straight sets/i.test(entry)){group=undefined;rounds=0;continue}
    if(/^no rest between (?:the )?paired exercises\.?$/i.test(entry)){
      if(!current.moves.some(m=>m.group)) warnings.push(line)
      continue
    }
    const rest=entry.match(/\brest\s*[:=-]?\s*(\d+)\s*(m\w*|s\w*)?/i)??entry.match(/(\d+)\s*(m\w*|s\w*)\s+rest\b/i)
    const pause=rest?seconds(rest[1],rest[2]??'s'):90
    if(pause>3600) throw Error('Check rest times. Use up to 3600 seconds.')
    if(rest && /^rest\b/i.test(entry) && current.moves.length){
      const allGroups=entry.match(/\b(?:after|between)\s+(?:each|every)\s+(?:completed\s+)?(superset|tri[ -]?set|circuit)s?\b/i)?.[1].toLowerCase()
      const isRequestedGroup=(m:Movement)=>{
        if(!m.group) return false
        const count=current.moves.filter(x=>x.group===m.group).length
        return allGroups==='superset' ? count===2 : allGroups?.startsWith('tri') ? count===3 : count>3
      }
      for(const m of current.moves){
        if(allGroups ? isRequestedGroup(m) && !explicitRest.has(m) : (!group || m.group===group)){
          m.rest=pause
          explicitRest.add(m)
        }
      }
      group=undefined;rounds=0;continue
    }
    const code=entry.match(/^([A-Z])\d+[.):\s-]+/i)
    if(code) group='fit-letter-'+code[1].toUpperCase()
    else if(group?.startsWith('fit-letter-')) group=undefined
    const clean=entry.slice(code?.[0].length??0).replace(/[–—]/g,'-')
    const match=clean.match(/^(.+?)\s*[:|-]?\s+(\d+)\s*(?:sets?\s*(?:of|x|×)?|x|×)\s*(\d+)(?:\s*-\s*(\d+))?\s*(seconds?|secs?|s\b|minutes?|mins?|m\b|reps?)?(.*)$/i)
      ?? (rounds && group ? clean.replace(/\s+(\d+)(?=\s*(?:reps?|sec\w*|s\b|$))/i,' '+rounds+'x$1').match(/^(.+?)\s*[:|-]?\s+(\d+)x(\d+)()\s*(seconds?|secs?|s\b|minutes?|mins?|m\b|reps?)?(.*)$/i):null)
    if(!match) {warnings.push(line);continue}
    const [,title,n,lo,hi,unit,tail]=match
    const name=title.replace(/[-:|]+$/,'').trim()
    const weight=tail.match(/(\d+(?:\.\d+)?)\s*(kg|kgs|lbs?|pounds?)\b/i)
    const load=weight?Number((Number(weight[1])*(/^k/i.test(weight[2])?1:0.45359237)).toFixed(3)):undefined
    const timed=/^[sm]/i.test(unit??'')
    const rawNotes=tail.replace(weight?.[0]??'','').replace(rest?.[0]??'','').replace(/^[\s,@|():-]+|[\s,|():-]+$/g,'')
    const notes=sideNote(rawNotes)??rawNotes
    if(/^(?:please\s+)?(?:perform|do|complete|repeat|use|rest|avoid|skip|create|make|keep|don't|never|instructions?|workout|superset|circuit|finisher)\b/i.test(name) || !name || !normalized(name) || name.includes('@') || name.length>100 || +n<1 || +n>50 || +lo<1 || +(hi||lo)<+lo || +(hi||lo)>1000 || (load??0)>1500 || (timed && hi) || notes.length>500) {warnings.push(line);continue}
    if(notes && !sideNote(notes)) warnings.push('Kept as a note: '+notes)
    const movement:Movement={name,sets:+n,rest:pause,group,notes,load,weeks:[],
      ...(timed?{durationSeconds:seconds(lo,unit)}:{repsMin:+lo,repsMax:+(hi||lo)})}
    current.moves.push(movement)
    if(rest) explicitRest.add(movement)
  }
  const days=weeks.get(1)!.filter(d=>d.moves.length)
  if(!days.length) throw Error('Include an exercise and sets × reps, like Barbell bench press 3 x 10.')
  if(duration<1 || duration>52 || days.flatMap(d=>d.moves).length>100) throw Error('Use 1–52 weeks and up to 100 exercises per week.')
  for(const [num,plan] of weeks){
    if(num===1) continue
    const actual=plan.filter(d=>d.moves.length)
    const mismatch=Error('Week '+num+' has a different layout. Import separate routines individually or repeat the same days and exercises in order.')
    if(actual.length!==days.length) throw mismatch
    actual.forEach((d,i)=>{
      if(d.moves.length!==days[i].moves.length || days[i].weekday!==d.weekday) throw mismatch
      d.moves.forEach((m,j)=>{
        const base=days[i].moves[j]
        if(normalized(m.name)!==normalized(base.name) || m.rest!==base.rest || !!m.durationSeconds!==!!base.durationSeconds || m.notes!==base.notes || (base.load!=null && m.load==null) || !!m.group!==!!base.group || (j>0 && (d.moves[j-1].group===m.group)!==(days[i].moves[j-1].group===base.group))) throw mismatch
        const {sets,repsMin,repsMax,load,durationSeconds}=m
        base.weeks.push({week:num,sets,repsMin,repsMax,load,durationSeconds})
      })
    })
  }
  return {days,duration,warnings}
}
