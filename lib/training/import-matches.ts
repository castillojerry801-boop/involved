import { exerciseAlias } from '@/lib/exercises/workout-aliases'
import { normalized } from './import-plan'

export function catalogSearch(name: string) {
  const alias = exerciseAlias(name)
  if(alias) return alias
  const expanded = name.trim().replace(/\bdb\b/gi, 'dumbbell').replace(/\bbb\b/gi, 'barbell')
    .replace(/\b(curl|squat|raise|row|lunge|deadlift|extension|plank|pullup|pushup)s$/i, '$1')
    .replace(/\bpresses$/i, 'press').replace(/\b(?:flies|flyes|flye)$/i, 'fly')
    .replace(/\b(?:dumbell|dumbelll|dumb bell)\b/gi,'Dumbbell')
    .replace(/\b(?:pallof|palof|palloff) press$/i,'Pallof Press')
    .replace(/^rdls?$/i,'Romanian Deadlift')
    .replace(/\b(?:flys)$/i,'Fly')
  const key = normalized(expanded)
  if (/^(dumbbell)?hammercurl$/.test(key)) return 'Hammer Curl'
  if (/^cable(biceps?)?curl$/.test(key)) return 'Cable Bicep Curl'
  if (/^cable(chest)?fly$/.test(key)) return 'Cable Fly'
  return expanded
}

type Entry = { name:string; equipment:string }
export function catalogMatches<T extends Entry>(name:string, list:T[]) {
  const query = catalogSearch(name)
  const exact = list.filter(e=>normalized(e.name)===normalized(name))
  if(exact.length===1) return {match:exact[0], options:[]}
  // A generic isolation curl maps to the catalog's standard concentration
  // curl. Never auto-select a cable, hammer or other variant.
  if(query==='Concentration Curl'){
    const standard=list.filter(e=>normalized(e.name)==='concentrationcurl' && /dumbbell/i.test(e.equipment))
    if(standard.length===1) return {match:standard[0],options:[]}
    const dumbbell=list.filter(e=>normalized(e.name)==='dumbbellconcentrationcurl' && /dumbbell/i.test(e.equipment))
    if(standard.length===0 && dumbbell.length===1) return {match:dumbbell[0],options:[]}
  }
  const equivalent = list.filter(e=>{
    const key=normalized(e.name)
    if(query==='Concentration Curl') return /^(?:dumbbell)?concentrationcurls?$/.test(key) && /dumbbell/i.test(e.equipment)
    if(query==='Hammer Curl') return /^((dumbbell)?hammercurls?)$/.test(key) && /dumbbell/i.test(e.equipment)
    if(query==='Cable Bicep Curl') return /^cable(biceps?)?curls?$/.test(key)
    if(query==='Cable Fly') return /^cable(chest)?(fly|flies|flyes?)$/.test(key)
    return normalized(catalogSearch(e.name))===normalized(query)
  })
  if(equivalent.length===1) return {match:equivalent[0],options:[]}
  const tokens=query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  const relevant=list.filter(row=>{
    const key=normalized(catalogSearch(row.name))
    return tokens.length>0 && tokens.every(t=>key.includes(t))
  })
  const preferred=['Standing Cable Fly','Flat Cable Fly','Cable Fly - High to Low','Cable Fly Low to High']
  const rank=(row:T)=>preferred.indexOf(row.name)<0?100:preferred.indexOf(row.name)
  return {match:undefined,options:(equivalent.length?equivalent:relevant).sort((a,b)=>rank(a)-rank(b)).slice(0,4)}
}
