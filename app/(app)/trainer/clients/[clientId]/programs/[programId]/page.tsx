'use client'

import { use, useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import { ArrowLeft, ChevronDown, ChevronUp, Pencil, Check, X, Plus, Minus, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

// ─── Types ────────────────────────────────────────────────────────────────────

interface ProgramSet {
  id:                     string
  setNumber:              number
  setType:                string
  targetRepsMin:          number | null
  targetRepsMax:          number | null
  targetWeightKg:         string | null
  targetDurationSeconds:  number | null
  targetDistanceM:        string | null
  targetRir:              number | null
  restSeconds:            number | null
  notes:                  string | null
}

interface ProgramExercise {
  id:           string
  exerciseId:   string
  exerciseName: string | null
  sortOrder:    number
  trackingType: string
  notes:        string | null
  restSeconds:  number | null
  sets:         ProgramSet[]
}

interface ProgramDay {
  id:        string
  name:      string
  focus:     string | null
  sortOrder: number
  exercises: ProgramExercise[]
}

interface TrainerProgram {
  id:          string
  name:        string
  description: string | null
  days:        ProgramDay[]
}

// ─── Editable set row ─────────────────────────────────────────────────────────

interface EditableSet {
  setNumber:    number
  repsMin:      string
  repsMax:      string
  weightKg:     string
  durationSecs: string
  restSecs:     string
}

function setToEditable(s: ProgramSet): EditableSet {
  return {
    setNumber:    s.setNumber,
    repsMin:      s.targetRepsMin != null    ? String(s.targetRepsMin)       : '',
    repsMax:      s.targetRepsMax != null    ? String(s.targetRepsMax)       : '',
    weightKg:     s.targetWeightKg != null   ? String(s.targetWeightKg)      : '',
    durationSecs: s.targetDurationSeconds != null ? String(s.targetDurationSeconds) : '',
    restSecs:     s.restSeconds != null      ? String(s.restSeconds)         : '',
  }
}

function editableToSetInput(e: EditableSet) {
  return {
    setNumber:              e.setNumber,
    targetRepsMin:          e.repsMin      !== '' ? parseInt(e.repsMin)      : null,
    targetRepsMax:          e.repsMax      !== '' ? parseInt(e.repsMax)      : null,
    targetWeightKg:         e.weightKg     !== '' ? parseFloat(e.weightKg)   : null,
    targetDurationSeconds:  e.durationSecs !== '' ? parseInt(e.durationSecs) : null,
    restSeconds:            e.restSecs     !== '' ? parseInt(e.restSecs)     : null,
  }
}

function formatSetPreview(s: ProgramSet): string {
  const parts: string[] = []
  if (s.targetRepsMin != null || s.targetRepsMax != null) {
    const lo = s.targetRepsMin ?? s.targetRepsMax
    const hi = s.targetRepsMax ?? s.targetRepsMin
    parts.push(lo === hi ? `${lo} reps` : `${lo}–${hi} reps`)
  }
  if (s.targetDurationSeconds != null) parts.push(`${s.targetDurationSeconds}s`)
  if (s.targetDistanceM != null)       parts.push(`${s.targetDistanceM}m`)
  if (s.targetWeightKg != null)        parts.push(`${s.targetWeightKg} kg`)
  if (s.restSeconds != null)           parts.push(`${s.restSeconds}s rest`)
  return parts.join(' · ') || '—'
}

// ─── Exercise editor card ─────────────────────────────────────────────────────

function ExerciseCard({
  ex, clientId, programId, onSaved,
}: {
  ex:        ProgramExercise
  clientId:  string
  programId: string
  onSaved:   (updated: ProgramExercise) => void
}) {
  const [editing, setEditing]   = useState(false)
  const [sets, setSets]         = useState<EditableSet[]>(ex.sets.map(setToEditable))
  const [saving, setSaving]     = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const displayName = ex.exerciseName || `Exercise #${ex.exerciseId}`

  function addSet() {
    setSets(prev => [
      ...prev,
      { setNumber: prev.length + 1, repsMin: '', repsMax: '', weightKg: '', durationSecs: '', restSecs: '' },
    ])
  }

  function removeSet() {
    setSets(prev => prev.length > 1 ? prev.slice(0, -1) : prev)
  }

  function updateField(i: number, field: keyof EditableSet, value: string) {
    setSets(prev => prev.map((s, idx) => idx === i ? { ...s, [field]: value } : s))
  }

  async function handleSave() {
    setSaving(true)
    setSaveError(null)
    const payload = sets.map((s, i) => ({ ...editableToSetInput(s), setNumber: i + 1 }))
    const r = await fetch(
      `/api/trainer/clients/${clientId}/programs/${programId}/exercises/${ex.id}/sets`,
      { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sets: payload }) }
    )
    const d = await r.json() as { exercise?: ProgramExercise; error?: string }
    if (!r.ok) { setSaveError(d.error ?? 'Save failed.'); setSaving(false); return }
    setSaving(false)
    setEditing(false)
    if (d.exercise) onSaved(d.exercise)
  }

  function handleCancel() {
    setSets(ex.sets.map(setToEditable))
    setSaveError(null)
    setEditing(false)
  }

  return (
    <div className="px-4 py-3">
      <div className="flex items-start justify-between mb-2">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
            {displayName}
          </p>
          {ex.notes && <p className="text-xs text-zinc-400 mt-0.5">{ex.notes}</p>}
        </div>
        {!editing ? (
          <button
            onClick={() => setEditing(true)}
            className="ml-3 shrink-0 flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-500 hover:text-emerald-600 hover:border-emerald-300 dark:hover:border-emerald-700 transition-colors"
          >
            <Pencil className="size-3" /> Edit sets
          </button>
        ) : (
          <div className="ml-3 shrink-0 flex gap-1.5">
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-2.5 py-1 text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 transition-colors"
            >
              {saving ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
              Save
            </button>
            <button
              onClick={handleCancel}
              disabled={saving}
              className="flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-400 hover:text-zinc-600 transition-colors"
            >
              <X className="size-3" /> Cancel
            </button>
          </div>
        )}
      </div>

      {!editing ? (
        /* Read-only set list */
        <div className="space-y-0.5">
          {ex.sets.map(s => (
            <div key={s.id} className="flex gap-3 text-xs text-zinc-500">
              <span className="text-zinc-400 w-5 shrink-0">#{s.setNumber}</span>
              <span>{formatSetPreview(s)}</span>
            </div>
          ))}
        </div>
      ) : (
        /* Edit mode */
        <div className="space-y-2 mt-1">
          {sets.map((s, i) => (
            <div key={i} className="grid grid-cols-[1.5rem_1fr_1fr_1fr_1fr_1fr] gap-1.5 items-center">
              <span className="text-xs text-zinc-400 text-center">#{i + 1}</span>
              <input
                type="number" placeholder="Min reps" value={s.repsMin}
                onChange={e => updateField(i, 'repsMin', e.target.value)}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1 text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-emerald-400"
              />
              <input
                type="number" placeholder="Max reps" value={s.repsMax}
                onChange={e => updateField(i, 'repsMax', e.target.value)}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1 text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-emerald-400"
              />
              <input
                type="number" placeholder="kg" value={s.weightKg}
                onChange={e => updateField(i, 'weightKg', e.target.value)}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1 text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-emerald-400"
              />
              <input
                type="number" placeholder="sec" value={s.durationSecs}
                onChange={e => updateField(i, 'durationSecs', e.target.value)}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1 text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-emerald-400"
              />
              <input
                type="number" placeholder="rest" value={s.restSecs}
                onChange={e => updateField(i, 'restSecs', e.target.value)}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1 text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-emerald-400"
              />
            </div>
          ))}

          {/* Input labels */}
          <div className="grid grid-cols-[1.5rem_1fr_1fr_1fr_1fr_1fr] gap-1.5 text-[10px] text-zinc-400 px-0">
            <span />
            <span className="text-center">Min rep</span>
            <span className="text-center">Max rep</span>
            <span className="text-center">Weight</span>
            <span className="text-center">Duration</span>
            <span className="text-center">Rest</span>
          </div>

          {/* Add / remove set */}
          <div className="flex gap-2 pt-1">
            <button
              onClick={addSet}
              className="flex items-center gap-1 text-xs text-zinc-400 hover:text-emerald-600 transition-colors"
            >
              <Plus className="size-3.5" /> Add set
            </button>
            {sets.length > 1 && (
              <button
                onClick={removeSet}
                className="flex items-center gap-1 text-xs text-zinc-400 hover:text-red-500 transition-colors"
              >
                <Minus className="size-3.5" /> Remove last
              </button>
            )}
          </div>

          {saveError && (
            <p className="text-xs text-red-500 mt-1">{saveError}</p>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function TrainerClientProgramPage({
  params,
}: {
  params: Promise<{ clientId: string; programId: string }>
}) {
  const { clientId, programId } = use(params)

  const [program, setProgram]     = useState<TrainerProgram | null>(null)
  const [clientName, setClientName] = useState<string | null>(null)
  const [loading, setLoading]     = useState(true)
  const [error, setError]         = useState<string | null>(null)
  const [expanded, setExpanded]   = useState<Record<string, boolean>>({})

  const load = useCallback(async () => {
    setLoading(true)
    const r = await fetch(`/api/trainer/clients/${clientId}/programs/${programId}`)
    if (!r.ok) {
      const d = await r.json() as { error?: string }
      setError(d.error ?? 'Failed to load program.')
      setLoading(false)
      return
    }
    const d = await r.json() as { program: TrainerProgram; clientName: string | null }
    setProgram(d.program)
    setClientName(d.clientName)
    const init: Record<string, boolean> = {}
    d.program.days.forEach(day => { init[day.id] = true })
    setExpanded(init)
    setLoading(false)
  }, [clientId, programId])

  useEffect(() => { void load() }, [load])

  function handleExerciseSaved(dayId: string, updatedEx: ProgramExercise) {
    setProgram(prev => {
      if (!prev) return prev
      return {
        ...prev,
        days: prev.days.map(d =>
          d.id !== dayId ? d : {
            ...d,
            exercises: d.exercises.map(e => e.id === updatedEx.id ? { ...e, ...updatedEx } : e),
          }
        ),
      }
    })
  }

  if (loading) return (
    <div className="flex justify-center py-20">
      <Loader2 className="size-6 animate-spin text-zinc-400" />
    </div>
  )
  if (error || !program) return (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center">
      <p className="text-sm text-zinc-500">{error ?? 'Program not found.'}</p>
      <Link href={`/trainer/clients/${clientId}`} className="mt-4 inline-block text-xs text-emerald-600 hover:underline">
        ← Back to client
      </Link>
    </div>
  )

  const scopeLabel = clientName ? `Editing ${clientName}'s copy` : "Editing client's copy"

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 md:px-8">

      {/* Header */}
      <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-400 bg-zinc-900/80 backdrop-blur-sm px-5 py-4">
        <Link
          href={`/trainer/clients/${clientId}`}
          className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"
        >
          <ArrowLeft className="size-4 text-white" />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-black text-white truncate">{program.name}</h1>
          <div className="flex items-center gap-2 mt-1">
            <span className="rounded-full border border-amber-400/60 bg-amber-400/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
              {scopeLabel}
            </span>
          </div>
          {program.description && (
            <p className="text-sm text-zinc-300 mt-1.5 line-clamp-2">{program.description}</p>
          )}
        </div>
      </div>

      {/* Column labels for edit mode reference */}
      <p className="text-xs text-zinc-400 mb-4">
        Click <strong className="text-zinc-500">Edit sets</strong> on any exercise to adjust reps, weight, duration, or rest for this client.
      </p>

      {/* Days */}
      <div className="space-y-4">
        {program.days.map(day => (
          <div key={day.id} className="rounded-2xl border border-zinc-100 dark:border-zinc-800 overflow-hidden">
            <button
              onClick={() => setExpanded(prev => ({ ...prev, [day.id]: !prev[day.id] }))}
              className="flex w-full items-center justify-between px-4 py-3 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors"
            >
              <div className="text-left">
                <span className="font-semibold text-sm text-zinc-900 dark:text-white">{day.name}</span>
                {day.focus && (
                  <span className="ml-2 text-xs text-zinc-400">{day.focus}</span>
                )}
              </div>
              <div className={cn('flex items-center gap-2 text-xs text-zinc-400')}>
                <span>{day.exercises.length} exercise{day.exercises.length !== 1 ? 's' : ''}</span>
                {expanded[day.id] ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
              </div>
            </button>

            {expanded[day.id] && (
              <div className="divide-y divide-zinc-50 dark:divide-zinc-800">
                {day.exercises.length === 0 && (
                  <p className="px-4 py-3 text-sm text-zinc-400">No exercises.</p>
                )}
                {day.exercises.map(ex => (
                  <ExerciseCard
                    key={ex.id}
                    ex={ex}
                    clientId={clientId}
                    programId={programId}
                    onSaved={updated => handleExerciseSaved(day.id, updated)}
                  />
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
