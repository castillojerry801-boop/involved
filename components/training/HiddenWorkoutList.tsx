'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { EyeOff, RotateCcw, Trash2, AlertTriangle } from 'lucide-react'
import { formatDuration } from '@/lib/training/format'

interface HiddenWorkout {
  id: string
  title: string
  completedAt: string | null
  startedAt: string | null
  durationSeconds: number | null
  exerciseCount: number
}

function formatDate(raw: string | null): string | null {
  if (!raw) return null
  return new Date(raw).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

function HiddenWorkoutRow({
  workout,
  onRestore,
  onDelete,
}: {
  workout: HiddenWorkout
  onRestore: () => void
  onDelete: () => void
}) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const date = formatDate(workout.completedAt ?? workout.startedAt)

  async function restore() {
    setWorking(true)
    setError(null)
    try {
      const res = await fetch(`/api/workouts/${workout.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hiddenFromRecent: false }),
      })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        setError(data.error ?? 'Could not restore workout')
        return
      }
      onRestore()
    } catch {
      setError('Could not restore workout')
    } finally {
      setWorking(false)
    }
  }

  async function del() {
    setWorking(true)
    setError(null)
    try {
      const res = await fetch(`/api/workouts/${workout.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        setError(data.error ?? 'Could not delete workout')
        setConfirmDelete(false)
        return
      }
      onDelete()
    } catch {
      setError('Could not delete workout')
      setConfirmDelete(false)
    } finally {
      setWorking(false)
    }
  }

  if (confirmDelete) {
    return (
      <div className="flex flex-col gap-1">
        <div className="rounded-xl border border-red-200 dark:border-red-800/50 bg-red-50 dark:bg-red-900/10 px-4 py-3">
          <div className="flex items-start gap-2 mb-3">
            <AlertTriangle className="size-4 text-red-500 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-zinc-900 dark:text-white">Delete &ldquo;{workout.title}&rdquo;?</p>
              <p className="mt-1 text-xs text-zinc-500 leading-relaxed">
                This permanently removes the workout and recalculates any personal records affected.
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              disabled={working}
              className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={del}
              disabled={working}
              className="flex-1 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {working ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </div>
        {error && <p className="px-3 text-xs text-red-500">{error}</p>}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-3 rounded-xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-50 dark:bg-zinc-800">
          <EyeOff className="size-4 text-zinc-400" />
        </div>
        <Link href={`/training/history/${workout.id}`} className="flex-1 min-w-0 hover:opacity-80 transition-opacity">
          <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">{workout.title}</p>
          <p className="text-xs text-zinc-400">
            {date ?? `${workout.exerciseCount} exercise${workout.exerciseCount !== 1 ? 's' : ''}`}
            {date && ` · ${workout.exerciseCount} exercise${workout.exerciseCount !== 1 ? 's' : ''}`}
            {workout.durationSeconds && workout.durationSeconds >= 60 ? ` · ${formatDuration(workout.durationSeconds)}` : ''}
          </p>
        </Link>
        <div className="shrink-0 flex items-center gap-1.5">
          <button
            type="button"
            disabled={working}
            onClick={restore}
            title="Restore to recent workouts"
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 transition-colors"
          >
            <RotateCcw className="size-3.5" />
            Restore
          </button>
          <button
            type="button"
            disabled={working}
            onClick={() => setConfirmDelete(true)}
            title="Delete workout"
            className="flex size-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400 transition-colors disabled:opacity-50"
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      </div>
      {error && <p className="px-3 text-xs text-red-500">{error}</p>}
    </div>
  )
}

export function HiddenWorkoutList({
  initialWorkouts,
  initialNextCursor,
}: {
  initialWorkouts: HiddenWorkout[]
  initialNextCursor: string | null
}) {
  const router = useRouter()
  const [workouts, setWorkouts] = useState(initialWorkouts)
  const [nextCursor, setNextCursor] = useState(initialNextCursor)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const loadInFlight = useRef(false)
  const removedIds = useRef(new Set<string>())

  function removeWorkout(id: string) {
    removedIds.current.add(id)
    setWorkouts(prev => prev.filter(w => w.id !== id))
    router.refresh()
  }

  async function loadMore() {
    if (!nextCursor || loadInFlight.current) return
    loadInFlight.current = true
    setLoadingMore(true)
    setLoadError(null)
    try {
      const res = await fetch(`/api/workouts/hidden?cursor=${encodeURIComponent(nextCursor)}&take=20`, { cache: 'no-store' })
      if (!res.ok) {
        setLoadError('Could not load more workouts')
        return
      }
      const data = await res.json() as { workouts: HiddenWorkout[]; nextCursor: string | null }
      setWorkouts(prev => {
        const seen = new Set([...prev.map(w => w.id), ...removedIds.current])
        const added = data.workouts.filter(w => {
          if (seen.has(w.id)) return false
          seen.add(w.id)
          return true
        })
        return [...prev, ...added]
      })
      setNextCursor(data.nextCursor)
    } catch {
      setLoadError('Could not load more workouts')
    } finally {
      loadInFlight.current = false
      setLoadingMore(false)
    }
  }

  if (workouts.length === 0 && !nextCursor) {
    return (
      <div className="rounded-xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-10 text-center">
        <EyeOff className="mx-auto size-8 text-zinc-200 dark:text-zinc-700 mb-3" />
        <p className="text-sm font-medium text-zinc-500">No hidden workouts</p>
        <p className="mt-1 text-xs text-zinc-400">Workouts you hide will appear here</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {workouts.map(w => (
        <HiddenWorkoutRow
          key={w.id}
          workout={w}
          onRestore={() => removeWorkout(w.id)}
          onDelete={() => removeWorkout(w.id)}
        />
      ))}
      {workouts.length === 0 && nextCursor && (
        <p className="text-center text-sm text-zinc-500">More hidden workouts are available.</p>
      )}
      {nextCursor && (
        <button
          type="button"
          onClick={loadMore}
          disabled={loadingMore}
          className="mt-1 rounded-xl border border-zinc-200 dark:border-zinc-700 px-4 py-2.5 text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50"
        >
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}
      {loadError && <p role="alert" className="px-3 text-xs text-red-500">{loadError}</p>}
    </div>
  )
}
