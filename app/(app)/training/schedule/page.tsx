'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import {
  ArrowLeft, Loader2, ChevronDown, ChevronUp,
  PlayCircle, CheckCircle2,
} from 'lucide-react'
import { WorkoutCalendar, type CalendarWorkout } from '@/components/calendar/WorkoutCalendar'
import { cn } from '@/lib/utils'

interface ScheduleWorkout {
  id: string
  title: string
  status: string
  scheduledDate: string
  completedAt: string | null
}

interface PreviewSet {
  setNumber: number
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetWeightKg: string | number | null
  targetDurationSeconds: number | null
  targetDistanceM: string | number | null
  restSeconds: number | null
}

interface PreviewExercise {
  id: string
  notes: string | null
  restSeconds: number | null
  exercise?: { name?: string } | null
  exerciseName?: string | null
  sets: PreviewSet[]
}

interface WorkoutPreview {
  notes: string | null
  exercises: PreviewExercise[]
}

function exerciseName(ex: PreviewExercise): string {
  return ex.exercise?.name ?? ex.exerciseName ?? 'Exercise'
}

function formatTarget(s: PreviewSet): string {
  if (s.targetDurationSeconds) return `${s.targetDurationSeconds}s`
  if (s.targetRepsMin != null) {
    if (s.targetRepsMin === s.targetRepsMax) return `${s.targetRepsMin} reps`
    return `${s.targetRepsMin}–${s.targetRepsMax ?? '?'} reps`
  }
  return '—'
}

