'use client'

import { cleanGroups, groupId, groupLabel, toggleLink } from '@/lib/training/groups'
import { commitDraftCount, resizeSets } from '@/lib/training/numeric-input-draft'

const MAX_ROUNDS = 50
import { useId, useRef, useState } from 'react'
import { useWeightUnit } from '@/lib/hooks/use-weight-unit'
import Link from 'next/link'
import { ArrowLeft, ArrowLeftRight, Plus, Trash2, Copy, Loader2, Calendar } from 'lucide-react'
import { cn } from '@/lib/utils'
import ExercisePicker from '@/components/training/ExercisePicker'
import type { ExerciseMeta } from '@/lib/exercises'
import { formatProgramTarget } from '@/lib/training/format'
import { resolveExercisePrescriptionForWeek, type PersistedWeekProgression } from '@/lib/training/prescription'
import { useDistanceUnit } from '@/lib/hooks/use-distance-unit'
import { DistanceInput, DistanceUnitSelect } from '@/components/training/DistanceInput'
import { defaultAthleticDistanceUnit, supportsDistanceTracking } from '@/lib/training/athletic-classification'
import { distanceLabel, validDistanceM, type AthleticDistanceUnit } from '@/lib/training/distance'
import { replacementTrackingType } from '@/lib/training/exercise-alternatives'
import {
  quickEntryToSets,
  defaultPrescription,
  prescriptionFromSets,
  setsForExerciseSwap,
  WEEKDAY_FULL,
  type QuickPrescription,
  type ProgramSetInput,
} from '@/lib/training/program-scheduling'

export interface ProgramSet {
  setNumber: number
  setType: 'warmup' | 'working' | 'amrap'
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetWeightKg: number | null
  targetDurationSeconds: number | null
  targetDistanceM: number | null
  restSeconds: number | null
  notes: string | null
}

export interface ProgramExercise {
  key: string
  exerciseId: string
  exercise: ExerciseMeta | null
  trackingType: 'strength' | 'bodyweight' | 'assisted' | 'cardio' | 'carry' | 'isometric' | 'intervals'
  notes: string
  restSeconds: number | null
  sets: ProgramSet[]
  sequencingGroup?: string | null
  sequencingMode?: string | null
  weekProgressions?: PersistedWeekProgression[]
}

export interface ProgramDay {
  key: string
  name: string
  weekday: number | null
  focus: string
  exercises: ProgramExercise[]
}

export function defaultSet(n: number): ProgramSet {
  return {
    setNumber: n,
    setType: 'working',
    targetRepsMin: 8,
    targetRepsMax: 12,
    targetWeightKg: null,
    targetDurationSeconds: null,
    targetDistanceM: null,
    restSeconds: 90,
    notes: null,
  }
}

export function inferTrackingType(ex: ExerciseMeta): ProgramExercise['trackingType'] {
  if (ex.trackingType) return ex.trackingType as ProgramExercise['trackingType']
  return replacementTrackingType(ex)
}

function toSetInput(s: ProgramSet): ProgramSetInput {
  return {
    setNumber: s.setNumber,
    setType: s.setType,
    targetRepsMin: s.targetRepsMin,
    targetRepsMax: s.targetRepsMax,
    targetWeightKg: s.targetWeightKg,
    targetDurationSeconds: s.targetDurationSeconds,
    targetDistanceM: s.targetDistanceM,
    restSeconds: s.restSeconds,
  }
}

function fromSetInput(s: ProgramSetInput): ProgramSet {
  return { ...s, notes: null }
}

// ─── PrescriptionEditor ────────────────────────────────────────────────────────

