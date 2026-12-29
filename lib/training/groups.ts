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

// Manual plans can add a partner immediately after an existing exercise or
// the last member of its group. Keep all other exercises in their original order.
export function addGroupedExercise<T extends Member>(items: T[], index: number, exercise: T, newId: string): T[] {
  if (index < 0 || index >= items.length) return [...items, exercise]
  const existing = groupId(items[index])
  let end = index
  if (existing) while (end + 1 < items.length && groupId(items[end + 1]) === existing) end++
  const next = [...items.slice(0, end + 1), exercise, ...items.slice(end + 1)]
  return toggleLink(next, end + 1, newId)
}

// A group is ordered inside one workout/template only. Reject malformed IDs,
// singletons, non-contiguous groups, and ambiguous ordering at the write boundary.
export function validWorkoutGroups(items: ReadonlyArray<{ sequencingGroup?: unknown; order?: number; sortOrder?: number }>): boolean {
  if (!Array.isArray(items) || items.some(row => !row || typeof row !== 'object')) return false
  if (!items.some(row => row.sequencingGroup != null)) return true
  const ordered = items.map((row, index) => ({ id: row.sequencingGroup, order: row.order ?? row.sortOrder ?? index }))
  if (ordered.some(row => !Number.isSafeInteger(row.order) || row.order < 0 ||
    (row.id != null && (typeof row.id !== 'string' || !/^fit-[a-z0-9][a-z0-9-]{0,35}$/i.test(row.id))))) return false
  if (new Set(ordered.map(row => row.order)).size !== ordered.length) return false
  ordered.sort((a, b) => a.order - b.order)
  const positions = new Map<unknown, number[]>()
  ordered.forEach((row, index) => { if (row.id != null) positions.set(row.id, [...(positions.get(row.id) ?? []), index]) })
  return [...positions.values()].every(indices => indices.length >= 2 && indices.at(-1)! - indices[0] + 1 === indices.length)
}
