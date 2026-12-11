'use client'

import { useEffect, useState } from 'react'

type Trainer = { id: string; name: string; shared: boolean }

export function NutritionSharing() {
  const [trainers, setTrainers] = useState<Trainer[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/training/nutrition-sharing', { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error()
        setTrainers(await res.json())
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load nutrition sharing.')
      })
    return () => controller.abort()
  }, [])
  async function update(trainer: Trainer, shared: boolean) {
    setSaving(true)
    setError('')
    try {
      const res = await fetch('/api/training/nutrition-sharing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: trainer.id, shared }),
      })
      if (!res.ok) throw new Error()
      setTrainers(items => items?.map(item => item.id === trainer.id ? { ...item, shared } : item) ?? null)
    } catch {
      setError('Could not save nutrition sharing. Try again.')
    } finally {
      setSaving(false)
    }
  }
  return (
    <details className="mt-2 rounded-xl border border-zinc-200 bg-white px-4 py-3 text-sm dark:border-zinc-800 dark:bg-zinc-900">
      <summary className="cursor-pointer font-medium">Nutrition sharing</summary>
      <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">Allow your trainer to view your food log and nutrition goals, including past entries.</p>
      {trainers?.map(trainer => (
        <label key={trainer.id} className="mt-3 flex items-center gap-2">
          <input type="checkbox" checked={trainer.shared} disabled={saving}
            onChange={event => void update(trainer, event.target.checked)} />
          Share with {trainer.name}
        </label>
      ))}
      {error && <p role="alert" className="mt-2 text-red-600 dark:text-red-400">{error}</p>}
    </details>
  )
}
