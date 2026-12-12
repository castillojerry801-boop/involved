'use client'

import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import { Dumbbell, TrendingUp, Scale, Trophy, Loader2, Flame, Target, BarChart3, ChevronDown, ChevronUp, Plus, ClipboardList } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PageHeader } from '@/components/layout/PageHeader'
import { useWeightUnit } from '@/lib/hooks/use-weight-unit'
import { useBodyUnit } from '@/lib/hooks/use-body-unit'
import { useDistanceUnit, type DistanceUnit, MI_PER_KM } from '@/lib/hooks/use-distance-unit'

// ─── Types ────────────────────────────────────────────────────────────────────

interface WeekBucket { week: string; totalKg: number; sessions: number }
interface PREntry { exerciseId: string; exerciseName: string; metric: string; value: number; unit: string; achievedAt: string }
interface MuscleEntry { muscle: string; bodyPart: string; workingSets: number; totalVolumeKg: number; sessionCount: number; lastTrainedAt: string }

interface Summary {
  workoutsThisMonth:  number
  avgWeeklyWorkouts:  number
  avgDailyCalories:   number | null
  latestBodyWeightKg: number | null
  weeklyVolume:       WeekBucket[]
  topPRs:             PREntry[]
}

interface VolumeData { muscles: MuscleEntry[] }

interface MeasurementBaseline {
  weightKg: number | null
  chestCm:  number | null
  waistCm:  number | null
  hipsCm:   number | null
  source:   'intake'
}

interface MeasurementEntry {
  id:            string
  userId:        string
  date:          string
  weightKg:      number | null
  chestCm:       number | null
  waistCm:       number | null
  hipsCm:        number | null
  loggedByUser:  { id: string; displayName: string | null }
}

interface MeasurementData {
  entries:      MeasurementEntry[]
  baseline:     MeasurementBaseline | null
  trainerName:  string | null
  sharingState: { measurementSharing: boolean; trainerCanLog: boolean }
}

interface CheckIn {
  id:            string
  dueDate:       string
  status:        'scheduled' | 'submitted' | 'reviewed' | 'paused' | 'skipped'
  wentWell:      string | null
  gotInTheWay:   string | null
  wantsHelpWith: string | null
  submittedAt:   string | null
}

