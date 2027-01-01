'use client'

import { useState, useRef, useEffect, type MutableRefObject } from 'react'
import { commitDraftCount, resizeSets } from '@/lib/training/numeric-input-draft'
import Image from 'next/image'
import Link from 'next/link'
import { useWeightUnit } from '@/lib/hooks/use-weight-unit'
import { Plus, Trash2, Search, GripVertical, ChevronDown, ChevronUp, Loader2, Check, ChevronsRight } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { cn } from '@/lib/utils'

// ─── Shared types ─────────────────────────────────────────────────────────────

export interface ExerciseResult {
  id:        string
  name:      string
  bodyPart:  string
  equipment: string
  target:    string
  thumbnailMediaId?: string | null
}

export interface SetDraft {
  setNumber:      number
  targetRepsMin?: number
  targetRepsMax?: number
  targetWeightKg?: number
  restSeconds?:   number
}

export interface ExerciseDraft {
  id:           string
  exerciseId:   string
  exerciseName: string
  sortOrder:    number
  trackingType: string
  restSeconds?: number
  notes?:       string
  sets:         SetDraft[]
  expanded:     boolean
}

export interface DayDraft {
  id:        string
  name:      string
  exercises: ExerciseDraft[]
  expanded:  boolean
}

export interface SaveProgramBody {
  name:             string
  description?:     string
  level?:           string
  durationWeeks?:   number
  sessionsPerWeek?: number
  days: Array<{
    name:      string
    sortOrder: number
    exercises: Array<{
      exerciseId:   string
      sortOrder:    number
      trackingType: string
      restSeconds?: number
      notes?:       string
      sets:         Array<{
        setNumber:      number
        targetRepsMin?: number
        targetRepsMax?: number
        targetWeightKg?: number
        restSeconds?:   number
      }>
    }>
  }>
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const LBS_PER_KG = 2.20462

let _uid = 0
export function uid() { return `local_${++_uid}` }

export function kgToDisplay(kg: number | undefined | null, unit: 'kg' | 'lbs'): string {
  if (kg === undefined || kg === null) return ''
  return unit === 'lbs' ? String(Math.round(kg * LBS_PER_KG * 10) / 10) : String(kg)
}

export function inputToKg(val: string, unit: 'kg' | 'lbs'): number | undefined {
  if (!val) return undefined
  const n = Number(val)
  if (isNaN(n)) return undefined
  return unit === 'lbs' ? Math.round((n / LBS_PER_KG) * 100) / 100 : n
}

export function buildSets(
  numSets: number,
  repsMin: number,
  repsMax: number,
  weightKg: number | undefined,
  restSec: number,
  progressive: boolean,
  endWeightKg: number | undefined,
): SetDraft[] {
  return Array.from({ length: numSets }, (_, i) => {
    let w = weightKg
    if (progressive && weightKg !== undefined && endWeightKg !== undefined && numSets > 1) {
      const raw = weightKg + ((endWeightKg - weightKg) * i) / (numSets - 1)
      w = Math.round(raw * 100) / 100
    }
    return { setNumber: i + 1, targetRepsMin: repsMin, targetRepsMax: repsMax, targetWeightKg: w, restSeconds: restSec }
  })
}

function inferTrackingType(ex: ExerciseResult): string {
  if (ex.bodyPart?.toLowerCase() === 'cardio') return 'cardio'
  if (ex.equipment?.toLowerCase().includes('body weight')) return 'bodyweight'
  return 'strength'
}

export function defaultExercise(result: ExerciseResult, sortOrder: number): ExerciseDraft {
  return {
    id:           uid(),
    exerciseId:   result.id,
    exerciseName: result.name,
    sortOrder,
    trackingType: inferTrackingType(result),
    sets:         buildSets(3, 8, 12, undefined, 90, false, undefined),
    expanded:     true,
  }
}

// ─── ExerciseCard ─────────────────────────────────────────────────────────────

function ExerciseCard({
  ex,
  unit,
  onChange,
  onRemove,
  numSetsDraftRef,
  repsMinDraftRef,
  repsMaxDraftRef,
}: {
  ex: ExerciseDraft
  unit: 'kg' | 'lbs'
  onChange: (patch: Partial<ExerciseDraft>) => void
  onRemove: () => void
  numSetsDraftRef?: MutableRefObject<string | null>
  repsMinDraftRef?: MutableRefObject<string | null>
  repsMaxDraftRef?: MutableRefObject<string | null>
}) {
  const [numSets, setNumSets]         = useState(Math.max(ex.sets.length, 1))
  const [repsMin, setRepsMin]         = useState(ex.sets[0]?.targetRepsMin ?? 8)
  const [repsMax, setRepsMax]         = useState(ex.sets[0]?.targetRepsMax ?? 12)
  const [numSetsDraft, setNumSetsDraft]   = useState<string | null>(null)
  const [repsMinDraft, setRepsMinDraft]   = useState<string | null>(null)
  const [repsMaxDraft, setRepsMaxDraft]   = useState<string | null>(null)
  const [weightKg, setWeightKg]       = useState<number | undefined>(ex.sets[0]?.targetWeightKg)
  const [restSec, setRestSec]         = useState(ex.sets[0]?.restSeconds ?? 90)
  const [progressive, setProgressive] = useState(false)
  const [endWeightKg, setEndWeightKg] = useState<number | undefined>()
  const [advanced, setAdvanced]       = useState(false)

  function push(patch: {
    n?: number; rMin?: number; rMax?: number
    wKg?: number | undefined; rest?: number
    prog?: boolean; eKg?: number | undefined
  }) {
    const n    = patch.n    !== undefined ? patch.n    : numSets
    const rMin = patch.rMin !== undefined ? patch.rMin : repsMin
    const rMax = patch.rMax !== undefined ? patch.rMax : repsMax
    const wKg  = 'wKg' in patch ? patch.wKg : weightKg
    const rest = patch.rest !== undefined ? patch.rest : restSec
    const prog = patch.prog !== undefined ? patch.prog : progressive
    const eKg  = 'eKg' in patch ? patch.eKg : endWeightKg

    // Count-only change: preserve existing individual set prescriptions.
    const countOnly = 'n' in patch && !('rMin' in patch) && !('rMax' in patch) &&
      !('wKg' in patch) && patch.rest === undefined && patch.prog === undefined && !('eKg' in patch)
    if (countOnly) {
      onChange({ sets: resizeSets(ex.sets, n, () => ({
        targetRepsMin: repsMin, targetRepsMax: repsMax,
        targetWeightKg: weightKg, restSeconds: restSec,
      })) })
      return
    }
    onChange({ sets: buildSets(n, rMin, rMax, wKg, rest, prog, eKg) })
  }

  function removeSetAt(i: number) {
    const sets = ex.sets.filter((_, idx) => idx !== i).map((s, idx) => ({ ...s, setNumber: idx + 1 }))
    onChange({ sets })
    setNumSets(sets.length)
  }

  return (
    <div className="rounded-xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/60">
        <GripVertical className="size-4 text-zinc-300 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{ex.exerciseName}</p>
        </div>
        <button
          onClick={() => onChange({ expanded: !ex.expanded })}
          className="shrink-0 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
        >
          {ex.expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>
        <button onClick={onRemove} className="shrink-0 text-zinc-300 hover:text-red-500 transition-colors">
          <Trash2 className="size-4" />
        </button>
      </div>

      {ex.expanded && (
        <div className="p-3 space-y-3">
          <div className="grid grid-cols-4 gap-2">
            <div>
              <label className="text-[10px] font-semibold text-zinc-400 uppercase block mb-1">Sets</label>
              <input
                type="number"
                min={1}
                value={numSetsDraft ?? String(numSets)}
                onChange={e => {
                  if (numSetsDraftRef) numSetsDraftRef.current = e.target.value
                  setNumSetsDraft(e.target.value)
                }}
                onBlur={() => {
                  const committed = commitDraftCount(numSetsDraft, numSets, 1, 20)
                  if (committed !== numSets) { setNumSets(committed); push({ n: committed }) }
                  if (numSetsDraftRef) numSetsDraftRef.current = null
                  setNumSetsDraft(null)
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    const committed = commitDraftCount(numSetsDraft, numSets, 1, 20)
                    if (committed !== numSets) { setNumSets(committed); push({ n: committed }) }
                    if (numSetsDraftRef) numSetsDraftRef.current = null
                    setNumSetsDraft(null)
                    e.currentTarget.blur()
                  }
                }}
                onFocus={e => e.currentTarget.select()}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-2 text-sm text-zinc-900 dark:text-white text-center focus:outline-none focus:border-zinc-400"
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold text-zinc-400 uppercase block mb-1">Reps</label>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  value={repsMinDraft ?? String(repsMin)}
                  onChange={e => {
                    if (repsMinDraftRef) repsMinDraftRef.current = e.target.value
                    setRepsMinDraft(e.target.value)
                  }}
                  onBlur={() => {
                    const committed = commitDraftCount(repsMinDraft, repsMin, 1, repsMax)
                    if (committed !== repsMin) { setRepsMin(committed); push({ rMin: committed }) }
                    if (repsMinDraftRef) repsMinDraftRef.current = null
                    setRepsMinDraft(null)
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      const committed = commitDraftCount(repsMinDraft, repsMin, 1, repsMax)
                      if (committed !== repsMin) { setRepsMin(committed); push({ rMin: committed }) }
                      if (repsMinDraftRef) repsMinDraftRef.current = null
                      setRepsMinDraft(null)
                      e.currentTarget.blur()
                    }
                  }}
                  onFocus={e => e.currentTarget.select()}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-1 py-2 text-sm text-zinc-900 dark:text-white text-center focus:outline-none focus:border-zinc-400"
                />
                <span className="text-zinc-300 text-xs shrink-0">–</span>
                <input
                  type="number"
                  min={1}
                  value={repsMaxDraft ?? String(repsMax)}
                  onChange={e => {
                    if (repsMaxDraftRef) repsMaxDraftRef.current = e.target.value
                    setRepsMaxDraft(e.target.value)
                  }}
                  onBlur={() => {
                    const committed = commitDraftCount(repsMaxDraft, repsMax, repsMin, 999)
                    if (committed !== repsMax) { setRepsMax(committed); push({ rMax: committed }) }
                    if (repsMaxDraftRef) repsMaxDraftRef.current = null
                    setRepsMaxDraft(null)
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      const committed = commitDraftCount(repsMaxDraft, repsMax, repsMin, 999)
                      if (committed !== repsMax) { setRepsMax(committed); push({ rMax: committed }) }
                      if (repsMaxDraftRef) repsMaxDraftRef.current = null
                      setRepsMaxDraft(null)
                      e.currentTarget.blur()
                    }
                  }}
                  onFocus={e => e.currentTarget.select()}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-1 py-2 text-sm text-zinc-900 dark:text-white text-center focus:outline-none focus:border-zinc-400"
                />
              </div>
            </div>
            <div>
              <label className="text-[10px] font-semibold text-zinc-400 uppercase block mb-1">Wt ({unit})</label>
              <input
                type="number"
                placeholder={unit}
                value={kgToDisplay(weightKg, unit)}
                onChange={e => {
                  const kg = inputToKg(e.target.value, unit)
                  setWeightKg(kg)
                  push({ wKg: kg })
                }}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-2 text-sm text-zinc-900 dark:text-white text-center focus:outline-none focus:border-zinc-400"
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold text-zinc-400 uppercase block mb-1">Rest (s)</label>
              <input
                type="number"
                value={restSec}
                onChange={e => {
                  const v = Number(e.target.value) || 60
                  setRestSec(v)
                  push({ rest: v })
                }}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-2 text-sm text-zinc-900 dark:text-white text-center focus:outline-none focus:border-zinc-400"
              />
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={() => {
                const p = !progressive
                setProgressive(p)
                push({ prog: p })
              }}
              className={cn(
                'flex items-center gap-2 text-xs font-semibold transition-colors',
                progressive ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300'
              )}
            >
              <div className={cn(
                'flex size-4 items-center justify-center rounded border transition-colors',
                progressive ? 'bg-emerald-500 border-emerald-500' : 'border-zinc-300 dark:border-zinc-600'
              )}>
                {progressive && <Check className="size-3 text-white" />}
              </div>
              Progressive loading
            </button>

            {progressive && (
              <div className="mt-2.5 flex items-end gap-2">
                <div className="flex-1">
                  <label className="text-[10px] font-semibold text-zinc-400 uppercase block mb-1">Start ({unit})</label>
                  <input
                    type="number"
                    placeholder={unit}
                    value={kgToDisplay(weightKg, unit)}
                    onChange={e => {
                      const kg = inputToKg(e.target.value, unit)
                      setWeightKg(kg)
                      push({ wKg: kg })
                    }}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-2 text-sm text-zinc-900 dark:text-white text-center focus:outline-none focus:border-zinc-400"
                  />
                </div>
                <div className="flex items-center pb-2.5">
                  <ChevronsRight className="size-4 text-zinc-300" />
                </div>
                <div className="flex-1">
                  <label className="text-[10px] font-semibold text-zinc-400 uppercase block mb-1">End ({unit})</label>
                  <input
                    type="number"
                    placeholder={unit}
                    value={kgToDisplay(endWeightKg, unit)}
                    onChange={e => {
                      const kg = inputToKg(e.target.value, unit)
                      setEndWeightKg(kg)
                      push({ eKg: kg })
                    }}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-2 text-sm text-zinc-900 dark:text-white text-center focus:outline-none focus:border-zinc-400"
                  />
                </div>
              </div>
            )}
          </div>

          {ex.sets.length > 0 && (
            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800/50 px-3 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between mb-1">
                <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wide">Sets</p>
                <button
                  type="button"
                  onClick={() => setAdvanced(a => !a)}
                  className={cn(
                    'text-[10px] font-semibold uppercase tracking-wide transition-colors',
                    advanced ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300'
                  )}
                >
                  {advanced ? 'Simple' : 'Advanced'}
                </button>
              </div>

              {advanced ? (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-[20px_1fr_1fr_1fr_20px] gap-1.5 text-[10px] font-semibold uppercase text-zinc-400">
                    <span className="text-center">#</span>
                    <span className="text-center">Reps</span>
                    <span className="text-center">Wt ({unit})</span>
                    <span className="text-center">Rest</span>
                    <span />
                  </div>
                  {ex.sets.map((s, i) => (
                    <div key={i} className="grid grid-cols-[20px_1fr_1fr_1fr_20px] gap-1.5 items-center">
                      <span className="text-center text-xs font-semibold text-zinc-400">{s.setNumber}</span>
                      <div className="flex items-center gap-0.5">
                        <input
                          type="number"
                          value={s.targetRepsMin ?? ''}
                          onChange={e => {
                            const sets = ex.sets.map((s2, idx) => idx === i ? { ...s2, targetRepsMin: e.target.value ? Number(e.target.value) : undefined } : s2)
                            onChange({ sets })
                          }}
                          className="w-full rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1 py-1.5 text-xs text-zinc-900 dark:text-white text-center focus:outline-none"
                        />
                        <span className="text-zinc-300 text-[10px] shrink-0">–</span>
                        <input
                          type="number"
                          value={s.targetRepsMax ?? ''}
                          onChange={e => {
                            const sets = ex.sets.map((s2, idx) => idx === i ? { ...s2, targetRepsMax: e.target.value ? Number(e.target.value) : undefined } : s2)
                            onChange({ sets })
                          }}
                          className="w-full rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1 py-1.5 text-xs text-zinc-900 dark:text-white text-center focus:outline-none"
                        />
                      </div>
                      <input
                        type="number"
                        placeholder={unit}
                        value={kgToDisplay(s.targetWeightKg, unit)}
                        onChange={e => {
                          const sets = ex.sets.map((s2, idx) => idx === i ? { ...s2, targetWeightKg: inputToKg(e.target.value, unit) } : s2)
                          onChange({ sets })
                        }}
                        className="w-full rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1 py-1.5 text-xs text-zinc-900 dark:text-white text-center focus:outline-none"
                      />
                      <input
                        type="number"
                        value={s.restSeconds ?? ''}
                        onChange={e => {
                          const sets = ex.sets.map((s2, idx) => idx === i ? { ...s2, restSeconds: e.target.value ? Number(e.target.value) : undefined } : s2)
                          onChange({ sets })
                        }}
                        className="w-full rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1 py-1.5 text-xs text-zinc-900 dark:text-white text-center focus:outline-none"
                      />
                      <button
                        onClick={() => removeSetAt(i)}
                        className="flex items-center justify-center text-zinc-300 hover:text-red-400 transition-colors"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    </div>
                  ))}
                  <button
                    onClick={() => {
                      const last = ex.sets[ex.sets.length - 1]
                      const newSet: SetDraft = { setNumber: ex.sets.length + 1, targetRepsMin: last?.targetRepsMin, targetRepsMax: last?.targetRepsMax, targetWeightKg: last?.targetWeightKg, restSeconds: last?.restSeconds }
                      onChange({ sets: [...ex.sets, newSet] })
                      setNumSets(ex.sets.length + 1)
                    }}
                    className="flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors"
                  >
                    <Plus className="size-3" /> Add set
                  </button>
                </div>
              ) : (
                ex.sets.map((s, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs">
                    <span className="w-4 text-center font-semibold text-zinc-400 shrink-0">{s.setNumber}</span>
                    <span className="text-zinc-700 dark:text-zinc-300">
                      {s.targetRepsMin ?? '?'}
                      {s.targetRepsMax && s.targetRepsMax !== s.targetRepsMin ? `–${s.targetRepsMax}` : ''} reps
                    </span>
                    {s.targetWeightKg !== undefined && (
                      <span className="text-zinc-500">
                        · {kgToDisplay(s.targetWeightKg, unit)} {unit}
                      </span>
                    )}
                    {s.restSeconds != null && (
                      <span className="text-zinc-400">· {s.restSeconds}s rest</span>
                    )}
                    <button
                      onClick={() => removeSetAt(i)}
                      className="ml-auto shrink-0 text-zinc-300 hover:text-red-400 transition-colors"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          <div>
            <label className="text-[10px] font-semibold text-zinc-400 uppercase block mb-1">Coaching note</label>
            <input
              type="text"
              value={ex.notes ?? ''}
              onChange={e => onChange({ notes: e.target.value || undefined })}
              placeholder="Optional tip for the client"
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400"
            />
          </div>
        </div>
      )}
    </div>
  )
}

// ─── ExercisePicker ───────────────────────────────────────────────────────────

function ExercisePicker({ onSelect }: { onSelect: (ex: ExerciseResult) => void }) {
  const [query, setQuery]         = useState('')
  const [results, setResults]     = useState<ExerciseResult[]>([])
  const [searching, setSearching] = useState(false)
  const [open, setOpen]           = useState(false)
  const [ymoveMode, setYmoveMode] = useState<boolean | null>(null)
  const debounceRef               = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    fetch('/api/training/exercises/config')
      .then(r => r.json())
      .then((d: { ymove: boolean }) => setYmoveMode(d.ymove === true))
      .catch(() => setYmoveMode(false))
  }, [])

  function handleQuery(val: string) {
    setQuery(val)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    if (!val.trim()) { setResults([]); setOpen(false); return }

    debounceRef.current = setTimeout(async () => {
      setSearching(true)
      try {
        if (ymoveMode === true) {
          const r = await fetch(`/api/training/exercises/ymove?q=${encodeURIComponent(val)}&limit=20`)
          if (r.ok) {
            const d = await r.json() as { items: ExerciseResult[] }
            setResults(d.items ?? [])
            setOpen(true)
          }
        } else {
          const r = await fetch(`/api/training/exercises?q=${encodeURIComponent(val)}&limit=20`)
          if (r.ok) {
            const d = await r.json() as { exercises: ExerciseResult[] }
            setResults(d.exercises ?? [])
            setOpen(true)
          }
        }
      } finally {
        setSearching(false)
      }
    }, 300)
  }

  function select(ex: ExerciseResult) {
    onSelect(ex)
    setQuery('')
    setResults([])
    setOpen(false)
  }

  return (
    <div className="relative">
      <div className="flex items-center gap-2 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-600 px-3 py-2 focus-within:border-zinc-500">
        <Search className="size-4 text-zinc-400 shrink-0" />
        {searching && <Loader2 className="size-4 animate-spin text-zinc-400 shrink-0" />}
        <input
          type="text"
          value={query}
          onChange={e => handleQuery(e.target.value)}
          placeholder="Search exercises to add…"
          className="flex-1 bg-transparent text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none"
        />
      </div>
      {open && results.length > 0 && (
        <div className="absolute top-full left-0 right-0 z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg">
          {results.map(ex => (
            <button
              key={ex.id}
              onClick={() => select(ex)}
              className="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors border-b border-zinc-50 dark:border-zinc-800 last:border-0"
            >
              {ymoveMode && ex.thumbnailMediaId ? (
                <Image
                  src={`/api/ymove/thumbnail/${ex.thumbnailMediaId}?crop=square`}
                  alt=""
                  width={32}
                  height={32}
                  unoptimized
                  loading="lazy"
                  className="size-8 rounded-md object-cover shrink-0 bg-zinc-100 dark:bg-zinc-800"
                />
              ) : null}
              <div>
                <p className="text-sm font-medium text-zinc-900 dark:text-white">{ex.name}</p>
                <p className="text-xs text-zinc-400 capitalize">{ex.bodyPart} · {ex.equipment}</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── ProgramBuilderForm ───────────────────────────────────────────────────────

const LEVELS = ['beginner', 'intermediate', 'advanced'] as const

export interface ProgramBuilderFormProps {
  title:                 string
  cancelHref:            string
  initialName?:          string
  initialDesc?:          string
  initialLevel?:         string
  initialDurationWeeks?: string
  initialSessionsPerWeek?: string
  initialDays?:          DayDraft[]
  onSave:                (body: SaveProgramBody) => Promise<{ program?: { id: string }; error?: string }>
}

export function ProgramBuilderForm({
  title,
  cancelHref,
  initialName          = '',
  initialDesc          = '',
  initialLevel         = '',
  initialDurationWeeks = '',
  initialSessionsPerWeek = '',
  initialDays          = [],
  onSave,
}: ProgramBuilderFormProps) {
  const [name, setName]                       = useState(initialName)
  const [description, setDescription]         = useState(initialDesc)
  const [level, setLevel]                     = useState<typeof LEVELS[number] | ''>(
    (LEVELS as readonly string[]).includes(initialLevel) ? initialLevel as typeof LEVELS[number] : ''
  )
  const [durationWeeks, setDurationWeeks]     = useState(initialDurationWeeks)
  const [sessionsPerWeek, setSessionsPerWeek] = useState(initialSessionsPerWeek)
  const [days, setDays]                       = useState<DayDraft[]>(() => {
    if (initialDays.length > 0) return initialDays
    return [{ id: uid(), name: '', exercises: [], expanded: true }]
  })
  const { unit }                              = useWeightUnit()
  const [saving, setSaving]                   = useState(false)
  const [error, setError]                     = useState<string | null>(null)
  // Per-exercise refs for synchronous draft reads in handleSave (keyed by ex.id)
  const numSetsDraftRefs                      = useRef<Record<string, MutableRefObject<string | null>>>({})
  const repsMinDraftRefs                      = useRef<Record<string, MutableRefObject<string | null>>>({})
  const repsMaxDraftRefs                      = useRef<Record<string, MutableRefObject<string | null>>>({})

  function addDay() {
    setDays(prev => [...prev, {
      id:        uid(),
      name:      '',
      exercises: [],
      expanded:  true,
    }])
  }

  function patchDay(id: string, patch: Partial<DayDraft>) {
    setDays(prev => prev.map(d => d.id === id ? { ...d, ...patch } : d))
  }

  function removeDay(id: string) {
    setDays(prev => prev.filter(d => d.id !== id))
  }

  function addExercise(dayId: string, ex: ExerciseResult) {
    setDays(prev => prev.map(d => {
      if (d.id !== dayId) return d
      return { ...d, exercises: [...d.exercises, defaultExercise(ex, d.exercises.length)] }
    }))
  }

  function patchExercise(dayId: string, exLocalId: string, patch: Partial<ExerciseDraft>) {
    setDays(prev => prev.map(d => {
      if (d.id !== dayId) return d
      return { ...d, exercises: d.exercises.map(e => e.id === exLocalId ? { ...e, ...patch } : e) }
    }))
  }

  function removeExercise(dayId: string, exLocalId: string) {
    setDays(prev => prev.map(d => {
      if (d.id !== dayId) return d
      return { ...d, exercises: d.exercises.filter(e => e.id !== exLocalId).map((e, i) => ({ ...e, sortOrder: i })) }
    }))
  }

  async function handleSave() {
    if (!name.trim()) { setError('Program name is required.'); return }
    if (days.length > 1 && days.some(d => !d.name.trim())) {
      setError('All sessions need a name.')
      return
    }
    setSaving(true)
    setError(null)

    // Resolve any in-flight drafts (user may have typed without blurring before Save)
    const effectiveDays = days.map(day => ({
      ...day,
      exercises: day.exercises.map(ex => {
        let sets = ex.sets

        // Resolve pending set-count draft
        const numSetsDraft = numSetsDraftRefs.current[ex.id]?.current ?? null
        const committedCount = commitDraftCount(numSetsDraft, sets.length, 1, 20)
        if (committedCount !== sets.length) {
          sets = resizeSets(sets, committedCount, () => ({
            targetRepsMin:  sets[0]?.targetRepsMin,
            targetRepsMax:  sets[0]?.targetRepsMax,
            targetWeightKg: sets[0]?.targetWeightKg,
            restSeconds:    sets[0]?.restSeconds,
          }))
        }

        // Resolve pending repsMin/repsMax drafts.
        // Current committed repsMin/repsMax come from the first set (post count-resize).
        const currentRepsMin = sets[0]?.targetRepsMin ?? 8
        const currentRepsMax = sets[0]?.targetRepsMax ?? 12
        const repsMinDraft = repsMinDraftRefs.current[ex.id]?.current ?? null
        const repsMaxDraft = repsMaxDraftRefs.current[ex.id]?.current ?? null
        const committedRepsMax = repsMaxDraft !== null
          ? commitDraftCount(repsMaxDraft, currentRepsMax, currentRepsMin, 999)
          : currentRepsMax
        const committedRepsMin = repsMinDraft !== null
          ? commitDraftCount(repsMinDraft, currentRepsMin, 1, committedRepsMax)
          : currentRepsMin
        if (committedRepsMin !== currentRepsMin || committedRepsMax !== currentRepsMax) {
          sets = sets.map(s => ({
            ...s,
            targetRepsMin: committedRepsMin,
            targetRepsMax: committedRepsMax,
          }))
        }

        return sets === ex.sets ? ex : { ...ex, sets }
      }),
    }))

    const body: SaveProgramBody = {
      name:            name.trim(),
      description:     description.trim() || undefined,
      level:           level || undefined,
      durationWeeks:   durationWeeks ? Number(durationWeeks) : undefined,
      sessionsPerWeek: sessionsPerWeek ? Number(sessionsPerWeek) : undefined,
      days: effectiveDays.map((day, di) => ({
        name:      effectiveDays.length === 1 ? name.trim() : day.name,
        sortOrder: di,
        exercises: day.exercises.map((ex, ei) => ({
          exerciseId:   ex.exerciseId,
          sortOrder:    ei,
          trackingType: ex.trackingType,
          restSeconds:  ex.restSeconds,
          notes:        ex.notes,
          sets:         ex.sets.map(s => ({
            setNumber:      s.setNumber,
            targetRepsMin:  s.targetRepsMin,
            targetRepsMax:  s.targetRepsMax,
            targetWeightKg: s.targetWeightKg,
            restSeconds:    s.restSeconds,
          })),
        })),
      })),
    }

    const d = await onSave(body)
    if (d.error) {
      setError(d.error)
      setSaving(false)
    }
    // onSave handles navigation on success
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 md:px-8 pb-32">
      <PageHeader title={title} backHref={cancelHref} />

      <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 mb-5 space-y-4">
        <div>
          <label className="text-xs font-semibold text-zinc-500 block mb-1.5">Program name *</label>
          <input
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="e.g. 12-Week Strength Builder"
            className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-4 py-2.5 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-zinc-500 block mb-1.5">Description</label>
          <textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="What's this program for? Who is it best suited for?"
            rows={2}
            className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-4 py-2.5 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400 resize-none"
          />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="text-xs font-semibold text-zinc-500 block mb-1.5">Level</label>
            <select
              value={level}
              onChange={e => setLevel(e.target.value as typeof LEVELS[number] | '')}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2.5 text-sm text-zinc-900 dark:text-white focus:outline-none"
            >
              <option value="">Any</option>
              {LEVELS.map(l => <option key={l} value={l} className="capitalize">{l}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-zinc-500 block mb-1.5">Duration (weeks)</label>
            <input
              type="number"
              value={durationWeeks}
              onChange={e => setDurationWeeks(e.target.value)}
              placeholder="e.g. 12"
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2.5 text-sm text-zinc-900 dark:text-white focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-zinc-500 block mb-1.5">Days / week</label>
            <input
              type="number"
              value={sessionsPerWeek}
              onChange={e => setSessionsPerWeek(e.target.value)}
              placeholder="e.g. 4"
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2.5 text-sm text-zinc-900 dark:text-white focus:outline-none"
            />
          </div>
        </div>
      </div>

      <div className="space-y-4 mb-4">
        {days.map(day => (
          <div key={day.id} className="rounded-2xl border border-zinc-200 dark:border-zinc-700">
            <div className="flex items-center gap-2 px-4 py-3 bg-zinc-50 dark:bg-zinc-800 rounded-t-2xl">
              {days.length === 1 ? (
                <span className="flex-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300 truncate">
                  {name.trim() || 'Workout'}
                </span>
              ) : (
                <label className="min-w-0 flex-1 space-y-1">
                  <span className="block text-xs font-medium text-zinc-600 dark:text-zinc-300">Session name</span>
                  <input
                    type="text"
                    value={day.name}
                    onChange={e => patchDay(day.id, { name: e.target.value })}
                    placeholder="e.g. Legs 1, Push Day, Cardio"
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold text-zinc-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-zinc-600 dark:bg-zinc-900 dark:text-white"
                  />
                </label>
              )}
              <button
                type="button"
                aria-label={day.expanded ? 'Collapse workout day' : 'Expand workout day'}
                aria-expanded={day.expanded}
                onClick={() => patchDay(day.id, { expanded: !day.expanded })}
                className="self-end rounded-lg p-2.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
              >
                {day.expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
              </button>
              <button
                type="button"
                aria-label="Remove workout day"
                onClick={() => removeDay(day.id)}
                className="self-end rounded-lg p-2.5 text-zinc-400 hover:text-red-500 transition-colors"
              >
                <Trash2 className="size-4" />
              </button>
            </div>

            {day.expanded && (
              <div className="p-4 space-y-3">
                {day.exercises.map(ex => {
                  // Lazily create stable ref objects for each exercise so handleSave
                  // can read in-flight drafts synchronously without relying on blur.
                  numSetsDraftRefs.current[ex.id] ??= { current: null }
                  repsMinDraftRefs.current[ex.id] ??= { current: null }
                  repsMaxDraftRefs.current[ex.id] ??= { current: null }
                  return (
                    <ExerciseCard
                      key={ex.id}
                      ex={ex}
                      unit={unit}
                      onChange={patch => patchExercise(day.id, ex.id, patch)}
                      onRemove={() => removeExercise(day.id, ex.id)}
                      numSetsDraftRef={numSetsDraftRefs.current[ex.id]}
                      repsMinDraftRef={repsMinDraftRefs.current[ex.id]}
                      repsMaxDraftRef={repsMaxDraftRefs.current[ex.id]}
                    />
                  )
                })}
                <ExercisePicker onSelect={ex => addExercise(day.id, ex)} />
              </div>
            )}
          </div>
        ))}
      </div>

      <button
        onClick={addDay}
        className="flex items-center gap-2 rounded-2xl border-2 border-dashed border-zinc-200 dark:border-zinc-700 w-full py-3 text-sm font-medium text-zinc-400 hover:border-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors justify-center mb-8"
      >
        <Plus className="size-4" />
        Add session
      </button>

      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      <div className="fixed bottom-0 left-0 right-0 md:left-64 bg-white dark:bg-zinc-950 border-t border-zinc-200 dark:border-zinc-800 px-4 py-4 flex gap-3">
        <Link
          href={cancelHref}
          className="flex-1 text-center rounded-xl border border-zinc-200 dark:border-zinc-700 py-3 text-sm font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
        >
          Cancel
        </Link>
        <button
          onClick={handleSave}
          disabled={saving || !name.trim()}
          className={cn(
            'flex-1 flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold transition-colors',
            'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 hover:opacity-90 disabled:opacity-40'
          )}
        >
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          {saving ? 'Saving…' : 'Save Program'}
        </button>
      </div>
    </div>
  )
}
