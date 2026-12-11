'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { WorkoutCalendar, type CalendarWorkout } from '@/components/calendar/WorkoutCalendar'
import { cn } from '@/lib/utils'

interface ScheduleWorkout {
  id: string
  title: string
  status: string
  scheduledDate: string
  completedAt: string | null
}

const STATUS_STYLES: Record<string, string> = {
  completed:   'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400',
  in_progress: 'bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-400',
  planned:     'bg-zinc-100 dark:bg-zinc-800 text-zinc-500',
  skipped:     'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400',
}

export default function TrainingSchedulePage() {
  const today = new Date().toISOString().slice(0, 10)
  const [year, setYear]     = useState(() => parseInt(today.slice(0, 4)))
  const [month, setMonth]   = useState(() => parseInt(today.slice(5, 7)))
  const [workouts, setWorkouts]             = useState<ScheduleWorkout[]>([])
  const [loading, setLoading]               = useState(true)
  const [selectedDate, setSelectedDate]     = useState<string | null>(null)
  const [selectedWorkouts, setSelectedWorkouts] = useState<ScheduleWorkout[]>([])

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
  }
  const nextMonth = () => {
    if (month === 12) { setYear(y => y + 1); setMonth(1) }
    else setMonth(m => m + 1)
    setSelectedDate(null)
  }

  const handleDayClick = (dateStr: string, _dayWorkouts: CalendarWorkout[]) => {
    setSelectedDate(dateStr)
    setSelectedWorkouts(workouts.filter(w => w.scheduledDate === dateStr))
  }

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
          {selectedWorkouts.map(w => (
            <Link
              key={w.id}
              href={`/training/workout/${w.id}`}
              className="flex items-center justify-between rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3 hover:border-emerald-300 dark:hover:border-emerald-700 transition-colors"
            >
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{w.title}</p>
              </div>
              <span className={cn(
                'ml-3 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize',
                STATUS_STYLES[w.status] ?? STATUS_STYLES.planned,
              )}>
                {w.status === 'in_progress' ? 'Resume' : w.status === 'planned' ? 'Start' : w.status.replace('_', ' ')}
              </span>
            </Link>
          ))}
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
