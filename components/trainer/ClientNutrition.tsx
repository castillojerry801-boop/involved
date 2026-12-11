'use client'

import { useEffect, useState } from 'react'
import type { getDailyNutritionLog } from '@/lib/nutrition/daily-log'

type DailyLog = Awaited<ReturnType<typeof getDailyNutritionLog>>
const nutrients = [
  { key: 'calories', label: 'Calories', unit: 'cal' },
  { key: 'proteinG', label: 'Protein', unit: 'g' },
  { key: 'carbohydrateG', label: 'Carbs', unit: 'g' },
  { key: 'fatG', label: 'Fat', unit: 'g' },
] as const

export function ClientNutrition({ clientId }: { clientId: string }) {
  const [date, setDate] = useState(() => new Intl.DateTimeFormat('en-CA').format(new Date()))
  const [result, setResult] = useState<{ date: string; data?: DailyLog; error?: string }>()
  useEffect(() => {
    if (!date) return
    const controller = new AbortController()
    async function load() {
      try {
        const res = await fetch(`/api/trainer/clients/${clientId}/nutrition?date=${encodeURIComponent(date)}`, {
          signal: controller.signal, cache: 'no-store',
        })
        if (!res.ok) {
          setResult({ date, error: res.status === 403
            ? 'Ask your client to enable Nutrition sharing from their Training page.'
            : 'Could not load the nutrition log.' })
          return
        }
        const data = await res.json()
        if (!controller.signal.aborted) setResult({ date, data })
      } catch {
        if (!controller.signal.aborted) setResult({ date, error: 'Could not load the nutrition log.' })
      }
    }
    void load()
    return () => controller.abort()
  }, [clientId, date])

  const current = result?.date === date ? result : undefined
  const data = current?.data
  const meals = new Map<string, DailyLog['entries']>()
  for (const entry of data?.entries ?? []) {
    const entries = meals.get(entry.mealType) ?? []
    entries.push(entry)
    meals.set(entry.mealType, entries)
  }
  return (
    <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <label className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
        Food log
        <input type="date" value={date} onChange={event => setDate(event.target.value)}
          className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-600" />
      </label>
      {date && !current && <p role="status" className="text-sm text-zinc-500">Loading food log…</p>}
      {current?.error && <p role="status" className="text-sm text-zinc-500 dark:text-zinc-400">{current.error}</p>}
      {data && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {nutrients.map(({ key, label, unit }) => (
            <div key={key} className="rounded-xl bg-zinc-100 p-3 dark:bg-zinc-800">
              <dt className="text-xs text-zinc-600 dark:text-zinc-400">{label}</dt>
              <dd className="text-sm font-semibold">{data.totals[key]} / {data.target[key]} {unit}</dd>
            </div>
          ))}
        </dl>
      )}
      {data?.entries.length === 0 && <p className="text-sm text-zinc-500">No food logged for this date.</p>}
      {Array.from(meals, ([meal, entries]) => (
        <div key={meal} className="border-t border-zinc-200 pt-3 dark:border-zinc-800">
          <h3 className="text-sm font-semibold capitalize">{meal}</h3>
          <ul className="mt-2 space-y-2">
            {entries.map(entry => (
              <li key={entry.id} className="flex items-start justify-between gap-3 text-sm">
                <div>
                  <p>{entry.foodName}</p>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    {entry.servingMultiplier} × {entry.servingSize} {entry.servingUnit}
                  </p>
                </div>
                <span className="shrink-0 tabular-nums">{entry.calories} cal</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
