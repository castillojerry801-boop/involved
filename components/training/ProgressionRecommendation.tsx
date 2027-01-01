'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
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
  /**
   * Increment this from the parent to trigger a fresh recommendation fetch.
   * Use when the prescription changes externally (set count, target reps/weight,
   * exercise swap) so the displayed recommendation stays accurate.
   */
  refreshKey?: number
}

const STATE_CONFIG: Partial<Record<ProgressionState, { label: string; icon: React.ReactNode; color: string }>> = {
  INCREASE_WEIGHT: { label: 'Increase weight',   icon: <TrendingUp    className="size-3" />, color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 border-emerald-200 dark:border-emerald-800' },
  INCREASE_REPS:   { label: 'Add a rep',          icon: <TrendingUp    className="size-3" />, color: 'text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-900/30 border-sky-200 dark:border-sky-800' },
  MAINTAIN:        { label: 'Stay the course',    icon: <Minus         className="size-3" />, color: 'text-zinc-500 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700' },
  REDUCE_WEIGHT:   { label: 'Reduce weight',      icon: <TrendingDown  className="size-3" />, color: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 border-amber-200 dark:border-amber-800' },
  PLATEAU:         { label: 'Plateau detected',   icon: <AlertTriangle className="size-3" />, color: 'text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-900/30 border-orange-200 dark:border-orange-800' },
  PAUSED:          { label: 'Progression paused', icon: <Pause         className="size-3" />, color: 'text-zinc-400 dark:text-zinc-500 bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700' },
}

// INCREASE_REPS is advisory only — the Apply endpoint rejects it (400).
// Only weight-change states show an Apply button.
const APPLY_STATES: Set<ProgressionState> = new Set(['INCREASE_WEIGHT', 'REDUCE_WEIGHT'])

export function ProgressionRecommendation({
  workoutExerciseId,
  exerciseId,
  displayWeight,
  weightUnit,
  active,
  onApplied,
  refreshKey = 0,
}: Props) {
  const [rec, setRec]               = useState<Recommendation | null>(null)
  const [fingerprint, setFingerprint] = useState<string | null>(null)
  const [globallyPaused, setGloballyPaused] = useState(false)
  const [loading, setLoading]       = useState(false)
  const [dismissed, setDismissed]   = useState(false)
  const [applying, setApplying]     = useState(false)
  const [pausing, setPausing]       = useState(false)
  const [feedback, setFeedback]     = useState<{ ok: boolean; message: string } | null>(null)
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Abort controller ref: aborts any in-flight fetch before starting a new one,
  // preventing stale responses from overwriting a more-recent recommendation.
  const abortRef = useRef<AbortController | null>(null)

  type ProgressionResponse = {
    recommendation?: Recommendation
    prescriptionFingerprint?: string
    globallyPaused?: boolean
  }

  function fetchRecommendation() {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setLoading(true)
    setRec(null)
    setFingerprint(null)
    setFeedback(null)

    void fetch(
      `/api/training/progression?workoutExerciseId=${encodeURIComponent(workoutExerciseId)}`,
      { signal: controller.signal },
    )
      .then(r => r.json())
      .then((d: ProgressionResponse) => {
        if (controller.signal.aborted) return
        if (d.recommendation) setRec(d.recommendation)
        if (d.prescriptionFingerprint) setFingerprint(d.prescriptionFingerprint)
        setGloballyPaused(d.globallyPaused ?? false)
      })
      .catch(err => {
        if ((err as Error).name === 'AbortError') return
        // Never surface progression errors — they must not block workout logging.
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
  }

  useEffect(() => {
    if (!active || dismissed) return
    fetchRecommendation()
    return () => abortRef.current?.abort()
  // refreshKey from parent triggers re-fetch when the prescription changes externally.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workoutExerciseId, active, refreshKey])

  // Abort any in-flight fetch on unmount.
  useEffect(() => () => { abortRef.current?.abort() }, [])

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
        body:    JSON.stringify({
          workoutExerciseId,
          prescriptionFingerprint: fingerprint,
          // Include the state and weight the user saw so the server can reject
          // the apply if the recommendation changed since it was displayed.
          expectedState:     rec.state,
          expectedWeightKg:  rec.state === 'INCREASE_WEIGHT' || rec.state === 'REDUCE_WEIGHT'
            ? rec.suggestedWeightKg
            : undefined,
        }),
      })
      const data = await res.json() as {
        ok?: boolean
        applied?: string | null
        alreadyApplied?: boolean
        suggestedWeightKg?: number
        suggestedReps?: number
        error?: string
        message?: string
      }
      if (res.status === 409) {
        // Prescription or recommendation changed — re-fetch and let the user review.
        showFeedback(false, 'Recommendation updated — refreshing…')
        setTimeout(() => {
          setDismissed(false)
          fetchRecommendation()
        }, 500)
        return
      }
      if (!res.ok || !data.ok) {
        showFeedback(false, data.error ?? 'Could not apply.')
      } else if (data.alreadyApplied) {
        showFeedback(true, 'Already applied.')
        setTimeout(() => setDismissed(true), 1200)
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
      if (!cfgRes.ok) {
        showFeedback(false, 'Could not load configuration. Please retry.')
        return
      }
      const cfg = await cfgRes.json() as { pausedExerciseIds?: string[] }
      const existing = cfg.pausedExerciseIds ?? []
      if (!existing.includes(exerciseId)) {
        const patchRes = await fetch('/api/training/progression/config', {
          method:  'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({ pausedExerciseIds: [...existing, exerciseId] }),
        })
        if (!patchRes.ok) {
          const errBody = await patchRes.json().catch(() => ({})) as { message?: string }
          showFeedback(false, errBody.message ?? 'Could not pause. Please retry.')
          return
        }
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
      if (!cfgRes.ok) {
        showFeedback(false, 'Could not load configuration. Please retry.')
        return
      }
      const cfg = await cfgRes.json() as { pausedExerciseIds?: string[] }
      // Only update pausedExerciseIds — do not touch the global `paused` flag.
      // Resuming a per-exercise pause must never disable global recovery mode.
      const patchRes = await fetch('/api/training/progression/config', {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          pausedExerciseIds: (cfg.pausedExerciseIds ?? []).filter((id: string) => id !== exerciseId),
        }),
      })
      if (!patchRes.ok) {
        const errBody = await patchRes.json().catch(() => ({})) as { message?: string }
        showFeedback(false, errBody.message ?? 'Could not resume. Please retry.')
        return
      }
      fetchRecommendation()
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

        {/* Resume button — per-exercise, hidden when globally paused */}
        {rec.state === 'PAUSED' && !globallyPaused && (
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

      {/* Global pause note */}
      {rec.state === 'PAUSED' && globallyPaused && (
        <p className="pl-[18px] text-[10px] text-zinc-400">
          Progression is globally paused.{' '}
          <Link href="/settings" className="underline hover:opacity-80">Resume in Settings</Link>
        </p>
      )}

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
