'use client'

import { useRef, useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { CheckCircle2, MoreVertical, Calendar, LayoutTemplate, EyeOff, Trash2, RotateCcw, Play, X, AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatDuration } from '@/lib/training/format'

export interface RecentWorkout {
  id: string
  title: string
  completedAt: string | null
  startedAt: string | null
  scheduledDate: string | null
  durationSeconds: number | null
  exerciseCount: number
  hiddenFromRecent: boolean
}

function formatWorkoutDate(workout: RecentWorkout): string | null {
  const raw = workout.completedAt ?? workout.startedAt ?? workout.scheduledDate
  if (!raw) return null
  return new Date(raw).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

function localDateString() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// ─── Single card action menu ───────────────────────────────────────────────────

function WorkoutActionsMenu({
  workout,
  isPending,
  onHide,
  onRestore,
  onDelete,
}: {
  workout: RecentWorkout
  isPending: boolean
  onHide: () => Promise<void>
  onRestore: () => Promise<void>
  onDelete: () => Promise<void>
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'menu' | 'schedule' | 'confirmDelete' | 'savingTemplate' | 'templateSaved'>('menu')
  const [scheduledDate, setScheduledDate] = useState('')
  const [scheduling, setScheduling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function handler(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false)
        setMode('menu')
        setError(null)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  function close() {
    setOpen(false)
    setMode('menu')
    setError(null)
  }

  async function handleSchedule() {
    if (!scheduledDate) { setError('Pick a date first'); return }
    setScheduling(true)
    setError(null)
    try {
      const res = await fetch('/api/workouts/reuse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: { kind: 'recent', id: workout.id }, scheduledDate }),
      })
      const data = await res.json() as { workoutId?: string; error?: string }
      if (!res.ok) { setError(data.error ?? 'Could not schedule workout'); return }
      close()
      router.refresh()
    } catch {
      setError('Could not schedule workout')
    } finally {
      setScheduling(false)
    }
  }

  async function handleSaveTemplate() {
    setMode('savingTemplate')
    setError(null)
    try {
      const res = await fetch(`/api/workouts/${workout.id}/save-as-template`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const data = await res.json() as { template?: { id: string }; error?: string }
      if (!res.ok) { setMode('menu'); setError(data.error ?? 'Could not save template'); return }
      setMode('templateSaved')
      setTimeout(() => { close(); router.refresh() }, 1500)
    } catch {
      setMode('menu')
      setError('Could not save template')
    }
  }

  async function handleHide() {
    close()
    await onHide()
  }

  async function handleRestore() {
    close()
    await onRestore()
  }

  async function handleDelete() {
    close()
    await onDelete()
  }

  const minDate = localDateString()

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        type="button"
        aria-label="Workout options"
        disabled={isPending}
        onClick={() => { setOpen(v => !v); setMode('menu'); setError(null) }}
        className="flex size-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 transition-colors disabled:opacity-40"
      >
        <MoreVertical className="size-4" />
      </button>

      {open && (
        <div className="absolute right-0 top-9 z-50 w-52 rounded-xl border border-zinc-200 bg-white shadow-lg dark:border-zinc-700 dark:bg-zinc-900 overflow-hidden">

          {mode === 'menu' && (
            <div className="py-1">
              <button
                type="button"
                disabled={isPending}
                onClick={() => { setMode('schedule'); setScheduledDate('') }}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-zinc-800 disabled:opacity-40"
              >
                <Calendar className="size-4 text-zinc-400 shrink-0" />
                Schedule
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={handleSaveTemplate}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-zinc-800 disabled:opacity-40"
              >
                <LayoutTemplate className="size-4 text-zinc-400 shrink-0" />
                Save as template
              </button>
              <div className="my-1 h-px bg-zinc-100 dark:bg-zinc-800" />
              {workout.hiddenFromRecent ? (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleRestore}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-zinc-800 disabled:opacity-40"
                >
                  <RotateCcw className="size-4 text-zinc-400 shrink-0" />
                  Restore to recent
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleHide}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-zinc-800 disabled:opacity-40"
                >
                  <EyeOff className="size-4 text-zinc-400 shrink-0" />
                  Hide from recent
                </button>
              )}
              <button
                type="button"
                disabled={isPending}
                onClick={() => setMode('confirmDelete')}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20 disabled:opacity-40"
              >
                <Trash2 className="size-4 shrink-0" />
                Delete workout
              </button>
              {error && <p className="px-3 pb-2 text-xs text-red-500">{error}</p>}
            </div>
          )}

          {mode === 'schedule' && (
            <div className="p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">Schedule workout</p>
                <button onClick={() => setMode('menu')} className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200">
                  <X className="size-4" />
                </button>
              </div>
              <input
                type="date"
                min={minDate}
                value={scheduledDate}
                onChange={e => setScheduledDate(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              />
              {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
              <div className="mt-2 flex gap-2">
                <Button size="sm" disabled={scheduling || !scheduledDate} onClick={handleSchedule} className="flex-1">
                  {scheduling ? 'Scheduling…' : 'Confirm'}
                </Button>
              </div>
            </div>
          )}

          {mode === 'savingTemplate' && (
            <div className="flex items-center gap-2 px-3 py-3 text-sm text-zinc-500">
              <span className="size-4 animate-spin rounded-full border-2 border-zinc-300 border-t-emerald-500 shrink-0" />
              Saving template…
            </div>
          )}

          {mode === 'templateSaved' && (
            <div className="flex items-center gap-2 px-3 py-3 text-sm text-emerald-600 dark:text-emerald-400">
              <LayoutTemplate className="size-4 shrink-0" />
              Template saved!
            </div>
          )}

          {mode === 'confirmDelete' && (
            <div className="p-3">
              <div className="mb-2 flex items-start gap-2">
                <AlertTriangle className="size-4 text-red-500 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-zinc-900 dark:text-white">Delete &ldquo;{workout.title}&rdquo;?</p>
                  <p className="mt-1 text-xs text-zinc-500 leading-relaxed">
                    This permanently removes the workout and recalculates any personal records affected.
                  </p>
                </div>
              </div>
              <div className="flex gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => setMode('menu')}
                  className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  className="flex-1 rounded-lg bg-red-600 px-2 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                >
                  Delete
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Recent workout list ───────────────────────────────────────────────────────

export function RecentWorkoutList({
  initialWorkouts,
  hiddenCount: initialHiddenCount,
}: {
  initialWorkouts: RecentWorkout[]
  hiddenCount: number
}) {
  const router = useRouter()
  const [removedIds, setRemovedIds] = useState(() => new Set<string>())
  const [pendingIds, setPendingIds] = useState(() => new Set<string>())
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [hiddenCount, setHiddenCount] = useState(initialHiddenCount)

  // Sync hidden count when server re-renders
  useEffect(() => { setHiddenCount(initialHiddenCount) }, [initialHiddenCount])

  // Clear stale removedIds when server confirms the removal (item no longer in initialWorkouts)
  useEffect(() => {
    setRemovedIds(prev => {
      if (prev.size === 0) return prev
      const stillPresent = new Set<string>()
      prev.forEach(id => { if (initialWorkouts.some(w => w.id === id)) stillPresent.add(id) })
      return stillPresent.size === prev.size ? prev : stillPresent
    })
  }, [initialWorkouts])

  const visible = initialWorkouts.filter(w => !removedIds.has(w.id)).slice(0, 5)

  function markPending(id: string) {
    setPendingIds(prev => new Set([...prev, id]))
  }
  function clearPending(id: string) {
    setPendingIds(prev => { const n = new Set(prev); n.delete(id); return n })
  }
  function setError(id: string, msg: string) {
    setErrors(prev => ({ ...prev, [id]: msg }))
  }
  function clearError(id: string) {
    setErrors(prev => { const n = { ...prev }; delete n[id]; return n })
  }

  async function handleHide(id: string) {
    markPending(id)
    clearError(id)
    try {
      const res = await fetch(`/api/workouts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hiddenFromRecent: true }),
      })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        setError(id, data.error ?? 'Could not hide workout')
        return
      }
      setRemovedIds(prev => new Set([...prev, id]))
      setHiddenCount(n => n + 1)
      router.refresh()
    } catch {
      setError(id, 'Could not hide workout')
    } finally {
      clearPending(id)
    }
  }

  async function handleRestore(id: string) {
    markPending(id)
    clearError(id)
    try {
      const res = await fetch(`/api/workouts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hiddenFromRecent: false }),
      })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        setError(id, data.error ?? 'Could not restore workout')
        return
      }
      setHiddenCount(n => Math.max(0, n - 1))
      router.refresh()
    } catch {
      setError(id, 'Could not restore workout')
    } finally {
      clearPending(id)
    }
  }

  async function handleDelete(id: string) {
    markPending(id)
    clearError(id)
    try {
      const res = await fetch(`/api/workouts/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        setError(id, data.error ?? 'Could not delete workout')
        return
      }
      setRemovedIds(prev => new Set([...prev, id]))
      router.refresh()
    } catch {
      setError(id, 'Could not delete workout')
    } finally {
      clearPending(id)
    }
  }

  if (visible.length === 0) {
    return (
      <div className="flex flex-col gap-2">
        <div className="rounded-xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-6 text-center">
          <p className="text-sm text-zinc-500">No recent workouts</p>
          {hiddenCount > 0 && (
            <p className="mt-1 text-xs text-zinc-400">
              {hiddenCount} hidden ·{' '}
              <Link href="/training/hidden-workouts" className="underline hover:text-zinc-600 dark:hover:text-zinc-200">
                Manage
              </Link>
            </p>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {visible.map(w => {
        const date = formatWorkoutDate(w)
        const isPending = pendingIds.has(w.id)
        const err = errors[w.id]
        return (
          <div key={w.id} className="flex flex-col gap-1">
            <div className="flex items-center gap-2 rounded-xl border border-zinc-100 bg-white px-3 py-3 dark:border-zinc-800 dark:bg-zinc-900">
              <Link href={`/training/history/${w.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-50 dark:bg-zinc-800">
                  <CheckCircle2 className="size-5 text-zinc-400" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">{w.title}</p>
                  <p className="text-xs text-zinc-400">
                    {date ?? `${w.exerciseCount} exercise${w.exerciseCount !== 1 ? 's' : ''}`}
                    {date && ` · ${w.exerciseCount} exercise${w.exerciseCount !== 1 ? 's' : ''}`}
                    {w.durationSeconds && w.durationSeconds >= 60 ? ` · ${formatDuration(w.durationSeconds)}` : ''}
                  </p>
                </div>
              </Link>
              <div className="shrink-0 flex items-center gap-1">
                {w.exerciseCount > 0 && <DoAgainButton workoutId={w.id} disabled={isPending} />}
                <WorkoutActionsMenu
                  workout={w}
                  isPending={isPending}
                  onHide={() => handleHide(w.id)}
                  onRestore={() => handleRestore(w.id)}
                  onDelete={() => handleDelete(w.id)}
                />
              </div>
            </div>
            {err && (
              <p className="px-3 text-xs text-red-500">{err}</p>
            )}
          </div>
        )
      })}

      {hiddenCount > 0 && (
        <p className="text-center text-xs text-zinc-400 mt-1">
          {hiddenCount} hidden workout{hiddenCount !== 1 ? 's' : ''} ·{' '}
          <Link href="/training/hidden-workouts" className="underline hover:text-zinc-600 dark:hover:text-zinc-200">
            Manage
          </Link>
        </p>
      )}
    </div>
  )
}

// ─── Inline "Do again" button ─────────────────────────────────────────────────

function DoAgainButton({ workoutId, disabled }: { workoutId: string; disabled?: boolean }) {
  const router = useRouter()
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function start() {
    if (busy.current || disabled) return
    busy.current = true
    setPending(true)
    setError(null)
    try {
      const res = await fetch('/api/workouts/reuse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: { kind: 'recent', id: workoutId } }),
      })
      const data = await res.json() as { workoutId?: string; error?: string }
      if (!res.ok || !data.workoutId) { setError(data.error ?? 'Try again'); return }
      router.push(`/training/workout/${data.workoutId}`)
    } catch {
      setError('Try again')
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return (
    <div>
      <Button size="sm" variant="secondary" disabled={pending || disabled} onClick={start}>
        <Play className="size-3" />
        {pending ? '…' : 'Do again'}
      </Button>
      {error && <p className="mt-1 text-xs text-red-500 text-right">{error}</p>}
    </div>
  )
}
