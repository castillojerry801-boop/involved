'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'

export type WorkoutSource =
  | { kind: 'recent' | 'template'; id: string }
  | { kind: 'trainer' | 'starter'; id: string; dayId: string }

export function WorkoutReuseButton({ source, label, scheduledDate }: {
  source: WorkoutSource
  label: string
  scheduledDate?: string
}) {
  const router = useRouter()
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function createWorkout() {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError(null)
    try {
      const res = await fetch('/api/workouts/reuse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, scheduledDate }),
      })
      const data = await res.json() as { workoutId?: string; error?: string }
      if (!res.ok || !data.workoutId) {
        setError(data.error ?? 'Unable to create the workout. Try again.')
        return
      }
      router.push(scheduledDate ? '/training' : `/training/workout/${data.workoutId}`)
    } catch {
      setError('Unable to create the workout. Try again.')
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return (
    <div className="min-w-0">
      <Button size="sm" type="button" variant="secondary" disabled={pending} onClick={createWorkout}>
        {pending ? 'Working…' : label}
      </Button>
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400" role="alert">{error}</p>}
    </div>
  )
}
