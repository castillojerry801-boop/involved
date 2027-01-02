'use client'

import { supportsDistanceTracking, defaultAthleticDistanceUnit, athleticProfile } from '@/lib/training/athletic-classification'
import { validDistanceM, distanceLabel, runningPace, type AthleticDistanceUnit } from '@/lib/training/distance'
import { useDistanceUnit } from '@/lib/hooks/use-distance-unit'
import { DistanceInput, DistanceUnitSelect } from '@/components/training/DistanceInput'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { App } from '@capacitor/app'
import {
  ArrowLeft, CheckCircle2, Circle, Loader2, Trophy, ChevronDown, ChevronUp,
  Plus, Dumbbell, MessageSquare, Trash2, Timer, X, Scissors, Shuffle,
} from 'lucide-react'
import { isCustomExerciseId, getExerciseById } from '@/lib/exercises'
import { ExerciseMedia } from '@/components/training/ExerciseMedia'
import { cn } from '@/lib/utils'
import { initialDraft, fillFollowing, type Draft, type Field } from '@/lib/training/set-drafts'
import { useWeightUnit } from '@/lib/hooks/use-weight-unit'
import { VoiceMic } from '@/components/v/VoiceMic'
import { ShortenModal } from '@/components/v/ShortenModal'
import RestTimer from '@/components/training/RestTimer'
import ExercisePicker from '@/components/training/ExercisePicker'
import { GymSelector } from '@/components/training/GymSelector'
import { isRepTracking } from '@/lib/training/exercise-alternatives'
import { formatSetSummary as formatSetSummaryUtil, sessionHasActualData } from '@/lib/training/session-history'
import type { ExerciseMeta } from '@/lib/exercises'
import { groupId, groupLabel, nextInGroup, groupedRoundRest } from '@/lib/training/groups'
import { readRestCountdown, saveRestCountdown, startRestCountdown, type RestCountdown } from '@/lib/training/rest-countdown'
import {
  isLiveActivityCapable,
  isLiveActivityEnabled,
  startLiveActivity,
  updateLiveActivity,
  updateLiveActivityRest,
  endLiveActivity,
  storeLiveActivityToken,
  getLiveActivityRestState,
  onLiveActivitySetCompleted,
  type LiveActivityState,
} from '@/lib/native/workout-live-activity'
import { buildActiveSetState, buildRestingState, type LAExercise } from '@/lib/training/live-activity-state'
import { createClient as createSupabaseBrowserClient } from '@/lib/supabase/client'
import { ProgressionRecommendation } from '@/components/training/ProgressionRecommendation'

// Fire-and-forget behavioral signal — never blocks the workout UI
function recordBehaviorEvent(
  exerciseId: string,
  event: string,
  opts?: { workoutId?: string; programId?: string; replacedBy?: string }
) {
  void fetch(`/api/training/exercises/${encodeURIComponent(exerciseId)}/behavior`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event, ...opts }),
  })
}

// ─── Types ────────────────────────────────────────────────────────────────────

type TrackingType = 'strength' | 'bodyweight' | 'assisted' | 'cardio' | 'carry' | 'isometric' | 'intervals'

interface SetData {
  id: string
  setNumber: number
  setType: string
  targetReps: number | null
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetWeightKg: number | null
  targetDurationSeconds: number | null
  targetDistanceM?: number | null
  actualReps: number | null
  actualWeightKg: number | null
  actualDurationSeconds: number | null
  actualDistanceM?: number | null
  rpe: number | null
  rir: number | null
  restSeconds?: number | null
  completed: boolean
}

interface PreviousSetSummary {
  setNumber: number
  setType: string
  actualReps: number | null
  actualWeightKg: number | null
  actualDurationSeconds: number | null
  actualDistanceM: number | null
  rpe: number | null
  rir: number | null
}

interface PreviousSession {
  completedAt: string
  notes: string | null
  sets: PreviousSetSummary[]
}

interface ExerciseData {
  sequencingGroup?: string | null
  id: string
  exerciseId: string
  order: number
  notes: string | null
  targetSets: number | null
  trackingType: TrackingType
  restSeconds: number | null
  sets: SetData[]
  exercise: { id: string; name: string; bodyPart: string; equipment: string; target: string } | null
  previousSession: PreviousSession | null
}

interface WorkoutData {
  id: string
  title: string
  status: 'planned' | 'in_progress' | 'completed' | 'skipped'
  scheduledDate: string | null
  startedAt: string | null
  completedAt: string | null
  durationSeconds: number | null
  durationTargetMinutes: number | null
  notes: string | null
  exercises: ExerciseData[]
}

