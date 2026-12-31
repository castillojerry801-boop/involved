'use client'

import { useEffect, useState } from 'react'
import { TrendingUp, TrendingDown, Minus, AlertTriangle, Pause } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ProgressionRecommendation as Recommendation, ProgressionState } from '@/lib/progression/types'

interface Props {
  exerciseId:   string
  trackingType: string
  equipment:    string
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetReps:   number | null
  displayWeight: (kg: number) => string
  weightUnit:   string
  /** Only show when the workout is active/editable */
  active:       boolean
}

const SUPPORTED_TYPES = new Set(['strength', 'bodyweight', 'assisted'])

const STATE_CONFIG: Record<ProgressionState, { label: string; icon: React.ReactNode; color: string } | null> = {
  INCREASE_WEIGHT:      { label: 'Increase weight',  icon: <TrendingUp   className="size-3" />, color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 border-emerald-200 dark:border-emerald-800' },
  INCREASE_REPS:        { label: 'Add a rep',         icon: <TrendingUp   className="size-3" />, color: 'text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-900/30 border-sky-200 dark:border-sky-800' },
  MAINTAIN:             { label: 'Stay the course',   icon: <Minus        className="size-3" />, color: 'text-zinc-500 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700' },
  REDUCE_WEIGHT:        { label: 'Reduce weight',     icon: <TrendingDown className="size-3" />, color: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 border-amber-200 dark:border-amber-800' },
  PLATEAU:              { label: 'Plateau detected',  icon: <AlertTriangle className="size-3" />, color: 'text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-900/30 border-orange-200 dark:border-orange-800' },
  PAUSED:               { label: 'Progression paused', icon: <Pause       className="size-3" />, color: 'text-zinc-400 dark:text-zinc-500 bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700' },
  INSUFFICIENT_HISTORY: null,
  UNSUPPORTED:          null,
}

export function ProgressionRecommendation({
  exerciseId,
  trackingType,
  equipment,
  targetRepsMin,
  targetRepsMax,
  targetReps,
  displayWeight,
  weightUnit,
  active,
}: Props) {
  const [rec, setRec] = useState<Recommendation | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (!active || !SUPPORTED_TYPES.has(trackingType) || dismissed) return

    setRec(null)
    setDismissed(false)

    const params = new URLSearchParams({ exerciseId, trackingType, equipment })
    if (targetRepsMin != null) params.set('targetRepsMin', String(targetRepsMin))
    if (targetRepsMax != null) params.set('targetRepsMax', String(targetRepsMax))
    if (targetReps    != null) params.set('targetReps',    String(targetReps))

    void fetch(`/api/training/progression?${params}`)
      .then(r => r.json())
      .then((d: { recommendation?: Recommendation }) => {
        if (d.recommendation) setRec(d.recommendation)
      })
      .catch(() => { /* never surface progression errors */ })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exerciseId, active])

  if (!rec || dismissed) return null

  const cfg = STATE_CONFIG[rec.state]
  if (!cfg) return null

  const detail = rec.state === 'INCREASE_WEIGHT' && rec.suggestedWeightKg != null
    ? ` → ${displayWeight(rec.suggestedWeightKg)} ${weightUnit}`
    : rec.state === 'REDUCE_WEIGHT' && rec.suggestedWeightKg != null
    ? ` → ${displayWeight(rec.suggestedWeightKg)} ${weightUnit}`
    : rec.state === 'INCREASE_REPS' && rec.suggestedReps != null
    ? ` → ${rec.suggestedReps} reps`
    : ''

  return (
    <div
      className={cn(
        'flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium mt-2',
        cfg.color,
      )}
    >
      {cfg.icon}
      <span className="flex-1 leading-tight">
        {cfg.label}{detail}
      </span>
      <button
        onClick={() => setDismissed(true)}
        className="shrink-0 opacity-50 hover:opacity-100 transition-opacity text-current ml-1"
        aria-label="Dismiss progression tip"
      >
        ×
      </button>
    </div>
  )
}