interface CheckInData {
  schedule: { cadence: string; nextDueDate: string; pausedAt: string | null } | null
  upcoming: CheckIn | null
  past:     CheckIn[]
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtMetric(metric: string): string {
  const m: Record<string, string> = {
    weight: 'Max weight', estimated_1rm: 'Est. 1RM', reps: 'Max reps',
    duration: 'Duration', distance: 'Distance',
  }
  return m[metric] ?? metric
}

function fmtValue(value: number, metric: string, unit: string, distUnit: DistanceUnit = 'mi'): string {
  if (metric === 'duration') {
    const mins = Math.floor(value / 60)
    return mins > 0 ? `${mins}m` : `${value}s`
  }
  if (metric === 'distance') {
    const km = value / 1000
    if (distUnit === 'mi') {
      const mi = km * MI_PER_KM
      return mi >= 0.1 ? `${mi.toFixed(2)} mi` : `${Math.round(value)} m`
    }
    return km >= 1 ? `${km.toFixed(1)} km` : `${value} m`
  }
  const display = value % 1 === 0 ? value.toString() : value.toFixed(1)
  return `${display} ${unit}`
}

function shortWeek(iso: string): string {
  const d = new Date(iso + 'T00:00:00Z')
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

const BODY_PART_COLORS: Record<string, string> = {
  back:       'bg-blue-500',
  chest:      'bg-red-500',
  legs:       'bg-emerald-500',
  shoulders:  'bg-amber-500',
  arms:       'bg-purple-500',
  core:       'bg-orange-500',
  cardio:     'bg-sky-400',
}

// ─── Chart: Volume Bars ───────────────────────────────────────────────────────

function VolumeBars({ weeks }: { weeks: WeekBucket[] }) {
  const maxKg = Math.max(...weeks.map(w => w.totalKg), 1)

  return (
    <div className="space-y-1">
      <div className="flex items-end gap-1.5 h-28">
        {weeks.map((w, i) => {
          const pct = w.totalKg / maxKg
          const isLast = i === weeks.length - 1

          return (
            <div key={w.week} className="flex flex-1 flex-col items-center gap-1 h-full">
              <div className="flex-1 w-full flex items-end">
                {w.totalKg > 0 ? (
                  <div
                    className={cn(
                      'w-full rounded-t-md transition-all group relative',
                      isLast ? 'bg-emerald-500' : 'bg-zinc-200 dark:bg-zinc-700'
                    )}
                    style={{ height: `${Math.max(pct * 100, 4)}%` }}
                  >
                    <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[9px] font-semibold text-zinc-500 dark:text-zinc-400 opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none">
                      {w.totalKg >= 1000 ? `${(w.totalKg / 1000).toFixed(1)}t` : `${w.totalKg}kg`}
                    </span>
                  </div>
                ) : (
                  <div className="w-full rounded-t-md bg-zinc-100 dark:bg-zinc-800" style={{ height: '4%' }} />
                )}
              </div>
            </div>
          )
        })}
      </div>
      <div className="flex gap-1.5">
        {weeks.map((w, i) => (
          <div key={w.week} className={cn('flex-1 text-center text-[9px] truncate', i === weeks.length - 1 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-zinc-400')}>
            {shortWeek(w.week)}
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Muscle Frequency ────────────────────────────────────────────────────────

function MuscleFrequency({ muscles }: { muscles: MuscleEntry[] }) {
  const top = muscles.slice(0, 10)
  const maxSets = Math.max(...top.map(m => m.workingSets), 1)

  if (top.length === 0) return (
    <p className="text-sm text-zinc-400 py-4 text-center">No workout data yet.</p>
  )

  return (
    <div className="space-y-2.5">
      {top.map(m => {
        const colorClass = BODY_PART_COLORS[m.bodyPart.toLowerCase()] ?? 'bg-zinc-400'
        const pct = (m.workingSets / maxSets) * 100

        return (
          <div key={m.muscle} className="space-y-0.5">
            <div className="flex items-center justify-between text-xs">
              <span className="capitalize text-zinc-700 dark:text-zinc-300">{m.muscle}</span>
              <span className="text-zinc-400">{m.workingSets} sets · {m.sessionCount} sessions</span>
            </div>
            <div className="h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
              <div
                className={cn('h-full rounded-full transition-all', colorClass)}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ─── Stat Card ────────────────────────────────────────────────────────────────

function StatCard({ icon: Icon, label, value, sub, highlight = false }: {
  icon: React.ElementType; label: string; value: string; sub?: string; highlight?: boolean
}) {
  return (
    <div className={cn(
      'rounded-2xl border p-4 flex flex-col gap-1',
      highlight
        ? 'border-emerald-200 dark:border-emerald-800/50 bg-emerald-50 dark:bg-emerald-900/10'
        : 'border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900'
    )}>
      <Icon className={cn('size-4', highlight ? 'text-emerald-500' : 'text-zinc-400')} />
      <p className="text-xs text-zinc-400 mt-0.5">{label}</p>
      <p className={cn('text-2xl font-black', highlight ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-900 dark:text-white')}>{value}</p>
      {sub && <p className="text-[11px] text-zinc-400">{sub}</p>}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ProgressPage() {
  const { unit, toDisplay } = useWeightUnit()
  const { unit: bUnit, toDisplay: bToDisplay, fromInput: bFromInput } = useBodyUnit()
  const { unit: distUnit } = useDistanceUnit()
  const [summary, setSummary] = useState<Summary | null>(null)
  const [volume, setVolume] = useState<VolumeData | null>(null)
  const [loading, setLoading] = useState(true)
  const [volumeDays, setVolumeDays] = useState(28)

  // Measurements state
  const [mData, setMData] = useState<MeasurementData | null>(null)
  const [mLoading, setMLoading] = useState(true)
  const [mExpanded, setMExpanded] = useState(false)
  const [logOpen, setLogOpen] = useState(false)
  const [logDate, setLogDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [logWeight, setLogWeight] = useState('')
  const [logChest, setLogChest] = useState('')
  const [logWaist, setLogWaist] = useState('')
  const [logHips, setLogHips] = useState('')
  const [logSaving, setLogSaving] = useState(false)
  const [logError, setLogError] = useState<string | null>(null)

  // Check-in state
  const [ciData, setCiData] = useState<CheckInData | null>(null)
  const [ciWentWell, setCiWentWell] = useState('')
  const [ciGotInWay, setCiGotInWay] = useState('')
  const [ciWantsHelp, setCiWantsHelp] = useState('')
  const [ciSaving, setCiSaving] = useState(false)
  const [ciError, setCiError] = useState('')

  const fetchMeasurements = useCallback(() => {
    setMLoading(true)
    fetch('/api/training/measurements')
      .then(r => r.json() as Promise<MeasurementData>)
      .then(d => setMData(d))
      .catch(() => setMData(null))
      .finally(() => setMLoading(false))
  }, [])

  useEffect(() => {
    setLoading(true)
    Promise.all([
      fetch('/api/analytics/summary').then(r => r.json() as Promise<Summary>),
      fetch(`/api/training/volume?days=${volumeDays}`).then(r => r.json() as Promise<VolumeData>),
    ]).then(([s, v]) => {
      setSummary(s)
      setVolume(v)
    }).finally(() => setLoading(false))
  }, [volumeDays])

  useEffect(() => { fetchMeasurements() }, [fetchMeasurements])

  useEffect(() => {
    fetch('/api/training/checkins')
      .then(r => r.json() as Promise<CheckInData>)
      .then(d => setCiData(d))
      .catch(() => {})
  }, [])

  const handleLogSubmit = async () => {
    const weightKg = logWeight ? (unit === 'lbs' ? Number(logWeight) / 2.20462 : Number(logWeight)) : undefined
    const chestCm  = logChest  ? bFromInput(logChest)  : undefined
    const waistCm  = logWaist  ? bFromInput(logWaist)  : undefined
    const hipsCm   = logHips   ? bFromInput(logHips)   : undefined
    if (!weightKg && !chestCm && !waistCm && !hipsCm) { setLogError('Enter at least one measurement.'); return }
    setLogSaving(true); setLogError(null)
    const r = await fetch('/api/training/measurements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: logDate, weightKg, chestCm, waistCm, hipsCm }),
    })
    setLogSaving(false)
    if (!r.ok) { setLogError('Failed to save. Try again.'); return }
    setLogWeight(''); setLogChest(''); setLogWaist(''); setLogHips(''); setLogOpen(false)
    fetchMeasurements()
  }

  const handleCheckInSubmit = async () => {
    if (!ciData?.upcoming || ciData.upcoming.status !== 'scheduled') return
    setCiSaving(true)
    setCiError('')
    try {
      const response = await fetch('/api/training/checkins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          checkInId: ciData.upcoming.id,
          wentWell: ciWentWell,
          gotInTheWay: ciGotInWay,
          wantsHelpWith: ciWantsHelp,
        }),
      })
      if (!response.ok) {
        setCiError(response.status === 409 ? 'This check-in changed. Reload Progress and try again.' : 'Could not submit. Try again.')
        return
      }
      setCiData(prev => prev?.upcoming ? { ...prev, upcoming: { ...prev.upcoming, status: 'submitted' } } : prev)
    } catch {
      setCiError('Could not submit. Try again.')
    } finally {
      setCiSaving(false)
    }
  }

  const handleSharingToggle = async (field: 'measurementSharing' | 'trainerCanLog', val: boolean) => {
    if (!mData) return
    setMData(prev => prev ? { ...prev, sharingState: { ...prev.sharingState, [field]: val } } : prev)
    await fetch('/api/training/measurements/sharing', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [field]: val }),
    })
  }

  if (loading) return (
    <div className="flex justify-center py-20">
      <Loader2 className="size-6 animate-spin text-zinc-400" />
    </div>
  )

  const hasAnyData = (summary?.workoutsThisMonth ?? 0) > 0 || (summary?.topPRs.length ?? 0) > 0

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 md:px-8 space-y-5">

      {/* Header */}
      <PageHeader
        title="Progress"
        subtitle={!hasAnyData ? 'Start logging workouts and food to see your stats.' : undefined}
        className="mb-0"
      />

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-3">
        <StatCard
          icon={Dumbbell}
          label="Workouts this month"
          value={summary?.workoutsThisMonth != null ? String(summary.workoutsThisMonth) : '—'}
          highlight={(summary?.workoutsThisMonth ?? 0) > 0}
        />
        <StatCard
          icon={TrendingUp}
          label="Avg per week"
          value={summary?.avgWeeklyWorkouts != null ? `${summary.avgWeeklyWorkouts}` : '—'}
          sub="last 8 weeks"
        />
        <StatCard
          icon={Flame}
          label="Avg daily calories"
          value={summary?.avgDailyCalories != null ? `${summary.avgDailyCalories}` : '—'}
          sub="last 30 days"
        />
        <StatCard
          icon={Scale}
          label="Body weight"
          value={summary?.latestBodyWeightKg != null ? `${toDisplay(summary.latestBodyWeightKg)} ${unit}` : '—'}
        />
      </div>

      {/* Volume chart */}
      <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
        <div className="flex items-center justify-between mb-4">
          <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide flex items-center gap-1.5">
            <BarChart3 className="size-3.5" /> Weekly volume
          </p>
          <span className="text-[11px] text-zinc-400">kg lifted</span>
        </div>
        {summary?.weeklyVolume ? (
          <VolumeBars weeks={summary.weeklyVolume} />
        ) : (
          <div className="h-28 flex items-center justify-center">
            <p className="text-sm text-zinc-400">No workout data yet</p>
          </div>
        )}
      </div>

      {/* Muscle frequency */}
      <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
        <div className="flex items-center justify-between mb-4">
          <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide flex items-center gap-1.5">
            <Target className="size-3.5" /> Muscle frequency
          </p>
          <div className="flex rounded-lg border border-zinc-200 dark:border-zinc-700 overflow-hidden text-[11px]">
            {[7, 28, 90].map(d => (
              <button
                key={d}
                onClick={() => setVolumeDays(d)}
                className={cn(
                  'px-2 py-1 transition-colors',
                  volumeDays === d
                    ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 font-semibold'
                    : 'text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                )}
              >
                {d === 7 ? '7d' : d === 28 ? '4w' : '3m'}
              </button>
            ))}
          </div>
        </div>
        <MuscleFrequency muscles={volume?.muscles ?? []} />
      </div>

      {/* Personal records */}
      <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
        <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide flex items-center gap-1.5 mb-4">
          <Trophy className="size-3.5 text-amber-500" /> Personal records
        </p>

        {!summary?.topPRs.length ? (
          <p className="text-sm text-zinc-400 py-4 text-center">
            Complete workouts to set personal records.
          </p>
        ) : (
          <div className="space-y-1">
            {summary.topPRs.map((pr, i) => (
              <div
                key={i}
                className="flex items-center justify-between py-2 border-b border-zinc-50 dark:border-zinc-800/50 last:border-0"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-900 dark:text-white truncate">{pr.exerciseName}</p>
                  <p className="text-[11px] text-zinc-400">{fmtMetric(pr.metric)}</p>
                </div>
                <div className="text-right shrink-0 ml-3">
                  <p className="text-sm font-black text-zinc-900 dark:text-white">{fmtValue(pr.value, pr.metric, pr.unit, distUnit)}</p>
                  <p className="text-[11px] text-zinc-400">{pr.achievedAt.slice(0, 10)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Check-in card */}
      {ciData?.upcoming && (ciData.upcoming.status === 'scheduled' || ciData.upcoming.status === 'submitted') && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/40 bg-emerald-50 dark:bg-emerald-900/10 p-4">
          <div className="flex items-center gap-2 mb-3">
            <ClipboardList className="size-4 text-emerald-600 dark:text-emerald-400" />
            <p className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
              Check-in due {new Date(ciData.upcoming.dueDate.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}
            </p>
          </div>

          {ciData.upcoming.status === 'submitted' ? (
            <p className="text-sm text-emerald-700 dark:text-emerald-400">Check-in submitted — waiting for your trainer to review.</p>

          ) : (
            <div className="space-y-3">
              {[
                { label: 'What went well?',              val: ciWentWell,  set: setCiWentWell },
                { label: 'What got in the way?',         val: ciGotInWay,  set: setCiGotInWay },
                { label: 'What do you want help with?',  val: ciWantsHelp, set: setCiWantsHelp },
              ].map(({ label, val, set }) => (
                <div key={label}>
                  <label className="text-xs font-medium text-emerald-700 dark:text-emerald-400 block mb-1">{label}</label>
                  <textarea
                    value={val}
                    onChange={e => set(e.target.value)}
                    rows={2}
                    placeholder="Optional…"
                    className="w-full rounded-xl border border-emerald-200 dark:border-emerald-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-white focus:outline-none resize-none"
                  />
                </div>
              ))}
              <div className="flex items-center justify-between">
                <button
                  onClick={() => { setMExpanded(true); setLogOpen(true); document.getElementById('measurements')?.scrollIntoView() }}
                  className="text-xs text-emerald-600 dark:text-emerald-400 font-medium hover:opacity-70"
                >
                  + Log a measurement ↓
                </button>
                <button
                  onClick={() => void handleCheckInSubmit()}
                  disabled={ciSaving}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2 text-sm font-bold hover:bg-emerald-700 disabled:opacity-40"
                >
                  {ciSaving && <Loader2 className="size-3.5 animate-spin" />}
                  Submit check-in
                </button>
              </div>
              {ciError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{ciError}</p>}
            </div>
          )}
        </div>
      )}

      <div id="measurements" className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
        <button
          onClick={() => setMExpanded(e => !e)}
          className="flex w-full items-center justify-between px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors"
        >
          <div className="flex items-center gap-2">
            <Scale className="size-3.5 text-zinc-400" />
            <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wide">Measurements</span>
            {mData && mData.entries.length > 0 && (
              <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-500">{mData.entries.length}</span>
            )}
          </div>
          {mExpanded ? <ChevronUp className="size-4 text-zinc-400" /> : <ChevronDown className="size-4 text-zinc-400" />}
        </button>

        {mExpanded && (
          <div className="border-t border-zinc-100 dark:border-zinc-800 px-4 py-3 space-y-4">
            {mLoading ? (
              <div className="flex justify-center py-4"><Loader2 className="size-4 animate-spin text-zinc-400" /></div>
            ) : (
              <>
                {/* Baseline from intake */}
                {mData?.baseline && (
                  <div>
                    <p className="text-[11px] font-semibold text-zinc-400 uppercase mb-2">Starting point (from intake)</p>
                    <div className="flex flex-wrap gap-3 text-sm text-zinc-700 dark:text-zinc-300">
                      {mData.baseline.weightKg != null && <span>Weight: {toDisplay(mData.baseline.weightKg)} {unit}</span>}
                      {mData.baseline.chestCm  != null && <span>Chest: {bToDisplay(mData.baseline.chestCm)} {bUnit}</span>}
                      {mData.baseline.waistCm  != null && <span>Waist: {bToDisplay(mData.baseline.waistCm)} {bUnit}</span>}
                      {mData.baseline.hipsCm   != null && <span>Hips: {bToDisplay(mData.baseline.hipsCm)} {bUnit}</span>}
                    </div>
                  </div>
                )}

                {/* Log form toggle */}
                {!logOpen ? (
                  <button onClick={() => setLogOpen(true)} className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:opacity-80">
                    <Plus className="size-3.5" /> Log measurement
                  </button>
                ) : (
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 p-3 space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">Date</label>
                        <input type="date" value={logDate} onChange={e => setLogDate(e.target.value)}
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1.5 text-sm text-zinc-900 dark:text-white focus:outline-none" />
                      </div>
                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">Weight ({unit})</label>
                        <input type="number" value={logWeight} onChange={e => setLogWeight(e.target.value)} placeholder="—"
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1.5 text-sm text-zinc-900 dark:text-white focus:outline-none" />
                      </div>
                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">Chest ({bUnit})</label>
                        <input type="number" value={logChest} onChange={e => setLogChest(e.target.value)} placeholder="—"
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1.5 text-sm text-zinc-900 dark:text-white focus:outline-none" />
                      </div>
                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">Waist ({bUnit})</label>
                        <input type="number" value={logWaist} onChange={e => setLogWaist(e.target.value)} placeholder="—"
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1.5 text-sm text-zinc-900 dark:text-white focus:outline-none" />
                      </div>
                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">Hips ({bUnit})</label>
                        <input type="number" value={logHips} onChange={e => setLogHips(e.target.value)} placeholder="—"
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1.5 text-sm text-zinc-900 dark:text-white focus:outline-none" />
                      </div>
                    </div>
                    {logError && <p className="text-xs text-red-500">{logError}</p>}
                    <div className="flex gap-2">
                      <button onClick={() => { setLogOpen(false); setLogError(null) }}
                        className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 py-2 text-xs font-semibold text-zinc-500">
                        Cancel
                      </button>
                      <button onClick={() => void handleLogSubmit()} disabled={logSaving}
                        className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 text-white py-2 text-xs font-bold hover:bg-emerald-700 disabled:opacity-40">
                        {logSaving ? <Loader2 className="size-3 animate-spin" /> : null} Log
                      </button>
                    </div>
                  </div>
                )}

                {/* History */}
                {mData && mData.entries.length > 0 ? (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold text-zinc-400 uppercase mb-2">History</p>
                    {mData.entries.map(e => {
                      const weightChange = mData.baseline?.weightKg != null && e.weightKg != null
                        ? Number(e.weightKg) - mData.baseline.weightKg
                        : null
                      const displayChange = weightChange != null
                        ? (unit === 'lbs' ? weightChange * 2.20462 : weightChange)
                        : null
                      return (
                        <div key={e.id} className="rounded-xl border border-zinc-100 dark:border-zinc-800 px-3 py-2">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">{e.date.slice(0, 10)}</span>
                            <span className="text-[11px] text-zinc-400">
                              {e.loggedByUser.id === e.userId ? 'by you' : `by ${e.loggedByUser.displayName ?? 'trainer'}`}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-3 text-xs text-zinc-600 dark:text-zinc-400">
                            {e.weightKg != null && (
                              <span>
                                {toDisplay(Number(e.weightKg))} {unit}
                                {displayChange != null && (
                                  <span className={cn('ml-1 font-semibold', displayChange < 0 ? 'text-emerald-500' : displayChange > 0 ? 'text-amber-500' : 'text-zinc-400')}>
                                    ({displayChange > 0 ? '+' : ''}{Math.round(Math.abs(displayChange) * 10) / 10} {unit})
                                  </span>
                                )}
                              </span>
                            )}
                            {e.chestCm != null && <span>Chest: {bToDisplay(Number(e.chestCm))} {bUnit}</span>}
                            {e.waistCm != null && <span>Waist: {bToDisplay(Number(e.waistCm))} {bUnit}</span>}
                            {e.hipsCm  != null && <span>Hips: {bToDisplay(Number(e.hipsCm))} {bUnit}</span>}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-zinc-400 py-2 text-center">No measurements logged yet.</p>
                )}

                {/* Sharing toggles (only shown with active trainer) */}
                {mData?.trainerName && (
                  <div className="border-t border-zinc-100 dark:border-zinc-800 pt-3 space-y-2">
                    <p className="text-[11px] font-semibold text-zinc-400 uppercase">Sharing with {mData.trainerName}</p>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox"
                        checked={mData.sharingState.measurementSharing}
                        onChange={e => void handleSharingToggle('measurementSharing', e.target.checked)}
                        className="rounded" />
                      <span className="text-sm text-zinc-700 dark:text-zinc-300">Share measurements with {mData.trainerName}</span>
                    </label>
                    {mData.sharingState.measurementSharing && (
                      <label className="flex items-center gap-2 cursor-pointer ml-4">
                        <input type="checkbox"
                          checked={mData.sharingState.trainerCanLog}
                          onChange={e => void handleSharingToggle('trainerCanLog', e.target.checked)}
                          className="rounded" />
                        <span className="text-sm text-zinc-700 dark:text-zinc-300">Allow {mData.trainerName} to log measurements</span>
                      </label>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Empty state CTA */}
      {!hasAnyData && (
        <div className="rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 text-center">
          <p className="font-bold text-zinc-900 dark:text-white mb-1">Build your history</p>
          <p className="text-sm text-zinc-500 mb-4">
            Log food in Nutrition and workouts in Training — your charts fill in automatically.
          </p>
          <div className="flex gap-2 justify-center">
            <Link href="/nutrition" className="rounded-xl border border-zinc-200 dark:border-zinc-700 px-4 py-2 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors">
              Log food
            </Link>
            <Link href="/training/exercises" className="rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-4 py-2 text-sm font-bold hover:opacity-90 transition-opacity">
              Browse exercises
            </Link>
          </div>
        </div>
      )}

    </div>
  )
}
