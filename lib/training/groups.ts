type Member = { sequencingGroup?: string | null; sequencingMode?: string | null }
export function groupLabel(size: number) {
  return size === 2 ? 'Superset' : size === 3 ? 'Tri-set' : 'Circuit'
}

// Only operate on groups authored by this editor. Preserve coach sequencing metadata.
export function groupId(row?: Member) {
  return row?.sequencingGroup?.startsWith('fit-') ? row.sequencingGroup : null
}
export function cleanGroups<T extends Member>(items: T[]): T[] {
  return items.map(item => {
    const id = groupId(item)
    if (!id) return item
    const count = items.filter(i => groupId(i) === id).length
    return count < 2 ? { ...item, sequencingMode: null, sequencingGroup: null }
      : { ...item, sequencingMode: groupLabel(count).toLowerCase() }
  })
}
export function toggleLink<T extends Member>(items: T[], index: number, newId: string) {
  const left = groupId(items[index-1])
  const right = groupId(items[index])
  const split = left && left === right
  return cleanGroups(items.map((row,i) => {
    if (split) return i >= index && groupId(row) === right ? {...row, sequencingGroup:newId} : row
    if (i === index-1 || i === index || (right && groupId(row) === right)) {
      return {...row, sequencingGroup:left ?? right ?? newId}
    }
    return row
  }))
}
type SessionRow = Member & {id:string; sets:{setNumber:number; completed:boolean}[]}
export function nextInGroup<T extends SessionRow>(items:T[], current:T) {
  const members = items.filter(row => groupId(row) === groupId(current))
  if (!groupId(current) || members.length < 2) return null
  const open = members.flatMap(row => row.sets.filter(s=>!s.completed).map(s=>({row, round:s.setNumber})))
  open.sort((a,b)=>a.round-b.round)
  const next = open[0]
  return { next, rest: !!next && !members.some(row=>row.sets.some(s=>s.setNumber===next.round && s.completed)) }
}
