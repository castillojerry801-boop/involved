import { normalized } from './import-plan'

export function catalogSearch(name: string) {
  const expanded = name.trim().replace(/\bdb\b/gi, 'dumbbell').replace(/\bbb\b/gi, 'barbell')
    .replace(/\b(curl|squat|raise|row|lunge|deadlift|extension|plank|pullup|pushup)s$/i, '$1')
    .replace(/\bpresses$/i, 'press').replace(/\b(?:flies|flyes|flye)$/i, 'fly')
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
  const equivalent = list.filter(e=>{
    const key=normalized(e.name)
    if(query==='Hammer Curl') return /^((dumbbell)?hammercurls?)$/.test(key) && /dumbbell/i.test(e.equipment)
    if(query==='Cable Bicep Curl') return /^cable(biceps?)?curls?$/.test(key)
    if(query==='Cable Fly') return /^cable(chest)?(fly|flies|flyes?)$/.test(key)
    return normalized(catalogSearch(e.name))===normalized(query)
  })
  if(equivalent.length===1) return {match:equivalent[0],options:[]}
  const preferred=['Standing Cable Fly','Flat Cable Fly','Cable Fly - High to Low','Cable Fly Low to High']
  const rank=(row:T)=>preferred.indexOf(row.name)<0?100:preferred.indexOf(row.name)
  return {match:undefined,options:[...list].sort((a,b)=>rank(a)-rank(b)).slice(0,4)}
}