// Minimal context passed from ExerciseCard → handleSetCompleted so the page
// can call buildRestingState (which looks up the NEXT set itself).
interface SetCompletionLACtx {
  workoutExerciseId: string
  justCompletedSetNumber: number
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeBlankSet(setNumber: number, id: string): SetData {
  return {
    id, setNumber, setType: 'working',
    targetReps: null, targetRepsMin: null, targetRepsMax: null,
    targetWeightKg: null, targetDurationSeconds: null,
    actualReps: null, actualWeightKg: null, actualDurationSeconds: null,
    rpe: null, rir: null, completed: false,
  }
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase()
}

function formatSetSummary(s: PreviousSetSummary, tracking: TrackingType, display: (kg: number) => string, distanceUnit: AthleticDistanceUnit) {
  return formatSetSummaryUtil(s, tracking, display, m => distanceLabel(m, distanceUnit))
}

// ─── Set type badge helpers ───────────────────────────────────────────────────

const SET_TYPE_ABBR: Record<string, string> = {
  warmup: 'W', drop: 'D', amrap: 'A', failure: 'F',
}
const SET_TYPE_BADGE_COLOR: Record<string, string> = {
  warmup: 'text-amber-400',
  drop: 'text-orange-400',
  amrap: 'text-emerald-400',
  failure: 'text-red-400',
}

// ─── PR badges ────────────────────────────────────────────────────────────────

function PRBadges({ prs }: { prs: Record<string, boolean> }) {
  const labels: string[] = []
  if (prs.weight) labels.push('Weight PR')
  if (prs.estimated1rm) labels.push('1RM PR')
  if (prs.volume) labels.push('Volume PR')
  if (prs.reps) labels.push('Rep PR')
  if (!labels.length) return null
  return (
    <span className="ml-1 flex items-center gap-0.5 text-[10px] font-bold text-amber-500">
      <Trophy className="size-3" /> {labels[0]}
    </span>
  )
}

// ─── Set row ──────────────────────────────────────────────────────────────────

function SetRow({
  set, exerciseId, workoutId, onComplete, trackingType, exerciseName, distanceUnit, paceUnit, draft, edit, swapBusy, onSavingChange,
}: {
  set: SetData
  draft: Draft
  edit: (field: Field, value: string) => void
  exerciseId: string
  workoutId: string
  onComplete: (setId: string, updates: Partial<SetData> & { completed: boolean }) => void
  trackingType: TrackingType
  exerciseName?: string
  distanceUnit: AthleticDistanceUnit
  paceUnit: 'mi' | 'km'
  swapBusy?: boolean
  onSavingChange?: (id: string, saving: boolean) => void
}) {
  const showWeight = trackingType === 'strength' || trackingType === 'assisted' || trackingType === 'carry'
  const showReps = trackingType === 'strength' || trackingType === 'bodyweight' || trackingType === 'assisted'
  const showDuration = trackingType === 'cardio' || trackingType === 'carry' || trackingType === 'isometric' || trackingType === 'intervals'
  const showDistance = supportsDistanceTracking(exerciseName, trackingType) || set.targetDistanceM != null || set.actualDistanceM != null

  const targetRepsDisplay = set.targetRepsMin
    ? set.targetRepsMax ? `${set.targetRepsMin}–${set.targetRepsMax}` : String(set.targetRepsMin)
    : set.targetReps ? String(set.targetReps) : ''

  const { unit, toDisplay, fromInput } = useWeightUnit()
  const { reps, weight } = draft
  const [duration, setDuration] = useState(String(set.actualDurationSeconds ?? (set.completed ? null : set.targetDurationSeconds) ?? ''))
  const [distance, setDistance] = useState<number | null>(() => {
    const m = set.actualDistanceM ?? (set.completed ? null : set.targetDistanceM)
    return m != null && validDistanceM(Number(m)) ? Number(m) : null
  })
  const [failed, setFailed] = useState(false)
  const [rpe, setRpe] = useState(String(set.rpe ?? ''))
  const [rir, setRir] = useState(String(set.rir ?? ''))
  const [showEffort, setShowEffort] = useState(false)
  const [saving, setSaving] = useState(false)
  const [prs, setPrs] = useState<Record<string, boolean>>({})
  const done = set.completed

  const handleComplete = async () => {
    if (done || saving || swapBusy) return
    const parsedReps = Number(reps)
    if (showReps && !Number.isInteger(parsedReps)) return
    const parsedWeight = parseFloat(weight)
    const parsedDuration = parseInt(duration)
    if (showDistance && distance != null && !validDistanceM(distance)) return
    const parsedDistance = validDistanceM(distance) ? distance : null
    const hasValue = (showReps && parsedReps > 0) || (showDuration && parsedDuration > 0) || (showDistance && parsedDistance !== null)
    if (!hasValue) return

    setFailed(false)
    setSaving(true)
    onSavingChange?.(set.id, true)
    try {
      const bodyData: Record<string, unknown> = {
        completed: true,
        setType: set.setType,
      }
      if (showReps && parsedReps > 0) bodyData.actualReps = parsedReps
      if (showWeight && parsedWeight > 0) bodyData.actualWeightKg = fromInput(String(parsedWeight)) ?? parsedWeight
      if (showDuration && parsedDuration > 0) bodyData.actualDurationSeconds = parsedDuration
      if (showDistance && parsedDistance !== null) bodyData.actualDistanceM = parsedDistance
      if (rpe && parseInt(rpe) > 0) bodyData.rpe = parseInt(rpe)
      if (rir && parseInt(rir) >= 0) bodyData.rir = parseInt(rir)

      let data: { set: SetData; newPR?: boolean; prs?: Record<string, boolean> }

      if (set.id.startsWith('pending-')) {
        const res = await fetch(`/api/workouts/${workoutId}/sets`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workoutExerciseId: exerciseId, setNumber: set.setNumber, ...bodyData }),
        })
        if (!res.ok) throw new Error('Save failed')
        data = await res.json()
      } else {
        const res = await fetch(`/api/workouts/${workoutId}/sets/${set.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyData),
        })
        if (!res.ok) throw new Error('Save failed')
        data = await res.json()
      }

      if (data.prs && Object.keys(data.prs).length > 0) setPrs(data.prs)
      else if (data.newPR) setPrs({ weight: true })

      onComplete(set.id, {
        actualReps: (showReps && parsedReps > 0) ? parsedReps : undefined,
        actualWeightKg: (showWeight && parsedWeight > 0) ? fromInput(weight) : undefined,
        actualDurationSeconds: (showDuration && parsedDuration > 0) ? parsedDuration : undefined,
        actualDistanceM: showDistance && parsedDistance !== null ? parsedDistance : undefined,
        completed: true,
      })
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
      onSavingChange?.(set.id, false)
    }
  }

  return (
    <div className={cn('border-b border-zinc-100 dark:border-zinc-800 last:border-0 transition-colors', done && 'bg-zinc-50/50 dark:bg-zinc-800/20')}>
      <div className={cn('flex min-h-[44px] items-center gap-1.5 py-1', done && 'opacity-65')}>
        <div className="w-6 shrink-0 flex flex-col items-center gap-0">
          <span className="text-xs text-zinc-400 leading-none">{set.setNumber}</span>
          {set.setType !== 'working' && SET_TYPE_ABBR[set.setType] && (
            <span className={cn('text-[8px] font-bold leading-none mt-0.5', SET_TYPE_BADGE_COLOR[set.setType] ?? 'text-zinc-400')}>
              {SET_TYPE_ABBR[set.setType]}
            </span>
          )}
        </div>

        {showWeight && (
          <input
            type="number"
            value={weight}
            onChange={e => edit('weight', e.target.value)}
            disabled={done || saving || swapBusy}
            placeholder={set.targetWeightKg ? toDisplay(set.targetWeightKg) : unit}
            className="w-14 min-w-0 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-1.5 text-center text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400 disabled:opacity-50"
          />
        )}

        {showReps && (
          <input
            type="number"
            value={reps}
            onChange={e => edit('reps', e.target.value)}
            disabled={done || saving || swapBusy}
            placeholder={targetRepsDisplay || 'reps'}
            className="w-14 min-w-0 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-1.5 text-center text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400 disabled:opacity-50"
          />
        )}

        {showDuration && (
          <input
            type="number"
            value={done ? String(set.actualDurationSeconds ?? duration) : duration}
            onChange={e => setDuration(e.target.value)}
            disabled={done || saving || swapBusy}
            placeholder={set.targetDurationSeconds ? `${set.targetDurationSeconds}s` : 'sec'}
            className="w-14 min-w-0 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-1.5 text-center text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400 disabled:opacity-50"
          />
        )}

        {showDistance && (
          <DistanceInput label={`Set ${set.setNumber} distance`} unit={distanceUnit}
            valueM={done ? (set.actualDistanceM != null ? Number(set.actualDistanceM) : null) : distance}
            onChange={setDistance}
            disabled={done || saving || swapBusy}
            placeholder={distanceUnit}
            className="w-20 min-w-0 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-1.5 text-center text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400 disabled:opacity-50" />
        )}
        {/* Spacer — pushes action buttons to the right edge regardless of how many inputs are shown */}
        <div className="flex-1" />

        {/* RPE/RIR toggle */}
        {!done && (trackingType === 'strength' || trackingType === 'bodyweight' || trackingType === 'assisted') && (
          <button
            onClick={() => setShowEffort(v => !v)}
            className={cn(
              'flex h-9 shrink-0 items-center justify-center rounded-lg px-2 text-[10px] font-bold tracking-wide transition-colors',
              showEffort
                ? 'bg-zinc-100 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200'
                : 'text-zinc-300 dark:text-zinc-600 hover:text-zinc-500 dark:hover:text-zinc-400'
            )}
            title="Rate of Perceived Exertion / Reps in Reserve"
          >
            RPE
          </button>
        )}

        {!done && !set.id.startsWith('pending-') && (
          <VoiceMic
            workoutId={workoutId}
            workoutExerciseId={exerciseId}
            setId={set.id}
            exerciseName={exerciseName}
            disabled={done || saving || swapBusy}
            onApplied={() => onComplete(set.id, { completed: true })}
          />
        )}

        <button
          aria-label={`Complete set ${set.setNumber}`}
          onClick={handleComplete}
          disabled={done || saving || swapBusy}
          className="group flex size-[44px] shrink-0 items-center justify-center transition-all active:scale-95 mr-2"
        >
          <div className={cn(
            'flex size-9 items-center justify-center rounded-full',
            done
              ? 'bg-emerald-500 text-white shadow-sm'
              : 'border-2 border-zinc-200 dark:border-zinc-600 text-zinc-300 group-hover:border-emerald-400 group-hover:text-emerald-400'
          )}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : done ? <CheckCircle2 className="size-4" /> : <Circle className="size-4" />}
          </div>
        </button>
      </div>
      {showDistance && !done && set.targetDistanceM != null && <p className="ml-7 text-xs text-zinc-500">Target {distanceLabel(set.targetDistanceM, distanceUnit)}</p>}
      {showDistance && !done && distance != null && !validDistanceM(distance) && <p role="alert" className="text-xs text-red-500 ml-7">Enter a valid positive distance or clear the field.</p>}
      {done && exerciseName && athleticProfile(exerciseName)?.family === 'fam_running' && runningPace(set.actualDistanceM, set.actualDurationSeconds, paceUnit) && (
        <p className="ml-7 text-xs text-emerald-600 dark:text-emerald-400">Pace {runningPace(set.actualDistanceM, set.actualDurationSeconds, paceUnit)}</p>
      )}
      {failed && <p role="alert" className="text-xs text-red-500">Set wasn’t saved. Tap again to retry.</p>}
      {!done && set.targetRepsMax && set.targetRepsMin !== set.targetRepsMax &&
        <p className="ml-7 text-xs text-zinc-500">Target {targetRepsDisplay} reps</p>}

      {/* PR badges rendered below the input row to avoid overflowing the card */}
      {Object.keys(prs).length > 0 && (
        <div className="pb-1.5 pl-7">
          <PRBadges prs={prs} />
        </div>
      )}

      {/* Effort inputs — shown inline below the set row */}
      {showEffort && !done && (
        <div className="flex items-center gap-3 pb-2 pl-7 pr-2">
          <div className="flex items-center gap-1.5">
            <label className="text-[10px] font-semibold text-zinc-400 w-8">RPE</label>
            <input
              type="number"
              min="1" max="10"
              value={rpe}
              onChange={e => setRpe(e.target.value)}
              placeholder="1–10"
              className="w-12 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-1 text-center text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <label className="text-[10px] font-semibold text-zinc-400 w-6">RIR</label>
            <input
              type="number"
              min="0" max="5"
              value={rir}
              onChange={e => setRir(e.target.value)}
              placeholder="0–5"
              className="w-12 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-1 text-center text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400"
            />
          </div>
          <span className="text-[10px] text-zinc-400 italic">optional</span>
        </div>
      )}
    </div>
  )
}

// ─── Exercise card ────────────────────────────────────────────────────────────

interface SubstituteOption {
  exerciseId: string
  name: string
  target: string
  equipment: string
  reason: string
}

function ExerciseCard({ ex, workoutId, workoutEditable, gymSelectionKey, onUpdate, onRemove, onRefresh }: {
  ex: ExerciseData
  workoutId: string
  workoutEditable: boolean
  gymSelectionKey: string
  onUpdate: (restSeconds?: number, laCtx?: SetCompletionLACtx | null, round?: number) => void
  onRemove: (id: string) => void
  onRefresh: () => void
}) {
  const [collapsed, setCollapsed] = useState(false)
  const [showNotes, setShowNotes] = useState(false)
  const [notes, setNotes] = useState(ex.notes ?? '')
  const [savingNotes, setSavingNotes] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [substituting, setSubstituting] = useState(false)
  const [substituteOptions, setSubstituteOptions] = useState<SubstituteOption[] | null>(null)
  const [applyingSubId, setApplyingSubId] = useState<string | null>(null)
  const [substituteError, setSubstituteError] = useState('')
  const [substituteGym, setSubstituteGym] = useState<string | null>(null)
  const [savingSetIds, setSavingSetIds] = useState<string[]>([])
  const substituteRequest = useRef<AbortController | null>(null)
  useEffect(() => {
    substituteRequest.current?.abort()
    setSubstituteOptions(null)
    setSubstituteError('')
    setSubstituting(false)
    return () => substituteRequest.current?.abort()
  }, [gymSelectionKey])
  const addCounterRef = useRef(0)

  const [sets, setSets] = useState<SetData[]>(() =>
    ex.sets.length > 0 ? ex.sets : Array.from({ length: Math.max(1, ex.targetSets ?? 1) },
      (_, i) => makeBlankSet(i + 1, `pending-${i}`))
  )
  // Incrementing this key tells ProgressionRecommendation to re-fetch.
  // Call onPrescriptionChange() whenever the exercise prescription changes
  // (set count, target reps/weight, exercise swap) so the recommendation stays current.
  const [progRefreshKey, setProgRefreshKey] = useState(0)
  function onPrescriptionChange() { setProgRefreshKey(k => k + 1) }

  useEffect(() => {
    if (!isLiveActivityCapable()) return
    const loggedSets = new Map(ex.sets.filter(row => row.completed).map(row => [row.id, row]))
    setSets(current => {
      if (!current.some(row => !row.completed && loggedSets.has(row.id))) return current
      return current.map(row => row.completed ? row : loggedSets.get(row.id) ?? row)
    })
  }, [ex.sets])

  const trackingType: TrackingType = ex.trackingType ?? (
    ex.exercise?.equipment?.toLowerCase().includes('body weight') ? 'bodyweight' : 'strength'
  )

  const showWeight = trackingType === 'strength' || trackingType === 'assisted' || trackingType === 'carry'
  const showReps = trackingType === 'strength' || trackingType === 'bodyweight' || trackingType === 'assisted'
  const showDuration = trackingType === 'cardio' || trackingType === 'carry' || trackingType === 'isometric' || trackingType === 'intervals'
  const showDistance = supportsDistanceTracking(ex.exercise?.name, trackingType) || sets.some(row => row.targetDistanceM != null || row.actualDistanceM != null)
  const { unit, toDisplay } = useWeightUnit()
  const { unit: preferredDistanceUnit } = useDistanceUnit()
  const [distanceUnitOverride, setDistanceUnitOverride] = useState<AthleticDistanceUnit | null>(null)
  const distanceUnit = distanceUnitOverride ?? defaultAthleticDistanceUnit(ex.exercise?.name, trackingType, preferredDistanceUnit)
  const paceUnit = distanceUnit === 'km' || distanceUnit === 'mi' ? distanceUnit : preferredDistanceUnit
  const [changes, setChanges] = useState<Record<string, Draft>>({})
  const [undo, setUndo] = useState<{ source: string; before: Record<string, Draft> } | null>(null)
  const [progressive, setProgressive] = useState(false)
  const [step, setStep] = useState('5')
  const increment = progressive && Number.isFinite(Number(step)) ? Math.max(0, Number(step)) : 0
  const drafts = sets.map(row => changes[row.id] ?? initialDraft(row, toDisplay,
    ex.previousSession?.sets.find(old => old.setNumber === row.setNumber && old.setType === row.setType)))
  function edit(index: number, field: Field, value: string) {
    const source = sets[index].id
    const current = drafts[index]
    const edited = { ...current, [field]: value, manual: { ...current.manual, [field]: true } }
    const updated = drafts.slice()
    updated[index] = edited
    const following = fillFollowing(sets, updated, index, field, increment)
    const before = undo?.source === source ? undo.before : changes
    if (Object.keys(following).length || undo?.source === source) {
      setUndo({ source, before: { ...before, [source]: edited } })
    } else setUndo(null)
    setChanges({ ...changes, [source]: edited, ...following })
  }

  function changeProgression(enabled: boolean, amount: string) {
    setProgressive(enabled)
    setStep(amount)
    const index = sets.findIndex(s => !s.completed && s.setType === 'working')
    if (index < 0 || (enabled && !(Number(amount) > 0))) return
    const following = fillFollowing(sets, drafts, index, 'weight', enabled ? Number(amount) : 0)
    if (!Object.keys(following).length) return
    setUndo({ source: 'progression', before: undo?.source === 'progression' ? undo.before : changes })
    setChanges({ ...changes, ...following })
  }

  const addSet = () => {
    const row = makeBlankSet(sets.length + 1, `pending-add-${++addCounterRef.current}`)
    const last = drafts[drafts.length - 1]
    if (last && row.setType === sets[sets.length - 1].setType) {
      const weight = last.weight && increment ? String(Math.round((Number(last.weight) + increment) * 100) / 100) : last.weight
      setChanges({ ...changes, [row.id]: { weight, reps: last.reps } })
    }
    setUndo(null)
    setSets([...sets, row])
  }

  const handleComplete = (setId: string, updates: Partial<SetData> & { completed: boolean }) => {
    setUndo(null)
    const set = sets.find(row => row.id === setId)
    const laCtx = set && trackingType !== 'cardio' && trackingType !== 'intervals'
      ? { workoutExerciseId: ex.id, justCompletedSetNumber: set.setNumber }
      : null
    setSets(prev => {
      const next = prev.map(s => s.id === setId ? { ...s, ...updates } : s)
      const allDone = next.every(s => s.completed)
      if (allDone) recordBehaviorEvent(ex.exerciseId, 'exercise_completed', { workoutId })
      return next
    })
    onUpdate(set?.restSeconds ?? ex.restSeconds ?? 90, laCtx, set?.setNumber)
  }

  const hasLoggedSets = sets.some(row => row.completed || row.actualReps != null || row.actualWeightKg != null || row.actualDurationSeconds != null || row.actualDistanceM != null || row.rpe != null || row.rir != null)
  const canSwap = workoutEditable && isRepTracking(ex.trackingType) && !hasLoggedSets && !isCustomExerciseId(ex.exerciseId) && savingSetIds.length === 0 && !ex.sequencingGroup
  const handleSubstitute = async (useCoach = false) => {
    if (!canSwap) return
    substituteRequest.current?.abort()
    const request = new AbortController()
    substituteRequest.current = request
    setSubstituting(true)
    setSubstituteOptions(null)
    setSubstituteError('')
    setSubstituteGym(null)
    try {
      const res = useCoach
        ? await fetch('/api/v/substitute', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: request.signal,
            body: JSON.stringify({ exerciseId: ex.exerciseId }),
          })
        : await fetch(`/api/workouts/${workoutId}/exercises/${ex.id}/alternatives`, { cache: 'no-store', signal: request.signal })
      const data = await res.json() as { substitutes?: SubstituteOption[]; gymName?: string | null; error?: string }
      if (request.signal.aborted) return
      if (!res.ok) throw new Error(data.error === 'limit_reached' ? 'Coach V limit reached.' : data.error || 'Could not find alternatives.')
      setSubstituteOptions(data.substitutes ?? [])
      setSubstituteGym(data.gymName ?? null)
    } catch (error) {
      if (!request.signal.aborted) {
        setSubstituteError(error instanceof Error ? error.message : 'Could not find alternatives. Try again.')
        setSubstituteOptions([])
      }
    } finally {
      if (!request.signal.aborted) setSubstituting(false)
    }
  }

  const applySubstitute = async (newExerciseId: string) => {
    if (!canSwap || applyingSubId) return
    setApplyingSubId(newExerciseId)
    setSubstituteError('')
    try {
      const res = await fetch(`/api/workouts/${workoutId}/exercises/${ex.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newExerciseId, expectedExerciseId: ex.exerciseId }),
      })
      if (res.ok) {
        recordBehaviorEvent(ex.exerciseId, 'exercise_replaced', { workoutId, replacedBy: newExerciseId })
        setSubstituteOptions(null)
        onPrescriptionChange()
        onRefresh()
      } else {
        const data = await res.json().catch(() => ({})) as { error?: string }
        throw new Error(data.error || 'Could not swap exercise.')
      }
    } catch (error) {
      setSubstituteError(error instanceof Error ? error.message : 'Could not swap exercise. Try again.')
    } finally {
      setApplyingSubId(null)
    }
  }

  const handleSaveNotes = async () => {
    setSavingNotes(true)
    try {
      await fetch(`/api/workouts/${workoutId}/exercises/${ex.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes }),
      })
      setShowNotes(false)
    } finally {
      setSavingNotes(false)
    }
  }

  const handleRemove = async () => {
    if (!confirm(`Remove "${ex.exercise?.name ?? ex.exerciseId}" from this workout?`)) return
    setRemoving(true)
    try {
      const res = await fetch(`/api/workouts/${workoutId}/exercises/${ex.id}`, { method: 'DELETE' })
      if (res.ok) {
        recordBehaviorEvent(ex.exerciseId, 'exercise_removed', { workoutId })
        onRemove(ex.id)
      }
    } finally {
      setRemoving(false)
    }
  }

  const completedCount = sets.filter(s => s.completed).length

  const prev = ex.previousSession

  return (
    <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
      {/* Exercise header — two-row layout so names never truncate */}
      <div className="flex flex-col px-4 pt-3 pb-2 gap-1">

        {/* Row 1: thumbnail + exercise name + collapse chevron */}
        <div className="flex items-start gap-3">
          {/* Thumbnail is not a button — ExerciseMedia's play overlay handles its own click */}
          <div className="size-12 shrink-0 rounded-xl bg-zinc-50 dark:bg-zinc-800 overflow-hidden flex items-center justify-center mt-0.5">
            {ex.exercise && !isCustomExerciseId(ex.exerciseId) ? (
              <ExerciseMedia exerciseId={ex.exerciseId} exerciseName={ex.exercise.name} className="h-full w-full" showVideo videoModal />
            ) : (
              <Dumbbell className="size-5 text-zinc-300" />
            )}
          </div>
          {/* Collapse button — only wraps name + chevron, no nested buttons */}
          <button onClick={() => setCollapsed(c => !c)} className="flex items-start flex-1 min-w-0 text-left gap-2 py-0.5">
            <p className="flex-1 min-w-0 font-semibold text-sm text-zinc-900 dark:text-white leading-snug">
              {ex.exercise?.name ?? ex.exerciseId}
            </p>
            <div className="shrink-0 mt-0.5">
              {collapsed ? <ChevronDown className="size-4 text-zinc-300" /> : <ChevronUp className="size-4 text-zinc-300" />}
            </div>
          </button>
        </div>

        {/* Row 2: metadata + action icons + set count — left-aligned with name text */}
        {/* pl-[60px] = thumbnail 48px + gap-3 12px */}
        <div className="flex items-center gap-1 pl-[60px]">
          <div className="flex-1 min-w-0 mr-1">
            <p className="text-xs text-zinc-400 truncate leading-tight">
              {ex.exercise?.bodyPart} · {ex.exercise?.equipment}
            </p>
            {prev && (
              <p className="text-[11px] text-zinc-400 mt-0.5 leading-tight">
                Last {formatDate(prev.completedAt)} · {prev.sets.length} set{prev.sets.length !== 1 ? 's' : ''}
              </p>
            )}
          </div>
          {/* Action buttons */}
          <div className="flex items-center gap-0 shrink-0">
            <button
              onClick={() => setShowNotes(v => !v)}
              className={cn(
                'flex size-7 items-center justify-center rounded-full transition-colors',
                notes ? 'text-sky-400' : 'text-zinc-300 dark:text-zinc-600 hover:text-zinc-500'
              )}
              title="Exercise notes"
            >
              <MessageSquare className="size-3.5" />
            </button>
            {workoutEditable && isRepTracking(ex.trackingType) && !hasLoggedSets && !ex.sequencingGroup && !isCustomExerciseId(ex.exerciseId) && (
              <button
                onClick={() => void handleSubstitute()}
                disabled={substituting || !canSwap || !!applyingSubId}
                className="flex size-7 items-center justify-center rounded-full text-zinc-300 dark:text-zinc-600 hover:text-indigo-400 transition-colors"
                aria-label="Find exercise alternatives"
                 title="Find alternatives"
              >
                {substituting ? <Loader2 className="size-3.5 animate-spin" /> : <Shuffle className="size-3.5" />}
              </button>
            )}
            <button
              onClick={handleRemove}
              disabled={removing}
              className="flex size-7 items-center justify-center rounded-full text-zinc-200 dark:text-zinc-700 hover:text-red-400 transition-colors"
              title="Remove exercise"
            >
              {removing ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            </button>
          </div>
          {/* Set count */}
          <span className={cn(
            'text-xs font-semibold tabular-nums transition-colors ml-0.5 shrink-0',
            completedCount > 0 && completedCount === sets.length
              ? 'text-emerald-500'
              : 'text-zinc-400'
          )}>
            {completedCount}/{sets.length}
          </span>
        </div>

      </div>

      {/* Notes editor */}
      {showNotes && (
        <div className="px-4 pb-3 border-t border-zinc-50 dark:border-zinc-800">
          <p className="text-[10px] font-semibold text-zinc-400 mt-2 mb-1">EXERCISE NOTES</p>
          {prev?.notes && (
            <p className="text-xs text-zinc-400 italic mb-1">Last session: {prev.notes}</p>
          )}
          <div className="flex gap-2">
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="e.g. Keep elbows tucked, felt strong today"
              rows={2}
              className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400 resize-none"
            />
            <div className="flex flex-col gap-1">
              <button
                onClick={handleSaveNotes}
                disabled={savingNotes}
                className="flex size-8 items-center justify-center rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 hover:opacity-90 disabled:opacity-50"
              >
                {savingNotes ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
              </button>
              <button
                onClick={() => { setShowNotes(false); setNotes(ex.notes ?? '') }}
                className="flex size-8 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Substitute options panel */}
      {substituteOptions !== null && (
        <div className="px-4 pb-3 border-t border-zinc-50 dark:border-zinc-800">
          <div className="mt-2 flex items-center justify-between mb-2">
            <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wide">Alternatives{ substituteGym ? ` · ${substituteGym}` : '' }</p>
            <button onClick={() => { setSubstituteOptions(null); setSubstituteError('') }} className="text-zinc-300 hover:text-zinc-500">
              <X className="size-3.5" />
            </button>
          </div>
          <div className="space-y-1.5">
            <p className="text-[11px] text-zinc-500 mb-2">Swap for this workout only. The original planned load will be cleared.</p>
            {substituteError && <p role="alert" className="text-xs text-red-500">{substituteError}</p>}
            {substituteOptions.length === 0 && !substituteError && <p className="text-xs text-zinc-500">No close matches found. Try Coach V or add another exercise.</p>}
            {substituteOptions.map(opt => (
              <button
                key={opt.exerciseId}
                onClick={() => applySubstitute(opt.exerciseId)}
                disabled={applyingSubId !== null || !canSwap}
                className="w-full text-left rounded-xl border border-zinc-100 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2.5 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors disabled:opacity-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-zinc-900 dark:text-white">{opt.name}</p>
                  {applyingSubId === opt.exerciseId && <Loader2 className="size-3.5 animate-spin text-indigo-400 shrink-0" />}
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5 capitalize">{opt.target} · {opt.equipment}</p>
                <p className="text-[11px] text-zinc-400 mt-0.5 italic">{opt.reason}</p>
              </button>
            ))}
            <button type="button" disabled={substituting || !canSwap || !!applyingSubId}
              onClick={() => void handleSubstitute(true)}
              className="py-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400 disabled:opacity-50">
              Ask Coach V for more alternatives
            </button>
          </div>
        </div>
      )}

      {!collapsed && (
        <div className="px-4 pb-3 border-t border-zinc-50 dark:border-zinc-800">
          {/* Previous session per-set data */}
          {prev && prev.sets.length > 0 && (
            <div className="mt-2 mb-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 px-3 py-2">
              <p className="text-[10px] font-semibold text-zinc-400 mb-1.5">LAST — {formatDate(prev.completedAt)}</p>
              <div className="space-y-0.5">
                {prev.sets.map(s => (
                  <div key={s.setNumber} className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                    <span className="w-4 text-center text-zinc-300 shrink-0">{s.setNumber}</span>
                    <span>{formatSetSummary(s, trackingType, kg => `${toDisplay(kg)} ${unit}`, distanceUnit)}</span>
                    {s.rpe != null && <span className="text-zinc-300">RPE {s.rpe}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {workoutEditable && (
            <ProgressionRecommendation
              workoutExerciseId={ex.id}
              exerciseId={ex.exerciseId}
              displayWeight={toDisplay}
              weightUnit={unit}
              active={workoutEditable}
              refreshKey={progRefreshKey}
              onApplied={result => {
                const newChanges: Record<string, Draft> = { ...changes }
                sets.forEach((set, i) => {
                  if (set.completed || set.setType !== 'working') return
                  const current = drafts[i]
                  const patch: Draft = { ...current }
                  if (result.suggestedWeightKg != null) {
                    patch.weight = toDisplay(result.suggestedWeightKg)
                  }
                  if (result.suggestedReps != null) {
                    patch.reps = String(result.suggestedReps)
                  }
                  newChanges[set.id] = patch
                })
                setChanges(newChanges)
              }}
            />
          )}
          {showWeight && showReps && sets.every(s => s.targetWeightKg == null) && (
            <div className="flex items-center gap-2 text-xs py-1">
              <label><input type="checkbox" checked={progressive} onChange={e => changeProgression(e.target.checked, step)} /> Progressive</label>
              {progressive && <label>+ <input aria-label="Weight increment" className="w-14 rounded border bg-transparent p-1" type="number" min="0" step="any" value={step} onChange={e => changeProgression(true, e.target.value)} /> {unit} per set</label>}
            </div>
          )}
          {showDistance && <div className="flex items-center justify-end gap-2 text-xs text-zinc-500 pb-1">Distance <DistanceUnitSelect label={`${ex.exercise?.name ?? 'Exercise'} distance unit`} unit={distanceUnit} onChange={setDistanceUnitOverride} /></div>}
          {/* Today's sets headers */}
          <div className="flex items-center gap-1.5 py-2 border-b border-zinc-50 dark:border-zinc-800/50 mb-0.5">
            <span className="w-5 text-[10px] font-bold text-zinc-400 text-center tracking-wider">SET</span>
            {showWeight && <span className="w-14 text-[10px] font-bold text-zinc-400 text-center tracking-wider">{unit.toUpperCase()}</span>}
            {showReps && <span className="w-14 text-[10px] font-bold text-zinc-400 text-center tracking-wider">REPS</span>}
            {showDuration && <span className="w-14 text-[10px] font-bold text-zinc-400 text-center tracking-wider">SEC</span>}
            {showDistance && <span className="w-20 text-[10px] font-bold text-zinc-400 text-center tracking-wider">{distanceUnit.toUpperCase()}</span>}
          </div>

          {sets.map((s, i) => (
            <SetRow
              draft={drafts[i]}
              edit={(field, value) => edit(i, field, value)}
              key={s.id}
              set={s}
              exerciseId={ex.id}
              workoutId={workoutId}
              onComplete={handleComplete}
              trackingType={trackingType}
              exerciseName={ex.exercise?.name}
              distanceUnit={distanceUnit}
              paceUnit={paceUnit}
              swapBusy={!!applyingSubId}
              onSavingChange={(id, saving) => setSavingSetIds(current => saving ? [...new Set([...current, id])] : current.filter(item => item !== id))}
            />
          ))}

          {undo && <button className="py-2 text-xs text-emerald-600 dark:text-emerald-400" onClick={() => {
            setChanges(undo.before)
            setUndo(null)
          }}>Undo autofill</button>}
          <button
            onClick={addSet}
            className="mt-2 flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors"
          >
            <Plus className="size-3.5" />
            Add set
          </button>
        </div>
      )}
    </div>
  )
}

// ─── Duration target picker ───────────────────────────────────────────────────

const DURATION_PRESETS = [
  { label: '15m', value: 15 },
  { label: '30m', value: 30 },
  { label: '45m', value: 45 },
  { label: '60m', value: 60 },
  { label: '∞', value: null },
]

function DurationTarget({ current, workoutId, onChange }: {
  current: number | null
  workoutId: string
  onChange: (v: number | null) => void
}) {
  const [saving, setSaving] = useState(false)

  const handleSelect = async (val: number | null) => {
    if (val === current) return
    setSaving(true)
    try {
      await fetch(`/api/workouts/${workoutId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ durationTargetMinutes: val }),
      })
      onChange(val)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      <Timer className="size-3.5 text-zinc-400 shrink-0" />
      <div className="flex gap-1">
        {DURATION_PRESETS.map(p => (
          <button
            key={String(p.value)}
            onClick={() => handleSelect(p.value)}
            disabled={saving}
            className={cn(
              'rounded-lg px-2 py-0.5 text-xs font-medium transition-colors',
              current === p.value
                ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                : 'text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-600 dark:hover:text-zinc-300'
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
    </div>
  )
}

// ─── Workout notes ────────────────────────────────────────────────────────────

function WorkoutNotes({ workoutId, initial }: { workoutId: string; initial: string | null }) {
  const [open, setOpen] = useState(!!initial)
  const [text, setText] = useState(initial ?? '')
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    setSaving(true)
    try {
      await fetch(`/api/workouts/${workoutId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: text }),
      })
    } finally {
      setSaving(false)
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 text-sm text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors"
      >
        <MessageSquare className="size-4" />
        Add workout notes
      </button>
    )
  }

  return (
    <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Workout notes</p>
        <button onClick={() => setOpen(false)} className="text-zinc-300 hover:text-zinc-500">
          <X className="size-4" />
        </button>
      </div>
      <textarea
        value={text}
        onChange={e => setText(e.target.value)}
        onBlur={handleSave}
        placeholder="How did it feel? Anything to remember next time?"
        rows={3}
        className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400 resize-none"
      />
      <button
        onClick={handleSave}
        disabled={saving}
        className="mt-2 flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 disabled:opacity-50"
      >
        {saving && <Loader2 className="size-3 animate-spin" />}
        Save notes
      </button>
    </div>
  )
}

// ─── Completed workout card ───────────────────────────────────────────────────

function CompletedCard({ workout }: { workout: WorkoutData }) {
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  const formatElapsedLocal = (s: number) => {
    const m = Math.floor(s / 60); const sec = s % 60
    return `${m}:${String(sec).padStart(2, '0')}`
  }

  // Compute muscles from the completed exercises.
  // we.exercise is populated by resolveExerciseMeta in the API (covers ymv: IDs).
  // secondaryMuscles falls back to ExDB lookup; ymv: exercises have none.
  const primaryMuscles = [...new Set(
    workout.exercises.flatMap(we => {
      const target = we.exercise?.target ?? getExerciseById(we.exerciseId)?.target
      return target ? [target] : []
    })
  )]
  const primarySet = new Set(primaryMuscles)
  const secondaryMuscles = [...new Set(
    workout.exercises.flatMap(we => {
      return getExerciseById(we.exerciseId)?.secondaryMuscles ?? []
    })
  )].filter(m => m && !primarySet.has(m))

  const handleSaveAsTemplate = async () => {
    setSaving(true)
    try {
      const res = await fetch(`/api/workouts/${workout.id}/save-as-template`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: workout.title }),
      })
      if (res.ok) setSaved(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-8 rounded-2xl border border-emerald-200 dark:border-emerald-800/30 bg-emerald-50 dark:bg-emerald-900/10 p-6 text-center">
      <CheckCircle2 className="size-10 text-emerald-500 mx-auto mb-3" />
      <p className="font-black text-zinc-900 dark:text-white text-lg mb-1">Workout complete!</p>
      {workout.durationSeconds && (
        <p className="text-sm text-zinc-500">Duration: {formatElapsedLocal(workout.durationSeconds)}</p>
      )}
      {primaryMuscles.length > 0 && (
        <div className="mt-3 text-left rounded-xl bg-white/60 dark:bg-zinc-900/50 border border-emerald-100 dark:border-emerald-900/30 px-3 py-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">Muscles trained</p>
          <div className="flex flex-wrap gap-1">
            {primaryMuscles.map(m => (
              <span key={m} className="rounded-full bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200 px-2 py-0.5 text-[11px] font-medium capitalize">
                {m.replace(/-/g, ' ')}
              </span>
            ))}
          </div>
          {secondaryMuscles.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 mt-1">
              <span className="text-[9px] text-zinc-400 uppercase tracking-wide">also:</span>
              {secondaryMuscles.slice(0, 5).map(m => (
                <span key={m} className="rounded-full bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400 px-2 py-0.5 text-[11px] font-medium capitalize">
                  {m.replace(/-/g, ' ')}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="flex gap-2 mt-4">
        <Link href="/training" className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 py-2.5 text-sm font-semibold text-zinc-700 dark:text-zinc-300 text-center hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors">
          Training
        </Link>
        <Link href="/coach" className="flex-1 rounded-xl bg-zinc-900 dark:bg-white py-2.5 text-sm font-semibold text-white dark:text-zinc-900 text-center hover:opacity-90 transition-opacity">
          Ask Coach
        </Link>
      </div>
      <button
        onClick={handleSaveAsTemplate}
        disabled={saving || saved}
        className="mt-3 flex items-center gap-1.5 mx-auto text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 disabled:opacity-50 transition-colors"
      >
        {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
        {saved ? '✓ Saved as template' : 'Save as template'}
      </button>
    </div>
  )
}

// ─── Active workout session ───────────────────────────────────────────────────

export default function WorkoutPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { unit } = useWeightUnit()
  const [workout, setWorkout] = useState<WorkoutData | null>(null)
  const [loading, setLoading] = useState(true)
  const [completing, setCompleting] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [completedSets, setCompletedSets] = useState(0)
  const [showShortenModal, setShowShortenModal] = useState(false)
  const [restTimer, setRestTimer] = useState<(RestCountdown & { workoutId: string }) | null>(null)
  const [showAddExercise, setShowAddExercise] = useState(false)
  const [addingExercise, setAddingExercise] = useState(false)
  const [activeEquipmentStrings, setActiveEquipmentStrings] = useState<string[]>([])
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const liveActivityStartedRef = useRef(false)
  const workoutFetchRef = useRef(0)


  const fetchWorkout = useCallback(() => {
    const requestId = ++workoutFetchRef.current
    fetch(`/api/workouts/${id}`, { cache: 'no-store' })
      .then(res => res.ok ? res.json() as Promise<{ workout: WorkoutData }> : null)
      .then(async data => {
        if (!data || requestId !== workoutFetchRef.current) return
        let currentWorkout = data.workout
        if (currentWorkout.status === 'planned') {
          const started = await fetch(`/api/workouts/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'in_progress' }),
          })
          if (started.ok) {
            currentWorkout = { ...currentWorkout, status: 'in_progress', startedAt: new Date().toISOString() }
          }
        }
        if (requestId !== workoutFetchRef.current) return
        setWorkout(currentWorkout)
        setCompletedSets(currentWorkout.exercises.reduce(
          (total, exercise) => total + exercise.sets.filter(set => set.completed).length, 0,
        ))
        if (currentWorkout.status === 'in_progress') {
          // Sync rest timer — prefer a deadline stored by CompleteSetIntent (Lock
          // Screen tap) over localStorage so both surfaces use the same deadline.
          void (async () => {
            const liveRest = await getLiveActivityRestState()
            const saved = readRestCountdown(id)
            const liveRestEndsAt = liveRest.workoutId === id ? liveRest.restEndsAt : undefined

            if (liveRestEndsAt && liveRestEndsAt > Date.now() &&
                liveRestEndsAt > (saved?.endsAt ?? 0)) {
              const synced = { seconds: Math.ceil((liveRestEndsAt - Date.now()) / 1000), endsAt: liveRestEndsAt }
              saveRestCountdown(id, synced)
              setRestTimer({ ...synced, workoutId: id })
            } else {
              setRestTimer(current => current?.workoutId === id ? current : saved && { ...saved, workoutId: id })
            }
          })()

          void (async () => {
            if (!liveActivityStartedRef.current && !(await isLiveActivityEnabled())) return
            const supabase = createSupabaseBrowserClient()
            const { data: { session } } = await supabase.auth.getSession()
            if (session?.access_token) await storeLiveActivityToken(session.access_token)
            if (liveActivityStartedRef.current) return

            const laExercises = currentWorkout.exercises as unknown as LAExercise[]
            const state = buildActiveSetState(currentWorkout, laExercises)
            if (state) {
              const activityId = await startLiveActivity(state)
              if (activityId) liveActivityStartedRef.current = true
            }
          })()
        }
      })
      .catch(() => null)
      .finally(() => {
        if (requestId === workoutFetchRef.current) setLoading(false)
      })
  }, [id])

  useEffect(() => { fetchWorkout() }, [fetchWorkout])

  useEffect(() => {
    if (!isLiveActivityCapable()) return
    if (workout?.status !== 'in_progress') return

    const resume = App.addListener('resume', fetchWorkout)
    const logged = onLiveActivitySetCompleted(workout.id, fetchWorkout)
    return () => {
      void resume.then(listener => listener.remove()).catch(() => {})
      void logged.then(remove => remove())
    }
  }, [fetchWorkout, workout?.id, workout?.status])

  useEffect(() => {
    if (!workout?.startedAt || workout.status === 'completed') return
    const start = new Date(workout.startedAt).getTime()
    const tick = () => setElapsed(Math.floor((Date.now() - start) / 1000))
    tick()
    intervalRef.current = setInterval(tick, 1000)
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [workout?.startedAt, workout?.status])

  const formatElapsed = (s: number) => {
    const m = Math.floor(s / 60)
    const sec = s % 60
    return `${m}:${String(sec).padStart(2, '0')}`
  }

  const handleFinish = async () => {
    if (!workout) return
    setCompleting(true)
    try {
      const response = await fetch(`/api/workouts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'completed' }),
      })
      if (response.ok) {
        saveRestCountdown(id, null)
        void endLiveActivity(id, { isFinished: true })
        liveActivityStartedRef.current = false
      }
      if (intervalRef.current) clearInterval(intervalRef.current)
      router.push('/training')
    } finally {
      setCompleting(false)
    }
  }

  const handleRemoveExercise = (exerciseId: string) => {
    setWorkout(w => w ? { ...w, exercises: w.exercises.filter(e => e.id !== exerciseId) } : w)
  }

  const handleAddExercise = async (ex: ExerciseMeta) => {
    if (!workout) return
    setShowAddExercise(false)
    setAddingExercise(true)
    try {
      const res = await fetch(`/api/workouts/${id}/exercises`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exerciseId: ex.id }),
      })
      if (res.ok) {
        recordBehaviorEvent(ex.id, 'exercise_added', { workoutId: id })
        fetchWorkout()
      }
    } finally {
      setAddingExercise(false)
    }
  }

  const restartRest = (seconds: number) => {
    const countdown = startRestCountdown(seconds)
    saveRestCountdown(id, countdown)
    setRestTimer({ ...countdown, workoutId: id })
    return countdown
  }

  const changeRestDuration = (seconds: number) => {
    const countdown = restartRest(seconds)
    if (liveActivityStartedRef.current) void updateLiveActivityRest(id, countdown.endsAt)
  }

  const dismissRest = () => {
    saveRestCountdown(id, null)
    setRestTimer(null)
    if (liveActivityStartedRef.current) void updateLiveActivityRest(id)
  }

  const handleSetCompleted = (restSeconds?: number, laCtx?: SetCompletionLACtx | null, current?:ExerciseData, round?:number) => {
    if(workout && current && groupId(current) && round != null) {
      const exercises=workout.exercises.map(item=>item.id!==current.id?item:{
        ...item, sets:item.sets.map(s=>s.setNumber===round?{...s,completed:true}:s)
      })
      const flow=nextInGroup(exercises,current)
      if(flow) {
        setWorkout({...workout,exercises})
        const nextId=flow.next?.row.id
        if(nextId) document.getElementById('exercise-'+nextId)?.scrollIntoView({block:'start',behavior:'smooth'})
        if(!flow.rest){
          setCompletedSets(c=>c+1)
          if(restTimer) dismissRest()
          if(liveActivityStartedRef.current){
            const state=buildActiveSetState(workout,exercises as unknown as LAExercise[])
            if(state) void updateLiveActivity(state)
          }
          return
        }
        restSeconds = groupedRoundRest(exercises, current, round) ?? 0
      }
    }
    setCompletedSets(c => c + 1)
    if (restSeconds === 0 && workout?.status === 'in_progress') {
      if (restTimer) dismissRest()
      if (liveActivityStartedRef.current && current && round != null) {
        const exercises = workout.exercises.map(item => item.id !== current.id ? item : {
          ...item, sets: item.sets.map(s => s.setNumber === round ? {...s, completed: true} : s),
        })
        const state = buildActiveSetState(workout, exercises as unknown as LAExercise[])
        if (state) void updateLiveActivity(state)
      }
    }
    if (restSeconds && workout?.status === 'in_progress') {
      const countdown = restartRest(restSeconds)
      if (!liveActivityStartedRef.current) return
      if (laCtx) {
        const laExercises = workout.exercises as unknown as LAExercise[]
        const restingState = buildRestingState(
          workout, laExercises,
          laCtx.workoutExerciseId,
          laCtx.justCompletedSetNumber,
          countdown.endsAt, restSeconds,
        )
        void updateLiveActivity(restingState)
      } else {
        void updateLiveActivityRest(id, countdown.endsAt)
      }
    }
  }

  const targetMinutes = workout?.durationTargetMinutes
  const elapsedMinutes = Math.floor(elapsed / 60)
  const targetProgress = targetMinutes ? Math.min(elapsedMinutes / targetMinutes, 1) : null
  const minutesLeft = targetMinutes ? Math.max(targetMinutes - elapsedMinutes, 0) : null
  const activeRest = workout?.status === 'in_progress' && restTimer?.workoutId === id ? restTimer : null

  if (loading) return (
    <div className="flex h-screen items-center justify-center">
      <Loader2 className="size-6 animate-spin text-zinc-400" />
    </div>
  )

  if (!workout) return (
    <div className="mx-auto max-w-2xl px-4 py-8 text-center">
      <p className="text-zinc-500">Workout not found.</p>
      <Link href="/training" className="mt-4 inline-block text-sm text-zinc-400 underline">Back to Training</Link>
    </div>
  )

  const totalSets = workout.exercises.reduce((n, ex) => n + Math.max(ex.sets.length, ex.targetSets ?? 1), 0)

  return (
    <div className={cn("mx-auto max-w-2xl px-4 pt-6 pb-28 md:px-8 md:pb-10", activeRest && 'pb-72')}>

      {/* Header */}
      <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-emerald-500 bg-zinc-900/80 backdrop-blur-sm px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link href="/training" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors">
            <ArrowLeft className="size-4 text-white" />
          </Link>
          <div className="min-w-0">
            <h1 className="font-black text-lg text-white truncate">{workout.title}</h1>
            {workout.status === 'in_progress' && (
              <p className="text-xs text-zinc-300">
                {formatElapsed(elapsed)}
                {targetMinutes && minutesLeft != null && (
                  <span className={cn('ml-1.5', minutesLeft <= 5 ? 'text-amber-500' : '')}>
                    · {minutesLeft}m left
                  </span>
                )}
                {totalSets > 0 && ` · ${completedSets}/${totalSets} sets`}
              </p>
            )}
            {workout.status === 'completed' && (
              <p className="text-xs text-emerald-500 font-medium">Completed</p>
            )}
          </div>
        </div>

        {workout.status === 'in_progress' && workout.exercises.length > 1 && (
          <button
            onClick={() => setShowShortenModal(true)}
            className="shrink-0 flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400 px-3 py-2 text-sm font-medium hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
            title="Shorten with V"
          >
            <Scissors className="size-3.5" />
            <span className="hidden sm:inline">Shorten</span>
          </button>
        )}
        {workout.status !== 'completed' && (
          <button
            onClick={handleFinish}
            disabled={completing}
            className="shrink-0 flex items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-4 py-2 text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {completing ? <Loader2 className="size-4 animate-spin" /> : null}
            Finish
          </button>
        )}
      </div>

      {workout.status === 'in_progress' && <GymSelector onEquipmentChange={setActiveEquipmentStrings} />}

      {/* Duration target progress bar */}
      {targetProgress !== null && workout.status === 'in_progress' && (
        <div className="mb-4 h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
          <div
            className={cn(
              'h-full rounded-full transition-all duration-1000',
              targetProgress >= 1 ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-zinc-500'
            )}
            style={{ width: `${targetProgress * 100}%` }}
          />
        </div>
      )}

      {/* Duration target selector */}
      {workout.status === 'in_progress' && (
        <div className="mb-5">
          <DurationTarget
            current={workout.durationTargetMinutes}
            workoutId={workout.id}
            onChange={val => setWorkout(w => w ? { ...w, durationTargetMinutes: val } : w)}
          />
        </div>
      )}

      {/* Exercises */}
      {workout.exercises.length === 0 ? (
        <div className="flex flex-col items-center py-16 text-center">
          <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-zinc-800">
            <Dumbbell className="size-6 text-zinc-400" />
          </div>
          <p className="font-semibold text-zinc-900 dark:text-white mb-1">No exercises yet</p>
          <p className="text-sm text-zinc-400">This workout has no exercises.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {workout.exercises.map(ex => {
            const members=groupId(ex)?workout.exercises.filter(item=>groupId(item)===groupId(ex)):[]
            const next=members.length>1?nextInGroup(members,ex)?.next:null
            return <div key={ex.id} id={'exercise-'+ex.id} className="scroll-mt-24">
            {members.length>1 && <p className="mb-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">
              {groupLabel(members.length)} · {members.indexOf(ex)+1}/{members.length} · {next ? 'Round '+next.round+' · '+(next.row.id===ex.id?'Up next':next.row.exercise?.name??'Next exercise'):'Complete'}
            </p>}
            <ExerciseCard
              key={ex.id + ':' + ex.exerciseId}
              ex={ex}
              workoutEditable={workout.status === 'in_progress' || workout.status === 'planned'}
              gymSelectionKey={activeEquipmentStrings.join(',')}
              workoutId={workout.id}
              onUpdate={(seconds,ctx,round)=>handleSetCompleted(seconds,ctx,ex,round)}
              onRemove={handleRemoveExercise}
              onRefresh={fetchWorkout}
            />
            </div>
          })}
        </div>
      )}

      {/* Workout notes + finish */}
      {workout.status === 'in_progress' && (
        <div className="mt-4 flex justify-center">
          <button
            onClick={() => setShowAddExercise(true)}
            disabled={addingExercise}
            className="flex items-center gap-2 rounded-2xl border-2 border-dashed border-zinc-200 dark:border-zinc-700 px-6 py-3 text-sm font-medium text-zinc-400 hover:border-zinc-400 hover:text-zinc-600 dark:hover:border-zinc-500 dark:hover:text-zinc-300 transition-colors"
          >
            {addingExercise ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            Add exercise
          </button>
        </div>
      )}

      {workout.status !== 'completed' && (
        <div className="mt-6 space-y-4">
          <WorkoutNotes workoutId={workout.id} initial={workout.notes} />

          <button
            onClick={handleFinish}
            disabled={completing}
            className="w-full flex items-center justify-center gap-2 rounded-2xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 py-4 font-black text-base hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {completing ? <Loader2 className="size-5 animate-spin" /> : <CheckCircle2 className="size-5" />}
            Finish Workout
          </button>
        </div>
      )}

      {workout.status === 'completed' && (
        <CompletedCard workout={workout} />
      )}

      {activeRest && (
        <RestTimer
          key={activeRest.endsAt}
          countdown={activeRest}
          onRestart={changeRestDuration}
          onDismiss={dismissRest}
        />
      )}

      {showAddExercise && (
        <>
          <div className="fixed inset-0 z-40 bg-black/60 md:hidden" onClick={() => setShowAddExercise(false)} />
          <ExercisePicker
            title="Add exercise"
            onSelect={handleAddExercise}
            onClose={() => setShowAddExercise(false)}
            selectedIds={new Set(workout.exercises.map(e => e.exerciseId))}
            activeEquipmentStrings={activeEquipmentStrings.length > 0 ? activeEquipmentStrings : undefined}
          />
        </>
      )}

      <ShortenModal
        open={showShortenModal}
        onOpenChange={setShowShortenModal}
        workoutId={workout.id}
        onShortened={fetchWorkout}
      />
    </div>
  )
}
