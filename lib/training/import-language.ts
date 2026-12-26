// Normalize common prose into the existing format. Leave uncertain lines for review.
const counts = /^(?:(?:please )?(?:perform|do|complete|repeat|use)\s+)?(\d+)\s*(?:sets?\s*(?:of|x|×)?|x|×)\s*(\d+(?:\s*-\s*\d+)?)\s*(?:reps?|repetitions?)?\s*(.*)$/i
const shared = /^(?:each|(?:per|for each|for every|for all|on each)\s+(?:exercise|movement|lift)s?)(?:\s|[.,:]|$)/i
const movement = /\b(?:fl(?:y|ys|ies|yes)|curls?|press(?:es)?|push[ -]?ups?|pull[ -]?ups?|chin[ -]?ups?|squats?|lunges?|rows?|deadlifts?|raises?|extensions?|pulldowns?|dips?|planks?|crunch(?:es)?|thrusters?|thrusts?|bridges?|swings?|sit[ -]?ups?|burpees?|step[ -]?ups?|rdls?|shrugs?|kickbacks?|pulls?|sprints?|cleans?|calf raises?|bench)$/i
const words = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ')
function numbers(s:string) {
  return s.replace(/\b[a-z]+\b/gi, word=>{
    const i=words.indexOf(word.toLowerCase())
    return i<0 ? word : String(i)
  }).replace(/(\d)\s+to\s+(?=\d)/gi,'$1-')
}
function isMove(s:string) {
  return s.length<=90 && /^[\w ()'./-]+$/.test(s) && movement.test(s)
    && !/\b(?:do|not|avoid|skip|replace|with|and|or|no|don|never|instead|perform|complete|keep|want|add|include|use|rest|workout|sets?|reps?)\b/i.test(s)
}
function expandBlock(lines:string[], warnings:string[]) {
  const out:string[]=[]
  const defaults:string[]=[]
  const pending:number[]=[]
  let pause=''
  for(const raw of lines){
    const line=raw.replace(/[–—]/g,'-').replace(/[.]$/,'').trim()
    if(/^finisher\b/i.test(line)){
      out.push('End')
      if(/^finisher:?$/i.test(line)) continue
    }
    // These exact import-control instructions do not describe a movement.
    // Order, repeats and group boundaries are checked separately.
    if(/^(?:keep all exercises in the exact order listed|do not remove repeated exercises or combine supersets)$/i.test(line)) continue
    if(/^no rest between (?:the )?paired exercises$/i.test(line)){out.push(line);continue}
    const target=numbers(line).match(counts)
    if(target){
      const dose=target[1]+'x'+target[2]
      const tail=target[3].trim()
      if(shared.test(tail)){
        defaults.push(dose)
        const rest=tail.match(/\brest\s+(\d+)(?:\s*-\s*(\d+))?\s*(seconds?|secs?|s|minutes?|mins?|m)\b/i)
        if(rest) pause=' rest '+rest[1]+rest[3]
        if(tail.replace(shared,'').trim() || rest?.[2]) warnings.push(raw)
        continue
      }
      if(!tail && pending.length && pending.at(-1)===out.length-1){
        out[pending.pop()!]+=' '+dose
        continue
      }
      const name=line.replace(/^.*?\b(?:reps?|repetitions?)\s+(?:of\s+)?/i,'')
      if(name!==line && isMove(name)){out.push(name+' '+dose);continue}
      warnings.push(raw)
      continue
    }
    const clean=line.replace(/^(?:finisher\s*:\s*|(?:please )?(?:do|perform|complete|add)\s+)/i,'')
    if(/^(?:avoid|skip|don't|do not|never|no|exclude|replace|not)\b/i.test(line)){
      warnings.push(raw)
      continue
    }
    const inline=clean.match(/^(.*?)\s+(?:for\s+)?((?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+sets?\b.*)$/i)
    const dose=inline && numbers(inline[2]).match(counts)
    const names=(dose?inline![1]:clean).replace(/^superset\s*[: ]\s*/i,'').split(/,(?:\s*and\b)?|\+|&|\band\b|\bwith\b/i).map(s=>s.trim())
    if(names.every(isMove)){
      const pair=/^superset\b/i.test(clean) && names.length===2
      if(pair) out.push('Superset')
      for(const name of names){
        if(!dose) pending.push(out.length)
        out.push(dose ? name+' '+dose[1]+'x'+dose[2]+' '+dose[3].replace(shared,'') : name)
      }
      if(pair) out.push('End')
    } else if(/^(?:please )?(?:do|perform|complete) /i.test(line) && /^.+?\s+\d+\s*[x×]\s*\d/i.test(clean)){
      out.push(clean)
    } else out.push(raw)
  }
  if(new Set(defaults).size===1){
    for(const i of pending) out[i]+=' '+defaults[0]+pause
  }else if(defaults.length) warnings.push('Conflicting shared targets: '+defaults.join(', '))
  return out
}

export function workoutLines(text:string,warnings:string[]){
  const result:string[]=[]
  let block:string[]=[]
  for(const raw of text.split(/\r?\n/)){
    const line=raw.replace(/[*_\x60]/g,'').trim().replace(/^(?:#+\s*|[-•–]\s*|\d+[.)]\s*)/,'').trim()
    if(!line || /^[-=]+$/.test(line)) continue
    if(/^(week\s+\d+|day\s+\d+|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(line)){
      result.push(...expandBlock(block,warnings),line)
      block=[]
    }else block.push(...line.split(/[.;]\s+(?=(?:perform|do|superset|finisher)\b)/i))
  }
  return result.concat(expandBlock(block,warnings))
}
