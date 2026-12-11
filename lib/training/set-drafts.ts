export type Field = 'weight' | 'reps'
export type Draft = Record<Field, string> & { manual?: Partial<Record<Field, boolean>> }
type Row = {
  id: string
  completed: boolean
  setType: string
  targetWeightKg: number | null
  targetReps: number | null
  targetRepsMin: number | null
  targetRepsMax: number | null
  actualWeightKg: number | null
  actualReps: number | null
}
export function initialDraft(row: Row, display: (kg: number) => string, previous?: Pick<Row,'actualWeightKg'|'actualReps'>): Draft {
  const kg = row.actualWeightKg ?? (row.completed ? null : row.targetWeightKg ?? previous?.actualWeightKg)
  const reps = row.actualReps ?? (row.completed ? null : row.targetReps ?? row.targetRepsMin ?? previous?.actualReps)
  return { weight: kg == null ? '' : display(Number(kg)), reps: String(reps ?? '') }
}

// Stop at an explicit override so an earlier edit cannot change the block following it.
export function fillFollowing(rows: Row[], drafts: Draft[], index: number, field: Field, increment = 0) {
  const source = rows[index]
  const value = drafts[index][field]
  const updates: Record<string, Draft> = {}
  if (source.completed || !(Number(value) > 0) || !Number.isFinite(Number(value))) return updates
  for (let i = index + 1; i < rows.length; i++) {
    const row = rows[i]
    if (row.completed || row.setType !== source.setType || drafts[i].manual?.[field]) break
    if (field === 'weight') {
      if (row.actualWeightKg != null || (row.targetWeightKg != null &&
          (increment > 0 || Number(row.targetWeightKg) !== Number(source.targetWeightKg)))) break
    } else if (row.actualReps != null || (row.targetReps ?? row.targetRepsMin) !== (source.targetReps ?? source.targetRepsMin)
      || row.targetRepsMax !== source.targetRepsMax) break
    const next = field === 'weight' && increment > 0
      ? String(Math.round((Number(value) + increment * (i - index)) * 100) / 100) : value
    if (next !== drafts[i][field]) updates[row.id] = { ...drafts[i], [field]: next }
  }
  return updates
}