function PrescriptionEditor({
  prescription,
  onChange,
  trackingType,
  exKey,
  setsDraftMap,
  showDistance,
  distanceUnit,
}: {
  showDistance: boolean
  distanceUnit: AthleticDistanceUnit
  prescription: QuickPrescription
  onChange: (p: QuickPrescription) => void
  trackingType: string
  exKey?: string
  setsDraftMap?: React.MutableRefObject<Record<string, string | null>>
}) {
  const showWeight = ['strength', 'assisted', 'carry'].includes(trackingType)
  const showReps = ['strength', 'bodyweight', 'assisted'].includes(trackingType)
  const showDuration = ['cardio', 'carry', 'isometric', 'intervals'].includes(trackingType)
  const showMinutes = trackingType === 'cardio' || trackingType === 'intervals'
  const duration = prescription.duration ?? 0
  const minutes = Math.floor(duration / 60)
  const seconds = showMinutes ? duration % 60 : duration

  const [setsDraft, setSetsDraft] = useState<string | null>(null)

  const u = <K extends keyof QuickPrescription>(field: K, value: QuickPrescription[K]) =>
    onChange({ ...prescription, [field]: value })
  const { unit, toDisplay, fromInput } = useWeightUnit()
  const durationInputClass = 'w-14 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1.5 text-xs text-center text-zinc-900 dark:text-white focus:outline-none'

  function commitSets(draft: string | null) {
    const committed = commitDraftCount(draft, prescription.sets, 1, 20)
    if (committed !== prescription.sets) u('sets', committed)
    if (exKey && setsDraftMap) setsDraftMap.current[exKey] = null
    setSetsDraft(null)
  }

  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <input
            type="number"
            min={1}
            max={20}
            value={setsDraft ?? String(prescription.sets)}
            onChange={e => {
              if (exKey && setsDraftMap) setsDraftMap.current[exKey] = e.target.value
              setSetsDraft(e.target.value)
            }}
            onBlur={() => commitSets(setsDraft)}
            onKeyDown={e => { if (e.key === 'Enter') { commitSets(setsDraft); e.currentTarget.blur() } }}
            onFocus={e => e.currentTarget.select()}
            className="w-12 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1.5 text-xs text-center text-zinc-900 dark:text-white focus:outline-none"
          />
          <span className="text-xs text-zinc-400">sets</span>
        </div>
        {showReps && (
          <div className="flex items-center gap-1">
            <input
              type="number"
              min={1}
              value={prescription.repsMin ?? ''}
              onChange={e => u('repsMin', e.target.value ? parseInt(e.target.value) : null)}
              onFocus={e => e.currentTarget.select()}
              placeholder="8"
              className="w-10 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-1 py-1.5 text-xs text-center text-zinc-900 dark:text-white focus:outline-none"
            />
            <span className="text-xs text-zinc-300">–</span>
            <input
              type="number"
              min={1}
              value={prescription.repsMax ?? ''}
              onChange={e => u('repsMax', e.target.value ? parseInt(e.target.value) : null)}
              onFocus={e => e.currentTarget.select()}
              placeholder="12"
              className="w-10 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-1 py-1.5 text-xs text-center text-zinc-900 dark:text-white focus:outline-none"
            />
            <span className="text-xs text-zinc-400">reps</span>
          </div>
        )}
        {showDuration && (
          <div className="flex items-center gap-1">
            {showMinutes && (
              <>
                <input
                  type="number"
                  inputMode="numeric"
                  aria-label="Duration minutes"
                  min={0}
                  value={prescription.duration === null ? '' : minutes}
                  onChange={e => u('duration', (Math.max(0, parseInt(e.target.value, 10) || 0) * 60 + seconds) || null)}
                  onFocus={e => e.currentTarget.select()}
                  placeholder="0"
                  className={durationInputClass}
                />
                <span className="text-xs text-zinc-400">min</span>
              </>
            )}
            <input
              type="number"
              inputMode="numeric"
              aria-label="Duration seconds"
              min={showMinutes ? 0 : 1}
              max={showMinutes ? 59 : undefined}
              value={prescription.duration === null ? '' : seconds}
              onChange={e => {
                const amount = Math.max(0, parseInt(e.target.value, 10) || 0)
                u('duration', (showMinutes ? minutes * 60 + Math.min(amount, 59) : amount) || null)
              }}
              onFocus={e => e.currentTarget.select()}
              placeholder="0"
              className={durationInputClass}
            />
            <span className="text-xs text-zinc-400">sec</span>
          </div>
        )}
        {showDistance && (
          <div className="flex items-center gap-1">
            <DistanceInput label="Target distance" unit={distanceUnit} valueM={prescription.distanceM}
              onChange={v => u('distanceM', v)} className={cn(durationInputClass, 'w-20')} />
            <span className="text-xs text-zinc-400">{distanceUnit}</span>
          </div>
        )}
        <div className="flex items-center gap-1">
          <input
            type="number"
            min={0}
            value={prescription.rest}
            onChange={e => u('rest', parseInt(e.target.value) || 0)}
            onFocus={e => e.currentTarget.select()}
            className="w-14 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1.5 text-xs text-center text-zinc-900 dark:text-white focus:outline-none"
          />
          <span className="text-xs text-zinc-400">s rest</span>
        </div>
      </div>
      {showWeight && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <input
              type="number"
              min={0}
              step={0.5}
              value={toDisplay(prescription.baseWeightKg)}
              onChange={e => u('baseWeightKg', fromInput(e.target.value) ?? null)}
              onFocus={e => e.currentTarget.select()}
              placeholder={`base ${unit}`}
              className="w-20 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1.5 text-xs text-center text-zinc-900 dark:text-white focus:outline-none"
            />
            <span className="text-xs text-zinc-400">{unit}</span>
          </div>
          <select
            value={prescription.progressionMode}
            onChange={e => u('progressionMode', e.target.value as QuickPrescription['progressionMode'])}
            className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1.5 text-xs text-zinc-700 dark:text-zinc-300 focus:outline-none"
          >
            <option value="same">Same weight</option>
            <option value="increase">Increase each set</option>
            <option value="decrease">Decrease each set</option>
            <option value="custom">Custom</option>
          </select>
          {(prescription.progressionMode === 'increase' || prescription.progressionMode === 'decrease') && (
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={0}
                step={0.5}
                value={toDisplay(prescription.progressionStep)}
                onChange={e => u('progressionStep', fromInput(e.target.value) ?? null)}
                onFocus={e => e.currentTarget.select()}
                placeholder="step"
                className="w-14 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1.5 text-xs text-center text-zinc-900 dark:text-white focus:outline-none"
              />
              <span className="text-xs text-zinc-400">{unit}/set</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── AdvancedSetEditor ─────────────────────────────────────────────────────────

function AdvancedSetEditor({
  sets,
  onChange,
  trackingType,
  showDistance,
  distanceUnit,
}: {
  showDistance: boolean
  distanceUnit: AthleticDistanceUnit
  sets: ProgramSet[]
  onChange: (sets: ProgramSet[]) => void
  trackingType: string
}) {
  const showWeight = ['strength', 'assisted', 'carry'].includes(trackingType)
  const showReps = ['strength', 'bodyweight', 'assisted'].includes(trackingType)
  const showDuration = ['cardio', 'carry', 'isometric', 'intervals'].includes(trackingType)
  const colClass = showWeight && showReps
    ? 'grid-cols-[20px_52px_1fr_1fr_40px_16px]'
    : 'grid-cols-[20px_52px_1fr_40px_16px]'

  const update = (i: number, field: keyof ProgramSet, value: unknown) =>
    onChange(sets.map((s, idx) => idx === i ? { ...s, [field]: value } : s))

  return (
    <div className="mt-2">
      <div className={cn('grid gap-1.5 mb-1', colClass)}>
        <span className="text-[10px] text-zinc-400">#</span>
        <span className="text-[10px] text-zinc-400">TYPE</span>
        {showWeight && <span className="text-[10px] text-zinc-400 text-center">KG</span>}
        {showReps && <span className="text-[10px] text-zinc-400 text-center">REPS</span>}
        <span className="text-[10px] text-zinc-400 text-center">REST</span>
        <span />
      </div>
      {sets.map((s, i) => (
        <div key={i} className="mb-2">
        <div className={cn('grid gap-1.5 mb-1.5 items-center', colClass)}>
          <span className="text-xs text-zinc-400">{s.setNumber}</span>
          <select
            value={s.setType}
            onChange={e => update(i, 'setType', e.target.value as ProgramSet['setType'])}
            className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-1 py-1 text-xs text-zinc-700 dark:text-zinc-300 focus:outline-none"
          >
            <option value="working">Work</option>
            <option value="warmup">Warm</option>
            <option value="amrap">AMRAP</option>
          </select>
          {showWeight && (
            <input
              type="number"
              value={s.targetWeightKg ?? ''}
              onChange={e => update(i, 'targetWeightKg', e.target.value ? parseFloat(e.target.value) : null)}
              onFocus={e => e.currentTarget.select()}
              placeholder="–"
              className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1 text-xs text-center text-zinc-900 dark:text-white focus:outline-none"
            />
          )}
          {showReps && (
            <div className="flex items-center gap-0.5">
              <input
                type="number"
                value={s.targetRepsMin ?? ''}
                onChange={e => update(i, 'targetRepsMin', e.target.value ? parseInt(e.target.value) : null)}
                onFocus={e => e.currentTarget.select()}
                placeholder="lo"
                className="w-full rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-1 py-1 text-xs text-center text-zinc-900 dark:text-white focus:outline-none"
              />
              <span className="text-zinc-300 text-xs shrink-0">–</span>
              <input
                type="number"
                value={s.targetRepsMax ?? ''}
                onChange={e => update(i, 'targetRepsMax', e.target.value ? parseInt(e.target.value) : null)}
                onFocus={e => e.currentTarget.select()}
                placeholder="hi"
                className="w-full rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-1 py-1 text-xs text-center text-zinc-900 dark:text-white focus:outline-none"
              />
            </div>
          )}
          {!showReps && !showWeight && <span />}
          <input
            type="number"
            value={s.restSeconds ?? ''}
            onChange={e => update(i, 'restSeconds', e.target.value ? parseInt(e.target.value) : null)}
            onFocus={e => e.currentTarget.select()}
            placeholder="s"
            className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-1 py-1 text-xs text-center text-zinc-900 dark:text-white focus:outline-none"
          />
          <button
            onClick={() => onChange(
              sets.filter((_, idx) => idx !== i).map((s2, idx2) => ({ ...s2, setNumber: idx2 + 1 }))
            )}
            className="p-0.5 text-zinc-300 hover:text-red-500 transition-colors"
          >
            <span className="text-sm leading-none">×</span>
          </button>
        </div>
        {(showDuration || showDistance) && (
          <div className="flex flex-wrap gap-2 ml-5 text-xs text-zinc-500">
            {showDuration && (
              <label className="flex items-center gap-1">
                <input type="number" inputMode="numeric" min={1} step={1} aria-label={`Set ${s.setNumber} duration seconds`}
                  value={s.targetDurationSeconds ?? ''} onChange={e => update(i, 'targetDurationSeconds', e.target.value === '' ? null : Number(e.target.value))}
                  className="w-20 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1" />
                sec
              </label>
            )}
            {showDistance && (
              <div className="flex items-center gap-1">
                <DistanceInput label={`Set ${s.setNumber} target distance`} unit={distanceUnit} valueM={s.targetDistanceM}
                  onChange={v => update(i, 'targetDistanceM', v)} className="w-20 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1" />
                {distanceUnit}
              </div>
            )}
          </div>
        )}
        </div>
      ))}
      <button
        onClick={() => onChange([...sets, { ...(sets.at(-1) ?? fromSetInput(quickEntryToSets(defaultPrescription(trackingType))[0])), setNumber: sets.length + 1 }])}
        className="mt-1 flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors"
      >
        <Plus className="size-3" /> Add set
      </button>
    </div>
  )
}

// ─── ExerciseCard ──────────────────────────────────────────────────────────────

function ExerciseCard({
  ex,
  prescription,
  isAdvanced,
  onSwap,
  onRemove,
  onPrescriptionChange,
  onSetsChange,
  onToggleAdvanced,
  setsDraftMap,
}: {
  ex: ProgramExercise
  prescription: QuickPrescription
  isAdvanced: boolean
  onSwap: () => void
  onRemove: () => void
  onPrescriptionChange: (p: QuickPrescription) => void
  onSetsChange: (sets: ProgramSet[]) => void
  onToggleAdvanced: () => void
  setsDraftMap?: React.MutableRefObject<Record<string, string | null>>
}) {
  const { unit: preferredDistanceUnit } = useDistanceUnit()
  const [override, setOverride] = useState<AthleticDistanceUnit | null>(null)
  const showDistance = supportsDistanceTracking(ex.exercise?.name, ex.trackingType) || ex.sets.some(s => s.targetDistanceM != null)
  const distanceUnit = override ?? defaultAthleticDistanceUnit(ex.exercise?.name, ex.trackingType, preferredDistanceUnit)
  const canUseQuick = prescriptionFromSets(ex.sets.map(toSetInput)).mode === 'quick' 
  const weeklyTargets = ex.weekProgressions?.length
    ? [...new Set([1, ...ex.weekProgressions.map(target => target.week)])]
      .sort((a, b) => a - b)
      .map(week => resolveExercisePrescriptionForWeek(ex, week))
    : []

  return (
    <div className="border border-zinc-100 dark:border-zinc-800 rounded-xl p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5">
            <p className="text-sm font-semibold text-zinc-900 dark:text-white">
              {ex.exercise?.name ?? ex.exerciseId}
            </p>
            {ex.exercise?.isCustom && (
              <span className="px-1.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 text-[10px] font-bold">Mine</span>
            )}
          </div>
          <p className="text-xs text-zinc-400">
            {ex.exercise?.bodyPart}{ex.exercise?.equipment ? ` · ${ex.exercise.equipment}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onSwap}
            aria-label={`Swap ${ex.exercise?.name ?? ex.exerciseId}`}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950"
          >
            <ArrowLeftRight aria-hidden="true" className="size-3.5" />
            Swap
          </button>
          <button
            onClick={onToggleAdvanced}
            disabled={isAdvanced && !canUseQuick}
            title={isAdvanced && !canUseQuick ? "Individual sets differ; keep Advanced to preserve them." : undefined}
            className="px-2 py-1 rounded-lg text-[10px] font-medium text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:border-zinc-300 dark:hover:border-zinc-600 transition-colors"
          >
            {isAdvanced ? 'Quick' : 'Advanced'}
          </button>
          <button
            onClick={onRemove}
            className="p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-zinc-300 hover:text-red-500 transition-colors"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      </div>

      {showDistance && <div className="mt-2 flex items-center gap-2 text-xs text-zinc-500">Distance unit <DistanceUnitSelect unit={distanceUnit} onChange={setOverride} /></div>}
      {isAdvanced ? (
        <AdvancedSetEditor
          sets={ex.sets}
          trackingType={ex.trackingType}
          showDistance={showDistance}
          distanceUnit={distanceUnit}
          onChange={onSetsChange}
        />
      ) : (
        <PrescriptionEditor
          prescription={prescription}
          onChange={onPrescriptionChange}
          trackingType={ex.trackingType}
          showDistance={showDistance}
          distanceUnit={distanceUnit}
          exKey={ex.key}
          setsDraftMap={setsDraftMap}
        />
      )}
      {weeklyTargets.length > 0 && (
        <>
          {ex.notes && <p className="mt-3 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">{ex.notes}</p>}
          <details className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">
            <summary className="cursor-pointer font-semibold text-emerald-700 dark:text-emerald-400">Weekly targets</summary>
            <dl className="mt-2 space-y-1 tabular-nums">
              {weeklyTargets.map(target => (
                <div key={target.week} className="flex flex-wrap justify-between gap-x-3 border-b border-zinc-100 py-1 dark:border-zinc-800">
                  <dt>Week {target.week}{target.deload ? ' · Lighter week' : ''}</dt>
                  <dd>
                    {formatProgramTarget(target, target.distanceM === null
                      ? null
                      : distanceLabel(target.distanceM, distanceUnit))}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      )}
    </div>
  )
}

// ─── ProgramBuilder ────────────────────────────────────────────────────────────

interface ProgramBuilderProps {
  title: string
  backHref: string
  initialName?: string
  initialDescription?: string
  initialDays?: ProgramDay[]
  saveLabel?: string
  onSave: (name: string, description: string, days: ProgramDay[]) => Promise<void>
}

export default function ProgramBuilder({
  title,
  backHref,
  initialName = '',
  initialDescription = '',
  initialDays,
  saveLabel = 'Save program',
  onSave,
}: ProgramBuilderProps) {
  const descriptionId = useId()
  const [name, setName] = useState(initialName)
  const [description, setDescription] = useState(initialDescription)
  const [days, setDays] = useState<ProgramDay[]>(
    initialDays ?? [{ key: 'day-0', name: 'Day 1', weekday: null, focus: '', exercises: [] }]
  )
  const [roundDrafts, setRoundDrafts] = useState<Record<string, string | null>>({})
  const roundDraftRefs = useRef<Record<string, string | null>>({})
  const setsDraftMap = useRef<Record<string, string | null>>({})
  const [weekdayMode, setWeekdayMode] = useState(() => {
    if (!initialDays) return true  // new programs default to weekly schedule
    return initialDays.some(d => d.weekday != null)
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [picker, setPicker] = useState<{ dayKey: string; exerciseKey?: string } | null>(null)
  const pickerDay = days.find(day => day.key === picker?.dayKey)
  const swappingExercise = pickerDay?.exercises.find(exercise => exercise.key === picker?.exerciseKey)

  // Quick-entry prescriptions keyed by exercise key
  const [prescriptions, setPrescriptions] = useState<Record<string, QuickPrescription>>(() => {
    const map: Record<string, QuickPrescription> = {}
    for (const day of initialDays ?? []) {
      for (const ex of day.exercises) {
        const { prescription } = prescriptionFromSets(ex.sets.map(s => ({
          setNumber: s.setNumber,
          setType: s.setType,
          targetRepsMin: s.targetRepsMin,
          targetRepsMax: s.targetRepsMax,
          targetWeightKg: s.targetWeightKg,
          targetDurationSeconds: s.targetDurationSeconds,
          targetDistanceM: s.targetDistanceM,
          restSeconds: s.restSeconds,
        })))
        map[ex.key] = prescription
      }
    }
    return map
  })

  // Which exercises are in advanced (per-set) mode
  const [advancedMode, setAdvancedMode] = useState<Set<string>>(() => {
    const s = new Set<string>()
    for (const day of initialDays ?? []) {
      for (const ex of day.exercises) {
        const { mode } = prescriptionFromSets(ex.sets.map(s2 => ({
          setNumber: s2.setNumber,
          setType: s2.setType,
          targetRepsMin: s2.targetRepsMin,
          targetRepsMax: s2.targetRepsMax,
          targetWeightKg: s2.targetWeightKg,
          targetDurationSeconds: s2.targetDurationSeconds,
          targetDistanceM: s2.targetDistanceM,
          restSeconds: s2.restSeconds,
        })))
        if (mode === 'advanced') s.add(ex.key)
      }
    }
    return s
  })

  // ─── Day operations ──────────────────────────────────────────────────────────

  const addDay = () => {
    setDays(prev => [
      ...prev,
      { key: `day-${Date.now()}`, name: `Day ${prev.length + 1}`, weekday: null, focus: '', exercises: [] },
    ])
  }

  const duplicateDay = (key: string) => {
    setDays(prev => {
      const idx = prev.findIndex(d => d.key === key)
      if (idx === -1) return prev
      const src = prev[idx]
      const newKey = `day-${Date.now()}`
      const newExercises = src.exercises.map(ex => {
        const newExKey = `ex-${Date.now()}-${Math.random()}`
        setPrescriptions(p => ({ ...p, [newExKey]: prescriptions[ex.key] ?? defaultPrescription(ex.trackingType) }))
        if (advancedMode.has(ex.key)) {
          setAdvancedMode(s => new Set([...s, newExKey]))
        }
        return { ...ex, key: newExKey }
      })
      const newDay: ProgramDay = { ...src, key: newKey, name: `${src.name} (copy)`, weekday: null, exercises: newExercises }
      return [...prev.slice(0, idx + 1), newDay, ...prev.slice(idx + 1)]
    })
  }

  const removeDay = (key: string) => setDays(prev => prev.filter(d => d.key !== key))

  const updateDay = (key: string, patch: Partial<ProgramDay>) =>
    setDays(prev => prev.map(d => d.key === key ? { ...d, ...patch } : d))

  // ─── Exercise operations ─────────────────────────────────────────────────────

  const addExercise = (dayKey: string, ex: ExerciseMeta) => {
    const exKey = `ex-${crypto.randomUUID()}`
    const trackingType = inferTrackingType(ex)
    const prescription = defaultPrescription(trackingType, ex.name)
    const sets = quickEntryToSets(prescription).map(fromSetInput)
    setPrescriptions(prev => ({ ...prev, [exKey]: prescription }))
    setDays(prev => prev.map(d => {
      if (d.key !== dayKey) return d
      const newEx: ProgramExercise = { key: exKey, exerciseId: ex.id, exercise: ex, trackingType, notes: '', restSeconds: prescription.rest, sets }
      return { ...d, exercises: [...d.exercises, newEx] }
    }))
  }

  const selectExercise = (exercise: ExerciseMeta) => {
    setPicker(null)
    if (!pickerDay) return
    if (!swappingExercise) {
      addExercise(pickerDay.key, exercise)
      return
    }
    if (pickerDay.exercises.some(item => item.exerciseId === exercise.id)) return

    const trackingType = inferTrackingType(exercise)
    const sets = setsForExerciseSwap(
      swappingExercise.sets.map(toSetInput),
      swappingExercise.trackingType,
      trackingType,
      exercise.name,
    ).map(fromSetInput)
    const replacement: ProgramExercise = {
      ...swappingExercise,
      exerciseId: exercise.id,
      exercise,
      trackingType,
      notes: '',
      sets,
      weekProgressions: trackingType === swappingExercise.trackingType
        ? swappingExercise.weekProgressions
        : undefined,
    }
    const { prescription, mode } = prescriptionFromSets(sets)
    setAdvancedMode(prev => { const next = new Set(prev); if (mode === "advanced") next.add(replacement.key); return next })
    setPrescriptions(prev => ({ ...prev, [replacement.key]: prescription }))
    updateDay(pickerDay.key, {
      exercises: pickerDay.exercises.map(item => item.key === replacement.key ? replacement : item),
    })
  }

  const removeExercise = (dayKey: string, exKey: string) => {
    setDays(prev => prev.map(d =>
      d.key === dayKey ? { ...d, exercises: cleanGroups(d.exercises.filter(e => e.key !== exKey)) } : d
    ))
    setPrescriptions(prev => { const n = { ...prev }; delete n[exKey]; return n })
    setAdvancedMode(prev => { const n = new Set(prev); n.delete(exKey); return n })
  }

  const updatePrescription = (dayKey: string, exKey: string, p: QuickPrescription) => {
    const prevP = prescriptions[exKey]
    setPrescriptions(prev => ({ ...prev, [exKey]: p }))
    if (!advancedMode.has(exKey)) {
      // When only the set count changes, preserve existing individual set prescriptions.
      const isCountOnly = prevP &&
        p.sets !== prevP.sets &&
        p.repsMin === prevP.repsMin && p.repsMax === prevP.repsMax &&
        p.rest === prevP.rest && p.baseWeightKg === prevP.baseWeightKg &&
        p.progressionMode === prevP.progressionMode &&
        p.progressionStep === prevP.progressionStep &&
        p.duration === prevP.duration && Object.is(p.distanceM, prevP.distanceM)
      setDays(prev => prev.map(d => {
        if (d.key !== dayKey) return d
        return {
          ...d,
          exercises: d.exercises.map(e => {
            if (e.key !== exKey) return e
            const newSets = isCountOnly
              ? resizeSets(e.sets, p.sets, () => ({
                  setType: 'working' as const,
                  targetRepsMin: p.repsMin,
                  targetRepsMax: p.repsMax,
                  targetWeightKg: p.baseWeightKg,
                  targetDurationSeconds: p.duration,
                  targetDistanceM: p.distanceM ?? null,
                  restSeconds: p.rest,
                  notes: null,
                }))
              : quickEntryToSets(p).map(fromSetInput)
            return { ...e, sets: newSets, restSeconds: p.rest }
          }),
        }
      }))
    }
  }

  const updateSets = (dayKey: string, exKey: string, sets: ProgramSet[]) => {
    setDays(prev => prev.map(d =>
      d.key === dayKey ? {
        ...d,
        exercises: d.exercises.map(e => e.key === exKey ? { ...e, sets, restSeconds: sets[0]?.restSeconds ?? e.restSeconds } : e),
      } : d
    ))
  }

  const toggleAdvanced = (dayKey: string, exKey: string) => {
    if (advancedMode.has(exKey)) {
      // switching back to quick — re-derive prescription from current sets
      const day = days.find(d => d.key === dayKey)
      const ex = day?.exercises.find(e => e.key === exKey)
      if (ex) {
        const { prescription, mode } = prescriptionFromSets(ex.sets.map(toSetInput))
        if (mode === "advanced") return
        setPrescriptions(prev => ({ ...prev, [exKey]: prescription }))
      }
      setAdvancedMode(prev => { const n = new Set(prev); n.delete(exKey); return n })
    } else {
      setAdvancedMode(prev => new Set([...prev, exKey]))
    }
  }

  // ─── Save ────────────────────────────────────────────────────────────────────

  function changeGroup(day:ProgramDay, group:string, field:'rounds'|'rest', value:number) {
    const exercises = day.exercises.map(item => {
      if(groupId(item)!==group) return item
      if(field==='rest') return {...item, restSeconds:value, sets:item.sets.map(s=>({...s,restSeconds:value}))}
      const sets=Array.from({length:value},(_,i)=>({
        ...(item.sets[i] ?? item.sets.at(-1) ?? defaultSet(i+1)), setNumber:i+1,
      }))
      return {...item,sets}
    })
    updateDay(day.key,{exercises})
    setPrescriptions(prev=>{
      const next={...prev}
      for(const item of exercises) {
        if(groupId(item)===group) next[item.key]=prescriptionFromSets(item.sets.map(toSetInput)).prescription
      }
      return next
    })
  }

  const handleSave = async () => {
    if (!name.trim()) { setError('Give your program a name.'); return }
    setSaving(true)
    setError('')
    try {
      // 1. Resolve pending set-count drafts synchronously before reading from state.
      let effectiveDays: ProgramDay[] = days.map(day => ({
        ...day,
        exercises: day.exercises.map(ex => {
          if (advancedMode.has(ex.key)) return ex
          const draft = setsDraftMap.current[ex.key] ?? null
          if (draft === null) return ex
          const p = prescriptions[ex.key] ?? defaultPrescription(ex.trackingType)
          const committed = commitDraftCount(draft, p.sets, 1, 20)
          if (committed === p.sets) return ex
          return {
            ...ex,
            sets: resizeSets(ex.sets, committed, () => ({
              setType: 'working' as const,
              targetRepsMin: p.repsMin,
              targetRepsMax: p.repsMax,
              targetWeightKg: p.baseWeightKg,
              targetDurationSeconds: p.duration,
              targetDistanceM: p.distanceM ?? null,
              restSeconds: p.rest,
              notes: null,
            })),
          }
        }),
      }))

      // 2. Resolve pending superset/circuit round-count drafts synchronously.
      for (const [roundKey, draft] of Object.entries(roundDraftRefs.current)) {
        if (!draft) continue
        for (let di = 0; di < effectiveDays.length; di++) {
          const day = effectiveDays[di]
          if (!roundKey.startsWith(day.key + '-')) continue
          const group = roundKey.slice(day.key.length + 1)
          const members = day.exercises.filter(item => groupId(item) === group)
          if (members.length === 0) break
          const hasMixed = !members.every(m => m.sets.length === members[0].sets.length)
          let committed: number
          if (hasMixed) {
            const trimmed = draft.trim()
            if (!/^\d+$/.test(trimmed)) break
            const p = Number(trimmed)
            if (p < 1 || p > MAX_ROUNDS) break
            committed = p
          } else {
            const currentRounds = members[0].sets.length
            committed = commitDraftCount(draft, currentRounds, 1, MAX_ROUNDS)
            if (committed === currentRounds) break
          }
          effectiveDays = effectiveDays.map((d, idx) => {
            if (idx !== di) return d
            const exercises = d.exercises.map(item => {
              if (groupId(item) !== group) return item
              const sets = Array.from({ length: committed }, (_, i) => ({
                ...(item.sets[i] ?? item.sets.at(-1) ?? defaultSet(i + 1)), setNumber: i + 1,
              }))
              return { ...item, sets }
            })
            return { ...d, exercises }
          })
          break
        }
      }

      if (effectiveDays.some(d => d.exercises.some(e => e.sets.some(s =>
        (s.targetDistanceM != null && !validDistanceM(s.targetDistanceM)) ||
        (s.targetDurationSeconds != null && (!Number.isInteger(s.targetDurationSeconds) || s.targetDurationSeconds <= 0))
      )))) throw new Error('Enter a valid positive distance or duration, or clear the field.')
      await onSave(name, description, effectiveDays)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save program')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 md:px-8">
      {pickerDay && (
        <>
          <div className="fixed inset-0 z-40 bg-black/60 md:hidden" onClick={() => setPicker(null)} />
          <ExercisePicker
            title={swappingExercise ? `Swap ${swappingExercise.exercise?.name ?? 'exercise'}` : undefined}
            selectionMode={swappingExercise ? 'swap' : 'add'}
            selectedIds={swappingExercise ? new Set(pickerDay.exercises.map(exercise => exercise.exerciseId)) : undefined}
            onSelect={selectExercise}
            onClose={() => setPicker(null)}
          />
        </>
      )}

      <div className="mb-6 flex items-center gap-3">
        <Link href={backHref} className="flex size-8 shrink-0 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors">
          <ArrowLeft className="size-4 text-zinc-600 dark:text-zinc-400" />
        </Link>
        <h1 className="font-black text-xl text-zinc-900 dark:text-white flex-1">{title}</h1>
        <button
          onClick={() => setWeekdayMode(m => !m)}
          className={cn(
            'flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors',
            weekdayMode
              ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'
              : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-700'
          )}
        >
          <Calendar className="size-3.5" />
          Week schedule
        </button>
      </div>

      <div className="mb-6 space-y-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-500">Program name *</label>
          <input
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="e.g. Push / Pull / Legs"
            className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-2.5 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-500"
          />
        </div>
        <div>
          <label htmlFor={descriptionId} className="mb-1 block text-xs font-medium text-zinc-500">Description (optional)</label>
          <textarea
            id={descriptionId}
            rows={initialDescription ? 5 : 2}
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="6-day PPL with progressive overload"
            className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-2.5 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-500"
          />
        </div>
      </div>

      <div className="space-y-4 mb-6">
        {days.map(day => (
          <div key={day.key} className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            {/* Day header */}
            <div className="px-4 pt-3 pb-2 border-b border-zinc-50 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={day.name}
                  onChange={e => updateDay(day.key, { name: e.target.value })}
                  className="flex-1 bg-transparent text-sm font-bold text-zinc-900 dark:text-white focus:outline-none min-w-0"
                />
                <button
                  onClick={() => duplicateDay(day.key)}
                  className="p-1 rounded-lg text-zinc-300 hover:text-zinc-600 dark:hover:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
                  title="Duplicate day"
                >
                  <Copy className="size-3.5" />
                </button>
                {days.length > 1 && (
                  <button
                    onClick={() => removeDay(day.key)}
                    className="p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-zinc-300 hover:text-red-500 transition-colors"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>

              {weekdayMode && (
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-xs text-zinc-400 shrink-0">Day:</span>
                  <select
                    value={day.weekday ?? ''}
                    onChange={e => updateDay(day.key, { weekday: e.target.value !== '' ? parseInt(e.target.value) : null })}
                    className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1 text-xs text-zinc-700 dark:text-zinc-300 focus:outline-none"
                  >
                    <option value="">Unscheduled</option>
                    {WEEKDAY_FULL.map((label, i) => (
                      <option key={i} value={i}>{label}</option>
                    ))}
                  </select>
                </div>
              )}

              <input
                type="text"
                value={day.focus}
                onChange={e => updateDay(day.key, { focus: e.target.value })}
                placeholder="Focus (e.g. Chest & Triceps)"
                className="mt-2 w-full bg-transparent text-xs text-zinc-500 placeholder:text-zinc-300 dark:placeholder:text-zinc-600 focus:outline-none"
              />
            </div>

            {/* Exercises */}
            <div className="px-4 py-3 space-y-3">
              {day.exercises.length === 0 && (
                <p className="text-xs text-zinc-400 text-center py-2">No exercises yet</p>
              )}
              {day.exercises.map((ex,i) => {
                const group = groupId(ex)
                const linked = group && group === groupId(day.exercises[i-1])
                const members = group ? day.exercises.filter(item => groupId(item) === group) : []
                return <div key={ex.key}>
                {i > 0 && <button type="button" className="mb-2 py-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400"
                  onClick={() => updateDay(day.key,{exercises:toggleLink(day.exercises,i,'fit-'+crypto.randomUUID())})}>
                  {linked ? 'Unlink from previous' : groupId(day.exercises[i-1]) ? '+ Join previous group' : '+ Superset with previous'}
                </button>}
                {group && <div className="mb-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  {groupLabel(members.length)} · {members.indexOf(ex)+1} of {members.length}
                  {!linked && <>
                    <div className="mt-2 flex flex-wrap gap-3 text-zinc-700 dark:text-zinc-200">
                      <label>Rounds <input type="number" min={1} max={50} className="w-16 rounded-lg border border-zinc-500/40 p-2"
                        placeholder="Mixed"
                        value={roundDrafts[`${day.key}-${group}`] ?? (members.every(m=>m.sets.length===ex.sets.length)?String(ex.sets.length):'')}
                        onFocus={e=>e.currentTarget.select()}
                        onChange={e=>{
                          roundDraftRefs.current[`${day.key}-${group}`]=e.target.value
                          setRoundDrafts(prev=>({...prev,[`${day.key}-${group}`]:e.target.value}))
                        }}
                        onBlur={()=>{
                          const key=`${day.key}-${group}`
                          const draft=roundDrafts[key]
                          const currentRounds=members.every(m=>m.sets.length===ex.sets.length)?ex.sets.length:NaN
                          const committed=commitDraftCount(draft,isNaN(currentRounds)?1:currentRounds,1,MAX_ROUNDS)
                          if(!isNaN(currentRounds)&&committed!==currentRounds)changeGroup(day,group,'rounds',committed)
                          else if(isNaN(currentRounds)){const trimmed=(draft??'').trim();if(/^\d+$/.test(trimmed)){const p=Number(trimmed);if(p>=1&&p<=MAX_ROUNDS)changeGroup(day,group,'rounds',p)}}
                          roundDraftRefs.current[key]=null
                          setRoundDrafts(prev=>({...prev,[key]:null}))
                        }}
                        onKeyDown={e=>{
                          if(e.key==='Enter'){
                            const key=`${day.key}-${group}`
                            const draft=roundDrafts[key]
                            const currentRounds=members.every(m=>m.sets.length===ex.sets.length)?ex.sets.length:NaN
                            const committed=commitDraftCount(draft,isNaN(currentRounds)?1:currentRounds,1,MAX_ROUNDS)
                            if(!isNaN(currentRounds)&&committed!==currentRounds)changeGroup(day,group,'rounds',committed)
                            else if(isNaN(currentRounds)){const trimmed=(draft??'').trim();if(/^\d+$/.test(trimmed)){const p=Number(trimmed);if(p>=1&&p<=MAX_ROUNDS)changeGroup(day,group,'rounds',p)}}
                            roundDraftRefs.current[key]=null
                            setRoundDrafts(prev=>({...prev,[key]:null}))
                            e.currentTarget.blur()
                          }
                        }}/></label>
                      <label>Round rest (s) <input type="number" min={0} max={3600} className="w-20 rounded-lg border border-zinc-500/40 p-2"
                        value={members.at(-1)?.restSeconds??90} onFocus={e=>e.currentTarget.select()}
                        onChange={e=>changeGroup(day,group,'rest',Math.max(0,Math.min(3600,parseInt(e.target.value)||0)))}/></label>
                    </div>
                    <p className="mt-2 font-normal">One set each, then rest. Weekly targets override base rounds.</p>
                  </>}
                </div>}
                <ExerciseCard
                  ex={ex}
                  prescription={prescriptions[ex.key] ?? defaultPrescription(ex.trackingType)}
                  isAdvanced={advancedMode.has(ex.key)}
                  onSwap={() => setPicker({ dayKey: day.key, exerciseKey: ex.key })}
                  onRemove={() => removeExercise(day.key, ex.key)}
                  onPrescriptionChange={p => updatePrescription(day.key, ex.key, p)}
                  onSetsChange={sets => updateSets(day.key, ex.key, sets)}
                  onToggleAdvanced={() => toggleAdvanced(day.key, ex.key)}
                  setsDraftMap={setsDraftMap}
                />
                </div>
              })}
              <button
                onClick={() => setPicker({ dayKey: day.key })}
                className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors"
              >
                <Plus className="size-3.5" /> Add exercise
              </button>
            </div>
          </div>
        ))}

        <button
          onClick={addDay}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-zinc-200 dark:border-zinc-700 py-3.5 text-sm font-medium text-zinc-400 hover:border-zinc-300 hover:text-zinc-600 dark:hover:border-zinc-600 dark:hover:text-zinc-300 transition-colors"
        >
          <Plus className="size-4" /> Add day
        </button>
      </div>

      {error && <p className="mb-4 text-sm text-red-500">{error}</p>}

      <button
        onClick={handleSave}
        disabled={saving}
        className={cn(
          'w-full flex items-center justify-center gap-2 rounded-2xl py-4 font-black text-base transition-opacity',
          'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 hover:opacity-90 disabled:opacity-50'
        )}
      >
        {saving && <Loader2 className="size-5 animate-spin" />}
        {saveLabel}
      </button>
    </div>
  )
}