export default function TrainingSchedulePage() {
  const today = new Date().toISOString().slice(0, 10)
  const [year, setYear]     = useState(() => parseInt(today.slice(0, 4)))
  const [month, setMonth]   = useState(() => parseInt(today.slice(5, 7)))
  const [workouts, setWorkouts]             = useState<ScheduleWorkout[]>([])
  const [loading, setLoading]               = useState(true)
  const [selectedDate, setSelectedDate]     = useState<string | null>(null)
  const [selectedWorkouts, setSelectedWorkouts] = useState<ScheduleWorkout[]>([])

  const [expandedId, setExpandedId]         = useState<string | null>(null)
  const [previewData, setPreviewData]       = useState<Record<string, WorkoutPreview>>({})
  const [previewLoading, setPreviewLoading] = useState<string | null>(null)

  const loadSchedule = useCallback(async (y: number, m: number) => {
    setLoading(true)
    const r = await fetch(`/api/training/schedule?month=${y}-${String(m).padStart(2, '0')}`)
    if (r.ok) {
      const d = await r.json() as { workouts: ScheduleWorkout[] }
      setWorkouts(d.workouts)
    }
    setLoading(false)
  }, [])

  useEffect(() => { void loadSchedule(year, month) }, [year, month, loadSchedule])

  const prevMonth = () => {
    if (month === 1) { setYear(y => y - 1); setMonth(12) }
    else setMonth(m => m - 1)
    setSelectedDate(null)
    setExpandedId(null)
  }
  const nextMonth = () => {
    if (month === 12) { setYear(y => y + 1); setMonth(1) }
    else setMonth(m => m + 1)
    setSelectedDate(null)
    setExpandedId(null)
  }

  const handleDayClick = (dateStr: string, _dayWorkouts: CalendarWorkout[]) => {
    setSelectedDate(dateStr)
    setSelectedWorkouts(workouts.filter(w => w.scheduledDate === dateStr))
    setExpandedId(null)
  }

  const togglePreview = useCallback(async (w: ScheduleWorkout) => {
    if (w.status !== 'planned') return
    if (expandedId === w.id) { setExpandedId(null); return }
    setExpandedId(w.id)
    if (previewData[w.id]) return
    setPreviewLoading(w.id)
    try {
      const r = await fetch(`/api/workouts/${w.id}`)
      if (r.ok) {
        const d = await r.json() as { workout: { notes: string | null; exercises: PreviewExercise[] } }
        setPreviewData(prev => ({
          ...prev,
          [w.id]: { notes: d.workout.notes, exercises: d.workout.exercises },
        }))
      }
    } finally {
      setPreviewLoading(null)
    }
  }, [expandedId, previewData])

  const calendarWorkouts: CalendarWorkout[] = workouts.map(w => ({
    id: w.id, title: w.title, status: w.status, scheduledDate: w.scheduledDate,
  }))

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 md:px-8">
      <div className="flex items-center gap-3 mb-6">
        <Link
          href="/training"
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors"
        >
          <ArrowLeft className="size-4 text-zinc-600 dark:text-zinc-400" />
        </Link>
        <div>
          <h1 className="text-lg font-bold text-zinc-900 dark:text-white">Schedule</h1>
          <p className="text-xs text-zinc-400">Your workout calendar</p>
        </div>
      </div>

      <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 mb-4">
        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="size-5 animate-spin text-zinc-400" />
          </div>
        ) : (
          <WorkoutCalendar
            year={year}
            month={month}
            workouts={calendarWorkouts}
            today={today}
            selectedDate={selectedDate ?? undefined}
            onPrevMonth={prevMonth}
            onNextMonth={nextMonth}
            onDayClick={handleDayClick}
          />
        )}
      </div>

      {selectedDate && selectedWorkouts.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide px-1">
            {new Date(selectedDate + 'T12:00:00Z').toLocaleDateString('en-US', {
              timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric',
            })}
          </p>

          {selectedWorkouts.map(w => {
            if (w.status === 'planned') {
              const preview = previewData[w.id]
              const isExpanded = expandedId === w.id
              const isLoadingThis = previewLoading === w.id

              return (
                <div
                  key={w.id}
                  className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden"
                >
                  <button
                    onClick={() => void togglePreview(w)}
                    className="flex items-center justify-between w-full px-4 py-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors"
                  >
                    <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{w.title}</p>
                    <div className="flex items-center gap-2 shrink-0 ml-3">
                      {isLoadingThis && <Loader2 className="size-3.5 animate-spin text-zinc-400" />}
                      <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-500">
                        Planned
                      </span>
                      {isExpanded
                        ? <ChevronUp className="size-4 text-zinc-400" />
                        : <ChevronDown className="size-4 text-zinc-400" />}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-zinc-100 dark:border-zinc-800 px-4 py-3 space-y-4">
                      {preview?.notes && (
                        <p className="text-xs text-zinc-500 italic">{preview.notes}</p>
                      )}

                      {!preview ? (
                        <div className="flex justify-center py-4">
                          <Loader2 className="size-4 animate-spin text-zinc-400" />
                        </div>
                      ) : preview.exercises.length === 0 ? (
                        <p className="text-xs text-zinc-400">No exercises added yet.</p>
                      ) : (
                        <div className="space-y-4">
                          {preview.exercises.map((ex, i) => (
                            <div key={ex.id}>
                              <div className="flex items-baseline justify-between mb-1.5">
                                <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                                  {i + 1}. {exerciseName(ex)}
                                </p>
                                {ex.notes && (
                                  <p className="text-[11px] text-zinc-400 ml-2 truncate max-w-[40%]">
                                    {ex.notes}
                                  </p>
                                )}
                              </div>
                              <div className="space-y-1">
                                {ex.sets.map(s => {
                                  const restSecs = s.restSeconds ?? ex.restSeconds
                                  return (
                                    <div
                                      key={s.setNumber}
                                      className="flex items-center gap-3 text-xs text-zinc-500"
                                    >
                                      <span className="w-5 text-zinc-400">#{s.setNumber}</span>
                                      <span>{formatTarget(s)}</span>
                                      {s.targetWeightKg != null && (
                                        <span>@ {s.targetWeightKg} kg</span>
                                      )}
                                      {s.targetDistanceM != null && (
                                        <span>{s.targetDistanceM}m</span>
                                      )}
                                      {restSecs != null && (
                                        <span className="text-zinc-300">{restSecs}s rest</span>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800">
                        <Link
                          href={`/training/workout/${w.id}`}
                          className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-white py-2.5 text-sm font-bold hover:bg-emerald-700 transition-colors"
                        >
                          <PlayCircle className="size-4" />
                          Start Workout
                        </Link>
                      </div>
                    </div>
                  )}
                </div>
              )
            }

            if (w.status === 'in_progress') {
              return (
                <Link
                  key={w.id}
                  href={`/training/workout/${w.id}`}
                  className="flex items-center justify-between rounded-2xl border border-sky-200 dark:border-sky-800/40 bg-white dark:bg-zinc-900 px-4 py-3 hover:border-sky-400 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <PlayCircle className="size-4 shrink-0 text-sky-500" />
                    <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{w.title}</p>
                  </div>
                  <span className="ml-3 shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-400">
                    Resume
                  </span>
                </Link>
              )
            }

            if (w.status === 'completed') {
              return (
                <Link
                  key={w.id}
                  href={`/training/workout/${w.id}`}
                  className="flex items-center justify-between rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3 hover:border-zinc-300 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                    <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{w.title}</p>
                  </div>
                  <span className="ml-3 shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400">
                    View Results
                  </span>
                </Link>
              )
            }

            // skipped / other
            return (
              <Link
                key={w.id}
                href={`/training/workout/${w.id}`}
                className={cn(
                  'flex items-center justify-between rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3 hover:border-zinc-300 transition-colors',
                )}
              >
                <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate flex-1 min-w-0">{w.title}</p>
                <span className="ml-3 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 capitalize">
                  {w.status.replace('_', ' ')}
                </span>
              </Link>
            )
          })}
        </div>
      )}

      {selectedDate && selectedWorkouts.length === 0 && (
        <div className="rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-700 px-4 py-6 text-center">
          <p className="text-sm text-zinc-400">No workouts scheduled for this day.</p>
        </div>
      )}
    </div>
  )
}
