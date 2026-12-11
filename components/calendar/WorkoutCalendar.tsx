'use client'

import { ChevronLeft, ChevronRight, CheckCircle2 } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface CalendarWorkout {
  id: string
  title: string
  status: string
  scheduledDate: string  // "YYYY-MM-DD"
}

interface WorkoutCalendarProps {
  year: number
  month: number          // 1-indexed
  workouts: CalendarWorkout[]
  today: string          // "YYYY-MM-DD"
  selectedDate?: string  // "YYYY-MM-DD"
  onPrevMonth: () => void
  onNextMonth: () => void
  onDayClick: (dateStr: string, workouts: CalendarWorkout[]) => void
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

export function WorkoutCalendar({
  year, month, workouts, today, selectedDate, onPrevMonth, onNextMonth, onDayClick,
}: WorkoutCalendarProps) {
  const byDate = new Map<string, CalendarWorkout[]>()
  for (const w of workouts) {
    const existing = byDate.get(w.scheduledDate) ?? []
    byDate.set(w.scheduledDate, [...existing, w])
  }

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()

  const cells: (number | null)[] = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)

  const pad = (n: number) => String(n).padStart(2, '0')

  return (
    <div className="select-none">
      <div className="flex items-center justify-between mb-3">
        <button
          onClick={onPrevMonth}
          className="flex size-8 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <ChevronLeft className="size-4" />
        </button>
        <p className="text-sm font-bold text-zinc-900 dark:text-white">
          {MONTHS[month - 1]} {year}
        </p>
        <button
          onClick={onNextMonth}
          className="flex size-8 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 mb-1">
        {WEEKDAYS.map(d => (
          <div key={d} className="text-center text-[11px] font-semibold text-zinc-400 py-1">{d}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-y-1">
        {cells.map((day, idx) => {
          if (!day) return <div key={idx} />
          const dateStr = `${year}-${pad(month)}-${pad(day)}`
          const dayWorkouts = byDate.get(dateStr) ?? []
          const isToday = dateStr === today
          const isSelected = dateStr === selectedDate

          return (
            <button
              key={dateStr}
              onClick={() => onDayClick(dateStr, dayWorkouts)}
              className={cn(
                'relative flex flex-col items-center rounded-xl py-1.5 mx-0.5 transition-colors min-h-[52px]',
                isSelected
                  ? 'bg-emerald-50 dark:bg-emerald-900/20 ring-1 ring-emerald-400'
                  : isToday
                  ? 'bg-sky-50 dark:bg-sky-900/20'
                  : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50',
              )}
            >
              <span className={cn(
                'text-xs font-semibold leading-none mb-1',
                isToday ? 'text-sky-600 dark:text-sky-400' : 'text-zinc-700 dark:text-zinc-300',
              )}>
                {day}
              </span>

              {dayWorkouts.length > 0 && (
                <div className="flex flex-col items-center gap-0.5 w-full px-1">
                  {dayWorkouts.slice(0, 2).map(w => (
                    <div
                      key={w.id}
                      className={cn(
                        'w-full rounded px-1 text-[9px] font-medium truncate leading-tight py-0.5',
                        w.status === 'completed'
                          ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400'
                          : w.status === 'in_progress'
                          ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-400'
                          : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400',
                      )}
                    >
                      {w.status === 'completed'
                        ? <CheckCircle2 className="inline size-2.5 mr-0.5 -mt-px" />
                        : null}
                      {w.title}
                    </div>
                  ))}
                  {dayWorkouts.length > 2 && (
                    <span className="text-[9px] text-zinc-400">+{dayWorkouts.length - 2}</span>
                  )}
                </div>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
