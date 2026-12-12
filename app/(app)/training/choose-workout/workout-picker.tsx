'use client'

import { useState } from 'react'
import { WorkoutReuseButton, type WorkoutSource } from '@/components/training/WorkoutReuseButton'

export type WorkoutOption = { key: string; name: string; source: WorkoutSource }
export type WorkoutGroup = { key: string; name: string; options: WorkoutOption[] }

export function WorkoutPicker({ groups, plan, openGroup }: {
  groups: WorkoutGroup[]
  plan: boolean
  openGroup?: string
}) {
  const [date, setDate] = useState(() => new Date().toLocaleDateString('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit',
  }))

  return (
    <>
      {plan && (
        <label className="mb-5 flex items-center justify-between gap-3 text-sm font-medium">
          Workout date
          <input
            aria-label="Workout date"
            type="date"
            value={date}
            onChange={event => setDate(event.target.value)}
            className="rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900"
          />
        </label>
      )}
      <div className="space-y-3">
        {groups.map((group, index) => (
          <details
            key={group.key}
            id={group.key}
            open={openGroup ? openGroup === group.key : index === 0}
            className="scroll-mt-4 rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
          >
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">{group.name}</summary>
            <ul className="divide-y divide-zinc-100 px-4 dark:divide-zinc-800">
              {group.options.map(option => (
                <li key={option.key} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <p className="text-sm">{option.name}</p>
                  <WorkoutReuseButton
                    source={option.source}
                    label={plan ? 'Schedule' : option.source.kind === 'recent' ? 'Do again' : 'Start workout'}
                    scheduledDate={plan ? date : undefined}
                  />
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </>
  )
}
