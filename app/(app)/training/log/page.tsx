'use client'

import { supportsDistanceTracking, athleticProfile, defaultAthleticDistanceUnit } from '@/lib/training/athletic-classification'
import { validDistanceM, type AthleticDistanceUnit } from '@/lib/training/distance'
import { useDistanceUnit } from '@/lib/hooks/use-distance-unit'
import { DistanceInput, DistanceUnitSelect } from '@/components/training/DistanceInput'

import { useState, useEffect, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { PageHeader } from '@/components/layout/PageHeader'
import { Plus, X, Loader2, Calendar, Dumbbell, Sparkles, Link2, Unlink, ChevronDown, ChevronUp } from 'lucide-react'
import { ExerciseMedia } from '@/components/training/ExerciseMedia'
import { addGroupedExercise, cleanGroups, groupId, groupLabel, toggleLink, syncGroupedRest } from '@/lib/training/groups'
import { commitDraftCount, resizeSets } from '@/lib/training/numeric-input-draft'
import { GenerateWorkoutModal } from '@/components/v/GenerateWorkoutModal'
import ExercisePicker from '@/components/training/ExercisePicker'
import { useWeightUnit } from '@/lib/hooks/use-weight-unit'
import { replacementTrackingType } from '@/lib/training/exercise-alternatives'
import type { ExerciseMeta } from '@/lib/exercises'

type TrackingType = 'strength' | 'bodyweight' | 'assisted' | 'cardio' | 'carry' | 'isometric' | 'intervals'
type SetType = 'warmup' | 'working' | 'drop' | 'amrap' | 'failure'

interface WorkoutSetDraft {
  setNumber: number
  setType: SetType
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetWeightKg: number | null
  targetDurationSeconds: number | null
  targetDistanceM: number | null
  restSeconds: number | null
}

interface SelectedExercise {
  exerciseId: string
  name: string
  equipment: string
  bodyPart: string
  trackingType: TrackingType
  sequencingGroup?: string | null
  sequencingMode?: string | null
  restSeconds: number | null
  sets: WorkoutSetDraft[]
  expandSets: boolean
}

function inferTrackingType(ex: ExerciseMeta): TrackingType {
  if (ex.trackingType) return ex.trackingType as TrackingType
  return replacementTrackingType(ex)
}

const DEFAULT_REST = 90

function makeDefaultSets(count: number, trackingType: TrackingType, name: string): WorkoutSetDraft[] {
  const noReps = ['cardio', 'carry', 'isometric', 'intervals'].includes(trackingType)
  const profile = athleticProfile(name)
  return Array.from({ length: count }, (_, i) => ({
    setNumber: i + 1,
    setType: 'working' as SetType,
    targetRepsMin: noReps ? null : profile?.prescription === 'jump_distance' ? 1 : 8,
    targetRepsMax: noReps ? null : profile?.prescription === 'jump_distance' ? 1 : 12,
    targetWeightKg: null,
    targetDurationSeconds: null,
    targetDistanceM: null,
    restSeconds: profile?.family === 'fam_running' ? 0 : DEFAULT_REST,
  }))
}

const SET_TYPE_SHORT: Record<SetType, string> = {
  warmup: 'W-up',
  working: 'Work',
  drop: 'Drop',
  amrap: 'AMRP',
  failure: 'Fail',
}

const inputCls = 'rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-1 py-1 text-center text-xs text-zinc-900 dark:text-white focus:outline-none'
const setInputCls = 'w-full rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-1 py-1 text-[10px] text-center text-zinc-900 dark:text-white focus:outline-none'

function LogWorkoutForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const isPlanMode = searchParams.get('mode') === 'plan'

  const [title, setTitle] = useState('')
  const [scheduledDate, setScheduledDate] = useState(() => {
    const now = new Date()
    return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
  })
  const [selected, setSelected] = useState<SelectedExercise[]>([])
  const [setCountDrafts, setSetCountDrafts] = useState<Record<string, string | null>>({})
  const setCountDraftRefs = useRef<Record<string, string | null>>({})
  const [pairWith, setPairWith] = useState<string | null>(null)
  const [showPicker, setShowPicker] = useState(false)
  const [showGenerateModal, setShowGenerateModal] = useState(false)
  const [activeEquipmentStrings, setActiveEquipmentStrings] = useState<string[]>([])
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const { unit, toDisplay, fromInput } = useWeightUnit()
  const { unit: preferredDistanceUnit } = useDistanceUnit()
  const [distanceUnits, setDistanceUnits] = useState<Record<string, AthleticDistanceUnit>>({})

  useEffect(() => {
    fetch('/api/equipment-profiles')
      .then(r => r.ok ? r.json() as Promise<{ profiles: { isActive: boolean; items: { equipment: string }[] }[] }> : null)
      .then(d => {
        const active = (d?.profiles ?? []).find(p => p.isActive)
        if (active) setActiveEquipmentStrings(active.items.map(i => i.equipment))
      })
      .catch(() => null)
  }, [])

  const closePicker = () => { setShowPicker(false); setPairWith(null) }

  const addExercise = (ex: ExerciseMeta) => {
    closePicker()
    if (selected.some(s => s.exerciseId === ex.id)) return
    const trackingType = inferTrackingType(ex)
    const item: SelectedExercise = {
      exerciseId: ex.id,
      name: ex.name,
      equipment: ex.equipment,
      bodyPart: ex.bodyPart,
      trackingType,
      restSeconds: athleticProfile(ex.name)?.family === 'fam_running' ? 0 : DEFAULT_REST,
      sets: makeDefaultSets(athleticProfile(ex.name)?.family === 'fam_running' ? 1 : 3, trackingType, ex.name),
      expandSets: false,
    }
    const newId = 'fit-' + crypto.randomUUID()
    setSelected(prev => {
      if (prev.some(row => row.exerciseId === ex.id)) return prev
      const index = prev.findIndex(row => row.exerciseId === pairWith)
      return pairWith && index >= 0 ? syncGroupedRest(addGroupedExercise(prev, index, item, newId)) : [...prev, item]
    })
  }

  const removeExercise = (id: string) =>
    setSelected(prev => cleanGroups(prev.filter(e => e.exerciseId !== id)))

  const toggleExpand = (id: string) =>
    setSelected(prev => prev.map(e => e.exerciseId === id ? { ...e, expandSets: !e.expandSets } : e))

  const makeDefaultSetFields = () => ({
    setType: 'working' as SetType,
    targetRepsMin: null,
    targetRepsMax: null,
    targetWeightKg: null,
    targetDurationSeconds: null,
    targetDistanceM: null,
    restSeconds: DEFAULT_REST,
  })

  // Quick controls — sync rest to all group members
  const updateSetsCount = (id: string, count: number) => {
    if (count < 1 || count > 20) return
    setSelected(prev => prev.map(e => {
      if (e.exerciseId !== id) return e
      return { ...e, sets: resizeSets(e.sets, count, makeDefaultSetFields) }
    }))
  }

  const updateReps = (id: string, min: number | null, max: number | null) =>
    setSelected(prev => prev.map(e => e.exerciseId !== id ? e : {
      ...e, sets: e.sets.map(s => ({ ...s, targetRepsMin: min, targetRepsMax: max })),
    }))

  const updateWeight = (id: string, kg: number | null) =>
    setSelected(prev => prev.map(e => e.exerciseId !== id ? e : {
      ...e, sets: e.sets.map(s => s.setType !== 'warmup' ? { ...s, targetWeightKg: kg } : s),
    }))

  const updateRest = (id: string, seconds: number | null) =>
    setSelected(prev => {
      const target = prev.find(e => e.exerciseId === id)
      const gid = groupId(target)
      return prev.map(e => {
        if (e.exerciseId !== id && (!gid || groupId(e) !== gid)) return e
        return { ...e, restSeconds: seconds, sets: e.sets.map(s => ({ ...s, restSeconds: seconds })) }
      })
    })

  // Per-set editing — restSeconds syncs across all group members at the same set index
  const updateSetField = (exerciseId: string, setIndex: number, field: keyof WorkoutSetDraft, value: unknown) =>
    setSelected(prev => {
      if (field !== 'restSeconds') {
        return prev.map(e => e.exerciseId !== exerciseId ? e : {
          ...e, sets: e.sets.map((s, i) => i === setIndex ? { ...s, [field]: value } : s),
        })
      }
      const target = prev.find(e => e.exerciseId === exerciseId)
      const gid = groupId(target)
      return prev.map(e => {
        if (e.exerciseId !== exerciseId && (!gid || groupId(e) !== gid)) return e
        return { ...e, sets: e.sets.map((s, i) => i === setIndex ? { ...s, restSeconds: value as number | null } : s) }
      })
    })

  const addSet = (exerciseId: string) =>
    setSelected(prev => prev.map(e => {
      if (e.exerciseId !== exerciseId) return e
      const last = e.sets[e.sets.length - 1] ?? { setType: 'working' as SetType, targetRepsMin: null, targetRepsMax: null, targetWeightKg: null, targetDurationSeconds: null, targetDistanceM: null, restSeconds: DEFAULT_REST }
      return { ...e, sets: [...e.sets, { ...last, setNumber: e.sets.length + 1 }] }
    }))

  const removeSet = (exerciseId: string, setIndex: number) =>
    setSelected(prev => prev.map(e => e.exerciseId !== exerciseId ? e : {
      ...e, sets: e.sets.filter((_, i) => i !== setIndex).map((s, i) => ({ ...s, setNumber: i + 1 })),
    }))

  const handleSave = async () => {
    const workoutTitle = title.trim() || (selected.length > 0
      ? selected.slice(0, 2).map(e => e.name.split(' ')[0]).join(' + ')
      : 'My Workout')

    // Resolve any pending set-count drafts synchronously before reading from state.
    // This covers the case where the user clicks Save while a set count field is focused.
    const effectiveSelected = selected.map(ex => {
      const draft = setCountDraftRefs.current[ex.exerciseId] ?? null
      const committed = commitDraftCount(draft, ex.sets.length, 1, 20)
      if (committed === ex.sets.length) return ex
      return { ...ex, sets: resizeSets(ex.sets, committed, makeDefaultSetFields) }
    })

    if (effectiveSelected.some(ex => ex.sets.some(s => s.targetDistanceM != null && !validDistanceM(s.targetDistanceM)))) {
      setSaveError('Enter a valid positive distance or clear the highlighted distance field.')
      return
    }
    setSaving(true)
    setSaveError('')
    try {
      const res = await fetch('/api/workouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: workoutTitle,
          scheduledDate,
          startNow: !isPlanMode,
          source: 'manual',
          exercises: syncGroupedRest(effectiveSelected).map((ex, idx) => ({
            exerciseId: ex.exerciseId,
            order: idx,
            sequencingGroup: groupId(ex),
            trackingType: ex.trackingType,
            restSeconds: ex.restSeconds ?? undefined,
            targetSets: ex.sets.length,
            sets: ex.sets.map(s => ({
              setNumber: s.setNumber,
              setType: s.setType,
              targetReps: (s.targetRepsMin !== null && s.targetRepsMin === s.targetRepsMax) ? s.targetRepsMin : undefined,
              targetRepsMin: s.targetRepsMin ?? undefined,
              targetRepsMax: s.targetRepsMax ?? undefined,
              targetWeightKg: s.targetWeightKg ?? undefined,
              targetDurationSeconds: s.targetDurationSeconds ?? undefined,
              targetDistanceM: s.targetDistanceM ?? undefined,
              restSeconds: s.restSeconds ?? undefined,
            })),
          })),
        }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string }
        throw new Error(data.error ?? 'Could not save your workout. Try again.')
      }
      const data = await res.json() as { workout: { id: string } }
      router.push(isPlanMode ? '/training' : `/training/workout/${data.workout.id}`)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save your workout. Try again.')
      setSaving(false)
    }
  }

  const selectedIds = new Set(selected.map(e => e.exerciseId))

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 md:px-8">
      {showPicker && (
        <>
          <div className="fixed inset-0 z-40 bg-black/60 md:hidden" onClick={closePicker} />
          <ExercisePicker
            onSelect={addExercise}
            onClose={closePicker}
            selectedIds={selectedIds}
            title={pairWith ? `Pair with ${selected.find(e => e.exerciseId === pairWith)?.name ?? 'exercise'}` : 'Add exercise'}
            activeEquipmentStrings={activeEquipmentStrings.length > 0 ? activeEquipmentStrings : undefined}
          />
        </>
      )}

      <PageHeader title={isPlanMode ? 'Plan a Workout' : 'Log a Workout'} backHref="/training">
        {!isPlanMode && (
          <button
            onClick={() => setShowGenerateModal(true)}
            className="flex items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-900 hover:opacity-90 transition-opacity"
          >
            <Sparkles className="size-3" />
            Generate with V
          </button>
        )}
      </PageHeader>
      <GenerateWorkoutModal open={showGenerateModal} onOpenChange={setShowGenerateModal} />

      <Link
        href={isPlanMode ? '/training/choose-workout?mode=plan' : '/training/choose-workout'}
        className="mb-5 inline-flex rounded-xl border border-zinc-200 px-4 py-2 text-sm font-semibold dark:border-zinc-700"
      >
        Use an existing workout
      </Link>

      {/* Workout title */}
      <div className="mb-4">
        <input
          type="text"
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="Workout name (optional)"
          className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-3 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
        />
      </div>

      {/* Date picker */}
      <div className="mb-6 flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-3">
        <Calendar className="size-4 text-zinc-400 shrink-0" />
        <input
          type="date"
          value={scheduledDate}
          onChange={e => setScheduledDate(e.target.value)}
          className="flex-1 bg-transparent text-sm text-zinc-900 dark:text-white focus:outline-none"
        />
      </div>

      {/* Exercise list */}
      {selected.length > 0 && (
        <div className="mb-4 flex flex-col gap-2">
          {selected.map((ex, idx) => {
            const group = groupId(ex)
            const groupMembers = group ? selected.filter(row => groupId(row) === group) : []
            const linked = !!group && group === groupId(selected[idx - 1])
            const showWeight = ['strength', 'assisted', 'carry'].includes(ex.trackingType)
            const showReps = ['strength', 'bodyweight', 'assisted'].includes(ex.trackingType)
            const showDuration = ['cardio', 'carry', 'isometric', 'intervals'].includes(ex.trackingType)
            const showDistance = supportsDistanceTracking(ex.name, ex.trackingType)
            const distanceUnit = distanceUnits[ex.exerciseId] ?? defaultAthleticDistanceUnit(ex.name, ex.trackingType, preferredDistanceUnit)
            const firstSet = ex.sets[0]

            // Grid classes for the per-set editor
            const gridCols = showDistance
              ? (showWeight ? 'grid-cols-[14px_42px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_36px_18px]' : 'grid-cols-[14px_42px_minmax(0,1fr)_minmax(0,1fr)_36px_18px]')
              : showWeight ? 'grid-cols-[18px_52px_80px_60px_50px_18px]' : 'grid-cols-[18px_52px_80px_50px_18px]'

            return (
              <div key={ex.exerciseId} className={`rounded-xl border bg-white dark:bg-zinc-900 overflow-hidden ${group ? 'border-emerald-500/50' : 'border-zinc-100 dark:border-zinc-800'}`}>
                {group && (
                  <p className="px-3 pt-2.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    {groupLabel(groupMembers.length)} · {groupMembers.indexOf(ex) + 1}/{groupMembers.length}
                  </p>
                )}

                {/* Header row */}
                <div className="flex items-center gap-3 p-3 pb-2">
                  <div className="size-10 shrink-0 rounded-lg bg-zinc-50 dark:bg-zinc-800 overflow-hidden">
                    <ExerciseMedia exerciseId={ex.exerciseId} exerciseName={ex.name} className="h-full w-full" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{ex.name}</p>
                    <p className="text-xs text-zinc-400">{ex.bodyPart} · {ex.equipment}</p>
                  </div>
                  <button disabled={saving} onClick={() => removeExercise(ex.exerciseId)} className="size-6 flex items-center justify-center text-zinc-300 hover:text-red-400 transition-colors">
                    <X className="size-4" />
                  </button>
                </div>

                {/* Quick controls (collapsed) */}
                {!ex.expandSets && (
                  <div className="px-3 pb-2 pl-[52px] flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <label className="flex items-center gap-1 text-xs text-zinc-500">
                      <input
                        type="number" min={1} max={20}
                        value={setCountDrafts[ex.exerciseId] ?? String(ex.sets.length)}
                        onChange={e => {
                          setCountDraftRefs.current[ex.exerciseId] = e.target.value
                          setSetCountDrafts(prev => ({ ...prev, [ex.exerciseId]: e.target.value }))
                        }}
                        onBlur={() => {
                          const draft = setCountDrafts[ex.exerciseId]
                          const committed = commitDraftCount(draft, ex.sets.length, 1, 20)
                          if (committed !== ex.sets.length) updateSetsCount(ex.exerciseId, committed)
                          setCountDraftRefs.current[ex.exerciseId] = null
                          setSetCountDrafts(prev => ({ ...prev, [ex.exerciseId]: null }))
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            const draft = setCountDrafts[ex.exerciseId]
                            const committed = commitDraftCount(draft, ex.sets.length, 1, 20)
                            if (committed !== ex.sets.length) updateSetsCount(ex.exerciseId, committed)
                            setCountDraftRefs.current[ex.exerciseId] = null
                            setSetCountDrafts(prev => ({ ...prev, [ex.exerciseId]: null }))
                            e.currentTarget.blur()
                          }
                        }}
                        onFocus={e => e.currentTarget.select()}
                        className={`w-10 ${inputCls}`}
                      />
                      {ex.trackingType === 'intervals' ? 'rounds' : 'sets'}
                    </label>

                    {showReps && (
                      <div className="flex items-center gap-1 text-xs text-zinc-500">
                        <input
                          type="number" min={1}
                          value={firstSet?.targetRepsMin ?? ''}
                          placeholder="8"
                          onChange={e => updateReps(ex.exerciseId, e.target.value ? parseInt(e.target.value) : null, firstSet?.targetRepsMax ?? null)}
                          className={`w-9 ${inputCls}`}
                        />
                        <span className="text-zinc-300">–</span>
                        <input
                          type="number" min={1}
                          value={firstSet?.targetRepsMax ?? ''}
                          placeholder="12"
                          onChange={e => updateReps(ex.exerciseId, firstSet?.targetRepsMin ?? null, e.target.value ? parseInt(e.target.value) : null)}
                          className={`w-9 ${inputCls}`}
                        />
                        <span>reps</span>
                      </div>
                    )}

                    {showDuration && (
                      <label className="flex items-center gap-1 text-xs text-zinc-500">
                        <input
                          type="number" min={0}
                          value={firstSet?.targetDurationSeconds ?? ''}
                          placeholder="—"
                          onChange={e => setSelected(prev => prev.map(ex2 => ex2.exerciseId !== ex.exerciseId ? ex2 : {
                            ...ex2, sets: ex2.sets.map(s => ({ ...s, targetDurationSeconds: e.target.value ? parseInt(e.target.value) : null }))
                          }))}
                          className={`w-14 ${inputCls}`}
                        />
                        sec
                      </label>
                    )}

                    {showDistance && (
                      <div className="flex items-center gap-1 text-xs text-zinc-500">
                        <DistanceInput label="Target distance" unit={distanceUnit}
                          valueM={firstSet?.targetDistanceM}
                          onChange={distance => setSelected(prev => prev.map(row => row.exerciseId !== ex.exerciseId ? row : {
                            ...row, sets: row.sets.map(set => ({ ...set, targetDistanceM: distance }))
                          }))}
                          className={`w-20 ${inputCls}`} />
                        <DistanceUnitSelect label={`${ex.name} distance unit`} unit={distanceUnit} onChange={u => setDistanceUnits(prev => ({...prev, [ex.exerciseId]: u}))} />
                      </div>
                    )}

                    {showWeight && (
                      <label className="flex items-center gap-1 text-xs text-zinc-500">
                        <input
                          type="number" min={0} step={0.5}
                          value={toDisplay(ex.sets.find(s => s.setType !== 'warmup')?.targetWeightKg ?? null)}
                          placeholder="—"
                          onChange={e => updateWeight(ex.exerciseId, fromInput(e.target.value) ?? null)}
                          className={`w-14 ${inputCls}`}
                        />
                        {unit}
                      </label>
                    )}

                    <label className="flex items-center gap-1 text-xs text-zinc-500">
                      <input
                        type="number" min={0}
                        value={ex.restSeconds ?? ''}
                        placeholder="90"
                        onChange={e => updateRest(ex.exerciseId, e.target.value ? parseInt(e.target.value) : null)}
                        className={`w-12 ${inputCls}`}
                      />
                      {group ? 's/round' : 's rest'}
                    </label>
                  </div>
                )}

                {/* Per-set editor (expanded) */}
                {ex.expandSets && (
                  <div className="px-3 pb-2">
                    {showDistance && <div className="flex items-center justify-end gap-2 mb-2 text-xs text-zinc-500">Distance <DistanceUnitSelect label={`${ex.name} set distance unit`} unit={distanceUnit} onChange={u => setDistanceUnits(prev => ({...prev, [ex.exerciseId]: u}))} /></div>}
                    <div className={`grid gap-1.5 mb-1 items-center ${gridCols}`}>
                      <span className="text-[10px] text-zinc-400 text-center">#</span>
                      <span className="text-[10px] text-zinc-400">Type</span>
                      <span className="text-[10px] text-zinc-400 text-center">{showReps ? 'Reps' : 'Sec'}</span>
                      {showDistance && <span className="text-[10px] text-zinc-400 text-center">{distanceUnit}</span>}
                      {showWeight && <span className="text-[10px] text-zinc-400 text-center">{unit.toUpperCase()}</span>}
                      <span className="text-[10px] text-zinc-400 text-center">Rest</span>
                      <span />
                    </div>
                    {ex.sets.map((s, i) => (
                      <div key={i} className={`grid gap-1.5 mb-1.5 items-center ${gridCols}`}>
                        <span className="text-[10px] text-zinc-400 text-center">{s.setNumber}</span>
                        <select
                          value={s.setType}
                          onChange={e => updateSetField(ex.exerciseId, i, 'setType', e.target.value as SetType)}
                          className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-1 py-1 text-[10px] text-zinc-700 dark:text-zinc-300 focus:outline-none w-full"
                        >
                          {(Object.keys(SET_TYPE_SHORT) as SetType[]).map(t => (
                            <option key={t} value={t}>{SET_TYPE_SHORT[t]}</option>
                          ))}
                        </select>

                        {showReps ? (
                          <div className="flex items-center gap-0.5">
                            <input
                              type="number" min={1}
                              value={s.targetRepsMin ?? ''}
                              placeholder="8"
                              onChange={e => updateSetField(ex.exerciseId, i, 'targetRepsMin', e.target.value ? parseInt(e.target.value) : null)}
                              className="w-[32px] rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-0.5 py-1 text-[10px] text-center text-zinc-900 dark:text-white focus:outline-none"
                            />
                            <span className="text-[10px] text-zinc-300">–</span>
                            <input
                              type="number" min={1}
                              value={s.targetRepsMax ?? ''}
                              placeholder="12"
                              onChange={e => updateSetField(ex.exerciseId, i, 'targetRepsMax', e.target.value ? parseInt(e.target.value) : null)}
                              className="w-[32px] rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-0.5 py-1 text-[10px] text-center text-zinc-900 dark:text-white focus:outline-none"
                            />
                          </div>
                        ) : (
                          <input
                            type="number" min={0}
                            value={s.targetDurationSeconds ?? ''}
                            placeholder="—"
                            onChange={e => updateSetField(ex.exerciseId, i, 'targetDurationSeconds', e.target.value ? parseInt(e.target.value) : null)}
                            className={setInputCls}
                          />
                        )}

                        {showDistance && (
                          <DistanceInput label={`Set ${s.setNumber} target distance`} unit={distanceUnit} valueM={s.targetDistanceM}
                            onChange={distance => updateSetField(ex.exerciseId, i, 'targetDistanceM', distance)}
                            className={setInputCls} />
                        )}
                        {showWeight && (
                          <input
                            type="number" min={0} step={0.5}
                            value={toDisplay(s.targetWeightKg ?? null)}
                            placeholder="—"
                            onChange={e => updateSetField(ex.exerciseId, i, 'targetWeightKg', fromInput(e.target.value) ?? null)}
                            className={setInputCls}
                          />
                        )}

                        <input
                          type="number" min={0}
                          value={s.restSeconds ?? ''}
                          placeholder="s"
                          onChange={e => updateSetField(ex.exerciseId, i, 'restSeconds', e.target.value ? parseInt(e.target.value) : null)}
                          className={setInputCls}
                        />

                        <button
                          onClick={() => removeSet(ex.exerciseId, i)}
                          className="flex items-center justify-center rounded hover:bg-red-50 dark:hover:bg-red-900/20 text-zinc-300 hover:text-red-500 transition-colors"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    ))}
                    <button
                      onClick={() => addSet(ex.exerciseId)}
                      className="mt-1 flex items-center gap-1 text-[10px] text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors"
                    >
                      <Plus className="size-3" /> Add set
                    </button>
                  </div>
                )}

                {/* Footer buttons */}
                <div className="px-3 pb-3 flex flex-wrap items-center gap-2">
                  <button
                    disabled={saving}
                    onClick={() => { setPairWith(ex.exerciseId); setShowPicker(true) }}
                    className="flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400"
                  >
                    <Link2 className="size-3.5" />
                    {group ? 'Add to group' : 'Superset partner'}
                  </button>

                  {idx > 0 && (
                    <button
                      disabled={saving}
                      onClick={() => {
                        const id = 'fit-' + crypto.randomUUID()
                        setSelected(current => syncGroupedRest(toggleLink(current, idx, id)))
                      }}
                      className="flex items-center gap-1.5 px-1 py-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400"
                    >
                      {linked ? <Unlink className="size-3.5" /> : <Link2 className="size-3.5" />}
                      {linked ? 'Unlink' : 'Superset with prev'}
                    </button>
                  )}

                  <button
                    disabled={saving}
                    onClick={() => toggleExpand(ex.exerciseId)}
                    className="ml-auto flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors"
                  >
                    {ex.expandSets ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                    {ex.expandSets ? 'Collapse' : 'Edit sets'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Add exercise button */}
      <button
        onClick={() => { setPairWith(null); setShowPicker(true) }}
        className="mb-6 flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-zinc-200 dark:border-zinc-700 py-4 text-sm font-medium text-zinc-500 hover:border-zinc-300 hover:text-zinc-700 dark:hover:border-zinc-600 dark:hover:text-zinc-300 transition-colors"
      >
        <Plus className="size-4" />
        Add exercise
      </button>

      {/* Empty state */}
      {selected.length === 0 && (
        <div className="mb-6 flex flex-col items-center py-6 text-center">
          <Dumbbell className="size-8 text-zinc-200 dark:text-zinc-700 mb-2" />
          <p className="text-sm text-zinc-400">Add exercises to build your workout</p>
        </div>
      )}

      {saveError && <p role="alert" className="mb-3 text-sm text-red-500">{saveError}</p>}

      <button
        onClick={handleSave}
        disabled={saving}
        className="w-full flex items-center justify-center gap-2 rounded-2xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 py-4 font-black text-base hover:opacity-90 transition-opacity disabled:opacity-50"
      >
        {saving && <Loader2 className="size-5 animate-spin" />}
        {isPlanMode ? 'Save Workout Plan' : selected.length > 0 ? 'Start Workout' : 'Start Empty Workout'}
      </button>
    </div>
  )
}

export default function LogPage() {
  return (
    <Suspense fallback={<div className="flex h-screen items-center justify-center"><Loader2 className="size-6 animate-spin text-zinc-400" /></div>}>
      <LogWorkoutForm />
    </Suspense>
  )
}
