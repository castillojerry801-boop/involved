'use client'

import { useEffect, useRef, useState } from 'react'
import { TrendingUp, TrendingDown, Minus, AlertTriangle, Pause, Play, Loader2, Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ProgressionRecommendation as Recommendation, ProgressionState } from '@/lib/progression/types'

interface Props {
  workoutExerciseId: string
  /** exerciseId (catalog ID) used only for per-exercise pause/resume calls. */
  exerciseId: string
  displayWeight: (kg: number) => string
  weightUnit: string
  /** Only shown for active (non-completed) workouts. */
  active: boolean
  /** Called after a successful Apply with the suggested values. */
  onApplied?: (result: { suggestedWeightKg?: number; suggestedReps?: number }) => void
}

const STATE_CONFIG: Partial<Record<ProgressionState, { label: string; icon: React.ReactNode; color: string }>> = {
  INCREASE_WEIGHT: { label: 'Increase weight',   icon: <TrendingUp    className="size-3" />, color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 border-emerald-200 dark:border-emerald-800' },
  INCREASE_REPS:   { label: 'Add a rep',          icon: <TrendingUp    className="size-3" />, color: 'text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-900/30 border-sky-200 dark:border-sky-800' },
  MAINTAIN:        { label: 'Stay the course',    icon: <Minus         className="size-3" />, color: 'text-zinc-500 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700' },
  REDUCE_WEIGHT:   { label: 'Reduce weight',      icon: <TrendingDown  className="size-3" />, color: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 border-amber-200 dark:border-amber-800' },
  PLATEAU:         { label: 'Plateau detected',   icon: <AlertTriangle className="size-3" />, color: 'text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-900/30 border-orange-200 dark:border-orange-800' },
  PAUSED:          { label: 'Progression paused', icon: <Pause         className="size-3" />, color: 'text-zinc-400 dark:text-zinc-500 bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700' },
}

const APPLY_STATES: Set<ProgressionState> = new Set(['INCREASE_WEIGHT', 'INCREASE_REPS', 'REDUCE_WEIGHT'])

export function ProgressionRecommendation({
  workoutExerciseId,
  exerciseId,
  displayWeight,
  weightUnit,
  active,
  onApplied,
}: Props) {
  const [rec, setRec]           = useState<Recommendation | null>(null)
  const [loading, setLoading]   = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [applying, setApplying] = useState(false)
  const [pausing, setPausing]   = useState(false)
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null)
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!active || dismissed) return

    setLoading(true)
    setRec(null)
    setFeedback(null)

    void fetch(`/api/training/progression?workoutExerciseId=${encodeURIComponent(workoutExerciseId)}`)
      .then(r => r.json())
      .then((d: { recommendation?: Recommendation }) => {
        if (d.recommendation) setRec(d.recommendation)
      })
      .catch(() => { /* never surface progression errors */ })
      .finally(() => setLoading(false))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workoutExerciseId, active])

  useEffect(() => () => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current)
  }, [])

  function showFeedback(ok: boolean, message: string) {
    setFeedback({ ok, message })
    feedbackTimerRef.current = setTimeout(() => setFeedback(null), 2500)
  }

  async function handleApply() {
    if (applying || !rec) return
    setApplying(true)
    setFeedback(null)
    try {
      const res = await fetch('/api/training/progression/apply', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ workoutExerciseId }),
      })
      const data = await res.json() as {
        ok?: boolean
        applied?: string | null
        suggestedWeightKg?: number
        suggestedReps?: number
        error?: string
      }
      if (!res.ok || !data.ok) {
        showFeedback(false, data.error ?? 'Could not apply.')
      } else if (data.applied == null) {
        showFeedback(false, 'Nothing to apply for this state.')
      } else {
        showFeedback(true, 'Applied!')
        onApplied?.({ suggestedWeightKg: data.suggestedWeightKg, suggestedReps: data.suggestedReps })
        setTimeout(() => setDismissed(true), 1200)
      }
    } catch {
      showFeedback(false, 'Could not apply.')
    } finally {
      setApplying(false)
    }
  }

  async function handlePause() {
    if (pausing) return
    setPausing(true)
    setFeedback(null)
    try {
      const cfgRes = await fetch('/api/training/progression/config')
      const cfg = await cfgRes.json() as { pausedExerciseIds?: string[] }
      const existing = cfg.pausedExerciseIds ?? []
      if (!existing.includes(exerciseId)) {
        await fetch('/api/training/progression/config', {
          method:  'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({ pausedExerciseIds: [...existing, exerciseId] }),
        })
      }
      setRec(r => r ? { ...r, state: 'PAUSED', message: 'Progression is paused for this exercise.' } : r)
    } catch {
      showFeedback(false, 'Could not pause.')
    } finally {
      setPausing(false)
    }
  }

  async function handleResume() {
    if (pausing) return
    setPausing(true)
    setFeedback(null)
    try {
      const cfgRes = await fetch('/api/training/progression/config')
      const cfg = await cfgRes.json() as { paused?: boolean; pausedExerciseIds?: string[] }
      const updates: Record<string, unknown> = {
        pausedExerciseIds: (cfg.pausedExerciseIds ?? []).filter((id: string) => id !== exerciseId),
      }
      if (cfg.paused) updates.paused = false
      await fetch('/api/training/progression/config', {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(updates),
      })
      // Re-fetch the recommendation after resuming.
      setDismissed(false)
      setRec(null)
      setLoading(true)
      void fetch(`/api/training/progression?workoutExerciseId=${encodeURIComponent(workoutExerciseId)}`)
        .then(r => r.json())
        .then((d: { recommendation?: Recommendation }) => { if (d.recommendation) setRec(d.recommendation) })
        .catch(() => {})
        .finally(() => setLoading(false))
    } catch {
      showFeedback(false, 'Could not resume.')
    } finally {
      setPausing(false)
    }
  }

  if (!active) return null
  if (dismissed) return null

  if (loading) {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Loading progression recommendation"
        className="flex items-center gap-1.5 mt-2 h-7"
      >
        <Loader2 className="size-3 animate-spin text-zinc-300" />
      </div>
    )
  }

  if (!rec) return null

  const cfg = STATE_CONFIG[rec.state]
  if (!cfg) return null

  const detail = rec.state === 'INCREASE_WEIGHT' && rec.suggestedWeightKg != null
    ? ` → ${displayWeight(rec.suggestedWeightKg)} ${weightUnit}`
    : rec.state === 'REDUCE_WEIGHT' && rec.suggestedWeightKg != null
    ? ` → ${displayWeight(rec.suggestedWeightKg)} ${weightUnit}`
    : rec.state === 'INCREASE_REPS' && rec.suggestedReps != null
    ? ` → ${rec.suggestedReps} reps`
    : ''

  const canApply = APPLY_STATES.has(rec.state)

  return (
    <div
      role="status"
      className={cn(
        'flex flex-col gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium mt-2',
        cfg.color,
      )}
    >
      <div className="flex items-center gap-1.5">
        {cfg.icon}
        <span className="flex-1 leading-tight">
          {cfg.label}{detail}
        </span>

        {/* Pause button — shown for actionable, non-paused states */}
        {rec.state !== 'PAUSED' && (
          <button
            onClick={handlePause}
            disabled={pausing}
            aria-label="Pause progression for this exercise"
            className="shrink-0 opacity-50 hover:opacity-100 transition-opacity text-current"
          >
            {pausing ? <Loader2 className="size-3 animate-spin" /> : <Pause className="size-3" />}
          </button>
        )}

        {/* Resume button — shown only when paused */}
        {rec.state === 'PAUSED' && (
          <button
            onClick={handleResume}
            disabled={pausing}
            aria-label="Resume progression for this exercise"
            className="shrink-0 flex items-center gap-1 opacity-70 hover:opacity-100 transition-opacity text-current text-[10px]"
          >
            {pausing ? <Loader2 className="size-3 animate-spin" /> : <Play className="size-3" />}
            Resume
          </button>
        )}

        {/* Dismiss */}
        <button
          onClick={() => setDismissed(true)}
          className="shrink-0 opacity-50 hover:opacity-100 transition-opacity text-current ml-1"
          aria-label="Dismiss progression tip"
        >
          ×
        </button>
      </div>

      {/* Apply row */}
      {canApply && !feedback && (
        <div className="flex items-center gap-2 pl-[18px]">
          <button
            onClick={handleApply}
            disabled={applying}
            aria-label={`Apply progression suggestion: ${cfg.label}${detail}`}
            aria-busy={applying}
            className="flex items-center gap-1 text-[10px] font-semibold opacity-70 hover:opacity-100 transition-opacity text-current"
          >
            {applying ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
            Apply
          </button>
        </div>
      )}

      {/* Inline feedback */}
      {feedback && (
        <p
          role="alert"
          className={cn('pl-[18px] text-[10px]', feedback.ok ? 'opacity-80' : 'text-red-500 dark:text-red-400')}
        >
          {feedback.message}
        </p>
      )}
    </div>
  )
}
