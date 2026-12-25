'use client'

import { groupId, groupLabel } from '@/lib/training/groups'
import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  resolveExercisePrescriptionForWeek,
  phaseForWeek,
  type PersistedWeekProgression,
  type PersistedPhase,
  type ResolvedPrescription,
} from '@/lib/training/prescription'
import { useDistanceUnit, type DistanceUnit, formatDistanceM } from '@/lib/hooks/use-distance-unit'
import { useWeightUnit, type WeightUnit } from '@/lib/hooks/use-weight-unit'
import { formatProgramTarget } from '@/lib/training/format'
import { ExerciseMedia } from '@/components/training/ExerciseMedia'

export interface ViewSet {
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetRir: number | null
  targetWeightKg: number | null
  targetDurationSeconds: number | null
  targetDistanceM: number | null
  restSeconds: number | null
}
export interface ViewExercise {
  id: string
  exerciseId: string
  sequencingGroup?: string | null
  displayName: string
  bodyPart: string | null
  target: string | null
  secondaryMuscles: string[]
  restSeconds: number | null
  startingLoad: number | null
  notes?: string | null
  weekProgressions: PersistedWeekProgression[] | null
  sets: ViewSet[]
}
export interface ViewDay {
  id: string
  name: string
  weekday: number | null
  exercises: ViewExercise[]
}
export interface MultiWeekProgramData {
  durationWeeks: number | null
  phases: PersistedPhase[] | null
  days: ViewDay[]
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/**
 * Build the prescription label for one exercise row.
 *
 * Rules:
 *  1. If a week progression overrides the load for the selected week → compact
 *     (the override is a single uniform value for all sets).
 *  2. If all stored set weights are identical (or absent) → compact.
 *  3. Otherwise → show reps × [w1 / w2 / w3 unit] so each set's weight is visible.
 */
function formatExerciseLabel(
  ex:        ViewExercise,
  resolved:  ResolvedPrescription,
  distUnit:  DistanceUnit,
  wUnit:     WeightUnit,
  toDisplay: (kg: number | null | undefined) => string,
): string {
  const dist = resolved.distanceM === null
    ? null
    : `${formatDistanceM(resolved.distanceM, distUnit)} ${distUnit}`
  const wOpts = { unit: wUnit, toDisplay }

  // 1. Week override for this week's load → all sets get the same resolved load
  const weekOverridesLoad = ex.weekProgressions?.some(
    w => w.week === resolved.week && w.load != null,
  ) ?? false
  if (weekOverridesLoad) {
    return formatProgramTarget(resolved, dist, wOpts)
  }

  // 2. Check whether stored set weights are all the same
  const setLoads = ex.sets.map(s => s.targetWeightKg)
  const nonNull  = setLoads.filter((l): l is number => l !== null)
  const allSame  = nonNull.length === 0 || nonNull.every(l => l === nonNull[0])
  if (allSame) {
    return formatProgramTarget(resolved, dist, wOpts)
  }

  // 3. Heterogeneous loads — compact reps part + slash-separated weights
  const { repsMin, repsMax } = resolved
  const reps = repsMin !== null && repsMax !== null && repsMin !== repsMax
    ? `${repsMin}–${repsMax}`
    : String(repsMin ?? repsMax ?? '—')

  const weightsList = setLoads
    .map(l => (l == null ? '—' : toDisplay(l)))
    .join(' / ')

  return `${resolved.sets} × ${reps} · ${weightsList} ${wUnit}`
}

export function MultiWeekProgramView({ data }: { data: MultiWeekProgramData }) {
  const router = useRouter()
  const totalWeeks = Math.max(1, data.durationWeeks ?? 1)
  const isMultiWeek = totalWeeks > 1
  const [week, setWeek] = useState(1)
  const { unit: distUnit }              = useDistanceUnit()
  const { unit: wUnit, toDisplay }      = useWeightUnit()

  const phase = useMemo(() => phaseForWeek(data.phases, week), [data.phases, week])

  const resolvedDays = useMemo(
    () =>
      data.days.map(day => ({
        ...day,
        exercises: day.exercises.map(ex => ({
          ex,
          resolved: resolveExercisePrescriptionForWeek(
            {
              restSeconds: ex.restSeconds,
              startingLoad: ex.startingLoad,
              weekProgressions: ex.weekProgressions,
              sets: ex.sets,
            },
            week,
          ),
        })),
      })),
    [data.days, week],
  )

  const weekIsDeload = resolvedDays.some(d => d.exercises.some(e => e.resolved.deload))
  const weekIsTaper = resolvedDays.some(d => d.exercises.some(e => e.resolved.taper))
  const weekBadge = weekIsTaper ? 'Taper' : weekIsDeload ? 'Deload' : phase?.name ?? null

  return (
    <div className="space-y-4">
      {isMultiWeek && (
        <div className="sticky top-0 z-10 -mx-4 bg-white/90 px-4 py-2 backdrop-blur dark:bg-zinc-950/90">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-bold text-zinc-900 dark:text-white">
              Week {week}
              <span className="ml-1 text-xs font-normal text-zinc-400">of {totalWeeks}</span>
            </p>
            {weekBadge && (
              <span
                className={
                  'rounded-full px-2 py-0.5 text-xs font-semibold ' +
                  (weekIsTaper
                    ? 'bg-violet-50 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300'
                    : weekIsDeload
                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300')
                }
              >
                {weekBadge}
              </span>
            )}
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {Array.from({ length: totalWeeks }, (_, i) => i + 1).map(w => (
              <button
                key={w}
                onClick={() => setWeek(w)}
                className={
                  'size-8 shrink-0 rounded-lg text-xs font-semibold transition-colors ' +
                  (w === week
                    ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900'
                    : 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-400')
                }
              >
                {w}
              </button>
            ))}
          </div>
        </div>
      )}

      {resolvedDays.map(day => {
        const dayPrimary = [...new Set(day.exercises.flatMap(({ ex }) => ex.target ? [ex.target] : []))]
        const dayPrimarySet = new Set(dayPrimary)
        const daySecondary = [...new Set(
          day.exercises.flatMap(({ ex }) => (ex.secondaryMuscles ?? []).filter(m => m && !dayPrimarySet.has(m)))
        )].slice(0, 4)

        return (
        <div key={day.id} className="overflow-hidden rounded-2xl border border-zinc-100 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between gap-3 border-b border-zinc-50 px-4 py-3 dark:border-zinc-800">
            <div className="min-w-0 flex-1">
              {day.weekday != null && (
                <p className="mb-0.5 text-[10px] font-bold uppercase tracking-widest text-zinc-400">{WEEKDAYS[day.weekday]}</p>
              )}
              <h2 className="text-sm font-bold text-zinc-900 dark:text-white">{day.name}</h2>
              <p className="text-xs text-zinc-400">
                {day.exercises.length} exercise{day.exercises.length !== 1 ? 's' : ''}
              </p>
              {dayPrimary.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {dayPrimary.map(m => (
                    <span key={m} className="rounded-full bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200 px-2 py-0.5 text-[10px] font-medium capitalize">
                      {m.replace(/-/g, ' ')}
                    </span>
                  ))}
                  {daySecondary.map(m => (
                    <span key={m} className="rounded-full bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400 px-2 py-0.5 text-[10px] font-medium capitalize">
                      {m.replace(/-/g, ' ')}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => router.push(`/training/workout/new?programDayId=${day.id}${isMultiWeek ? `&week=${week}` : ''}`)}
            >
              <Play className="size-3.5" />
              Start{isMultiWeek ? ` Week ${week}` : ''}
            </Button>
          </div>

          {day.exercises.length === 0 ? (
            <p className="px-4 py-4 text-sm text-zinc-400">No exercises in this day.</p>
          ) : (
            <div className="divide-y divide-zinc-50 dark:divide-zinc-800">
              {day.exercises.map(({ ex, resolved }) => (
                <div key={ex.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-zinc-50 dark:bg-zinc-800">
                    <ExerciseMedia exerciseId={ex.exerciseId} exerciseName={ex.displayName} className="h-full w-full" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-900 dark:text-white">{ex.displayName}</p>
                    {groupId(ex) && (() => {
                      const members = day.exercises.filter(item => groupId(item.ex) === groupId(ex))
                      return <p className="text-xs font-medium text-emerald-600">
                        {groupLabel(members.length)} · {members.findIndex(item => item.ex.id === ex.id)+1}/{members.length} · {members.at(-1)?.ex.restSeconds ?? 90}s between rounds
                      </p>
                    })()}
                    <p className="text-xs text-zinc-400">
                      {formatExerciseLabel(ex, resolved, distUnit, wUnit, toDisplay)}
                      {ex.bodyPart ? ` · ${ex.bodyPart}` : ''}
                    </p>
                    {ex.notes && <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">{ex.notes}</p>}
                  </div>
                  {(resolved.deload || resolved.taper) && (
                    <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                      {resolved.taper ? 'taper' : 'deload'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
        )
      })}
    </div>
  )
}
