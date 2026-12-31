'use client'

import { useState, useEffect, useMemo, useRef } from 'react'
import { AlertCircle, Info, Loader2 } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { cn } from '@/lib/utils'
import { useWeightUnit } from '@/lib/hooks/use-weight-unit'
import {
  calcWeightGoalTimeline,
  calcMilestones,
  calcWeeklyProjection,
  isValidHeightCm,
  LOSS_RATE_OPTIONS_KG,
  GAIN_RATE_OPTIONS_KG,
  type WeightGoalDirection,
} from '@/lib/calculators/weight-goal'
import { CalculatorSources } from '@/components/calculators/calculator-sources'

const LBS_PER_KG = 2.20462

function fmtRateLabel(rateKg: number, unit: 'lbs' | 'kg'): string {
  if (unit === 'lbs') {
    const lbs = Math.round(rateKg * LBS_PER_KG * 10) / 10
    return `~${lbs} lb / week`
  }
  return `~${rateKg} kg / week`
}

function fmtWeightDisplay(kg: number, unit: 'lbs' | 'kg'): string {
  if (unit === 'lbs') return `${Math.round(kg * LBS_PER_KG * 10) / 10} lbs`
  return `${kg} kg`
}

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

function fmtProjectedDate(d: Date): string {
  // Local-time methods so projected date matches the user's calendar, not UTC.
  return `${MONTH_NAMES[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`
}

export default function WeightGoalPage() {
  const { unit, setUnit, toDisplay, fromInput, initialized } = useWeightUnit()

  const [profileLoading, setProfileLoading] = useState(true)
  const [hasProfileWeight, setHasProfileWeight] = useState(false)
  const [profileWeightKg, setProfileWeightKg] = useState<number | null>(null)
  const [profileHeightCm, setProfileHeightCm] = useState<number | null>(null)
  const prefillApplied = useRef(false)
  const heightPrefillApplied = useRef(false)

  const [currentStr, setCurrentStr]   = useState('')
  const [goalStr, setGoalStr]         = useState('')
  const [ageStr, setAgeStr]           = useState('')
  const [heightStr, setHeightStr]     = useState('')
  const [affirmedNotPregnant, setAffirmedNotPregnant] = useState(false)
  const [rateKg, setRateKg]           = useState(0.5)

  const [startDateStr, setStartDateStr] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })

  const startDate = useMemo(() => {
    // Empty string → default to today (intentional, not an error).
    if (!startDateStr.trim()) return new Date()
    const parts = startDateStr.split('-').map(Number)
    if (parts.length !== 3 || parts.some(v => !Number.isInteger(v) || isNaN(v))) return new Date(NaN)
    const [y, m, d] = parts
    if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return new Date(NaN)
    const date = new Date(y, m - 1, d)
    // Reject calendar rollovers: e.g. Feb 31 silently becomes Mar 3 without this check.
    if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return new Date(NaN)
    return Number.isFinite(date.getTime()) ? date : new Date(NaN)
  }, [startDateStr])

  // Profile fetch: store canonical kg only. Display conversion applied separately
  // after the weight unit hook has initialized from localStorage (see effect below).
  useEffect(() => {
    fetch('/api/profile')
      .then(r => r.json())
      .then(({ profile }: { profile: { weightKg?: number | null; heightCm?: number | null } }) => {
        const wkg = profile?.weightKg != null ? Number(profile.weightKg) : null
        if (wkg != null && wkg > 0) {
          setProfileWeightKg(wkg)
          setHasProfileWeight(true)
        }
        const hcm = profile?.heightCm != null ? Number(profile.heightCm) : null
        if (hcm != null && isValidHeightCm(hcm)) setProfileHeightCm(hcm)
      })
      .catch(() => {})
      .finally(() => setProfileLoading(false))
  }, [])

  // Apply the profile weight prefill exactly once, after the unit hook has read
  // localStorage. Without this gate, `toDisplay` captures the default 'lbs' unit
  // before a saved 'kg' preference loads, corrupting the displayed value.
  useEffect(() => {
    if (!initialized || prefillApplied.current || profileWeightKg == null) return
    setCurrentStr(toDisplay(profileWeightKg))
    prefillApplied.current = true
  }, [initialized, profileWeightKg, toDisplay])

  // Apply profile height prefill once after unit init. Height display depends on the
  // unit (cm in kg mode, inches in lbs mode), so we gate on `initialized` as well.
  useEffect(() => {
    if (!initialized || heightPrefillApplied.current || profileHeightCm == null) return
    setHeightStr(
      unit === 'lbs'
        ? String(Math.round(profileHeightCm / 2.54 * 10) / 10)
        : String(profileHeightCm)
    )
    heightPrefillApplied.current = true
  }, [initialized, profileHeightCm, unit])

  const currentKg = useMemo(() => fromInput(currentStr) ?? null, [currentStr, fromInput])
  const goalKg    = useMemo(() => fromInput(goalStr)    ?? null, [goalStr,    fromInput])

  // Strict integer-only age validation: "30.5", "30abc", "" all produce null.
  const ageNum = useMemo((): number | null => {
    if (!ageStr.trim()) return null
    const n = Number(ageStr.trim())
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) return null
    return n
  }, [ageStr])

  const ageBlank   = ageStr.trim() === ''
  const isMinor    = ageNum != null && ageNum < 20
  const ageInvalid = !ageBlank && (ageNum == null || ageNum > 120)
  const ageAdult   = ageNum != null && ageNum >= 20 && ageNum <= 120

  // Derive direction from inputs so the rate selector responds before results are shown
  const direction = useMemo<WeightGoalDirection | null>(() => {
    if (currentKg == null || goalKg == null) return null
    const diff = goalKg - currentKg
    if (diff < -0.05) return 'loss'
    if (diff > 0.05) return 'gain'
    return 'maintain'
  }, [currentKg, goalKg])

  // Gain rates are capped at 0.5 kg/week; loss rates allow up to 1.0 kg/week
  const rateOptions = direction === 'gain' ? GAIN_RATE_OPTIONS_KG : LOSS_RATE_OPTIONS_KG

  // Clamp the effective rate when direction switches to gain; restores on switch back to loss
  const effectiveRateKg = direction === 'gain' && rateKg > 0.5 ? 0.5 : rateKg

  // Height in canonical cm, derived from the display-unit input.
  const heightCm = useMemo((): number | null => {
    if (!heightStr.trim()) return null
    const n = Number(heightStr.trim())
    if (!Number.isFinite(n) || n <= 0) return null
    return unit === 'lbs' ? Math.round(n * 2.54 * 10) / 10 : n  // inches → cm or cm directly
  }, [heightStr, unit])

  // Age and pregnancy attestation are both required to show any results.
  const result = useMemo(() => {
    if (currentKg == null || goalKg == null || !ageAdult || !affirmedNotPregnant) return null
    return calcWeightGoalTimeline(currentKg, goalKg, effectiveRateKg, startDate, heightCm ?? undefined)
  }, [currentKg, goalKg, effectiveRateKg, ageAdult, affirmedNotPregnant, startDate, heightCm])

  const milestones = useMemo(() => {
    if (!result?.ok || result.direction === 'maintain' || currentKg == null || goalKg == null) return []
    return calcMilestones(currentKg, goalKg, effectiveRateKg, startDate)
  }, [result, currentKg, goalKg, effectiveRateKg, startDate])

  const projection = useMemo(() => {
    if (!result?.ok || result.direction === 'maintain' || currentKg == null || goalKg == null) return []
    return calcWeeklyProjection(currentKg, goalKg, effectiveRateKg, startDate)
  }, [result, currentKg, goalKg, effectiveRateKg, startDate])

  const placeholder = unit === 'lbs' ? '165' : '75'

  function handleUnitSwitch(next: 'lbs' | 'kg') {
    if (next === unit) return
    if (currentKg != null) {
      setCurrentStr(
        next === 'lbs'
          ? String(Math.round(currentKg * LBS_PER_KG * 10) / 10)
          : String(currentKg)
      )
    }
    if (goalKg != null) {
      setGoalStr(
        next === 'lbs'
          ? String(Math.round(goalKg * LBS_PER_KG * 10) / 10)
          : String(goalKg)
      )
    }
    // Convert height: lbs mode shows inches, kg mode shows cm (1 in = 2.54 cm)
    if (heightCm != null) {
      setHeightStr(
        next === 'lbs'
          ? String(Math.round(heightCm / 2.54 * 10) / 10)
          : String(heightCm)
      )
    }
    setUnit(next)
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-8 md:px-8">
      <PageHeader
        title="Weight-Goal Timeline"
        backHref="/calculators"
        subtitle="Illustrative estimate — actual results are nonlinear"
      />

      <div className="mt-6 space-y-4">

        {/* Unit toggle + weight inputs */}
        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
              Weights
            </p>
            <div className="flex rounded-lg border border-zinc-200 dark:border-zinc-700 overflow-hidden text-[11px]">
              {(['lbs', 'kg'] as const).map(u => (
                <button
                  key={u}
                  type="button"
                  onClick={() => handleUnitSwitch(u)}
                  className={cn(
                    'px-2.5 py-1 transition-colors',
                    unit === u
                      ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 font-semibold'
                      : 'text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                  )}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>

          {profileLoading ? (
            <div className="flex items-center gap-2 py-4 justify-center">
              <Loader2 className="size-4 animate-spin text-zinc-400" />
              <span className="text-sm text-zinc-400">Loading profile…</span>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-zinc-400 mb-1.5">Current weight</p>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={currentStr}
                    onChange={e => setCurrentStr(e.target.value)}
                    placeholder={placeholder}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-3 text-lg font-bold text-center text-zinc-900 dark:text-white placeholder:text-zinc-300 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <p className="text-xs text-zinc-400 mb-1.5">Goal weight</p>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={goalStr}
                    onChange={e => setGoalStr(e.target.value)}
                    placeholder={placeholder}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-3 text-lg font-bold text-center text-zinc-900 dark:text-white placeholder:text-zinc-300 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
              {hasProfileWeight && (
                <p className="text-xs text-zinc-400">
                  Current weight pre-populated from your profile. Changes here won't affect your profile.
                </p>
              )}
            </>
          )}
        </div>

        {/* Age + height inputs */}
        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
          <div>
            <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
              Age &amp; height
            </p>
            <p className="text-xs text-zinc-400 mt-0.5">
              This calculator uses adult BMI references and is for ages 20 and older. Height is required to screen for unsafe goals.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-zinc-400 mb-1.5">Age (years)</p>
              <input
                type="number"
                inputMode="numeric"
                value={ageStr}
                onChange={e => setAgeStr(e.target.value)}
                placeholder="30"
                min={1}
                max={120}
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-3 text-lg font-bold text-center text-zinc-900 dark:text-white placeholder:text-zinc-300 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <p className="text-xs text-zinc-400 mb-1.5">
                {unit === 'lbs' ? 'Height (inches)' : 'Height (cm)'}
              </p>
              <input
                type="number"
                inputMode="decimal"
                value={heightStr}
                onChange={e => setHeightStr(e.target.value)}
                placeholder={unit === 'lbs' ? '65' : '170'}
                min={unit === 'lbs' ? 20 : 50}
                max={unit === 'lbs' ? 118 : 300}
                step={0.5}
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-3 text-lg font-bold text-center text-zinc-900 dark:text-white placeholder:text-zinc-300 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        </div>

        {/* Eligibility attestation */}
        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={affirmedNotPregnant}
              onChange={e => setAffirmedNotPregnant(e.target.checked)}
              className="mt-0.5 size-4 accent-emerald-500 shrink-0"
            />
            <span className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              I confirm I am not currently pregnant or breastfeeding, and I am not under medical supervision for a weight-related condition.
            </span>
          </label>
        </div>

        {/* Rate selector */}
        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
          <div>
            <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
              Estimated weekly rate
            </p>
            <p className="text-xs text-zinc-400 mt-0.5">
              A slower rate is generally more sustainable.
            </p>
          </div>
          <div className="space-y-1.5">
            {rateOptions.map(r => (
              <button
                key={r}
                onClick={() => setRateKg(r)}
                className={cn(
                  'w-full flex items-center gap-3 rounded-xl border px-4 py-2.5 text-left transition-all',
                  effectiveRateKg === r
                    ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/10'
                    : 'border-zinc-200 dark:border-zinc-700 hover:border-zinc-300 dark:hover:border-zinc-600'
                )}
              >
                <div className={cn(
                  'size-3.5 rounded-full border-2 shrink-0',
                  effectiveRateKg === r
                    ? 'border-emerald-500 bg-emerald-500'
                    : 'border-zinc-300 dark:border-zinc-600'
                )} />
                <p className={cn(
                  'text-sm font-medium',
                  effectiveRateKg === r ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-700 dark:text-zinc-300'
                )}>
                  {fmtRateLabel(r, unit)}
                </p>
              </button>
            ))}
          </div>
        </div>
        {/* Start date */}
        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
          <div>
            <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
              Start date
            </p>
            <p className="text-xs text-zinc-400 mt-0.5">Projected dates use this as day 0. Defaults to today.</p>
          </div>
          <input
            type="date"
            value={startDateStr}
            onChange={e => setStartDateStr(e.target.value)}
            className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-3 text-sm font-medium text-zinc-900 dark:text-white focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {/* Results */}
      <div className="mt-6 space-y-4">

        {/* Attestation prompt */}
        {!affirmedNotPregnant && ageAdult && (
          <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-5 py-4 text-center">
            <p className="text-sm text-zinc-400">Confirm the eligibility statement above to view your plan.</p>
          </div>
        )}

        {/* Age required prompt */}
        {ageBlank && (
          <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-5 py-4 text-center">
            <p className="text-sm text-zinc-400">Enter your age above to continue.</p>
          </div>
        )}

        {/* Under-20 block */}
        {!ageBlank && isMinor && (
          <div className="rounded-2xl border border-amber-200 dark:border-amber-800/40 bg-amber-50 dark:bg-amber-900/10 px-5 py-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="size-5 text-amber-500 shrink-0 mt-0.5" />
              <p className="text-sm text-amber-700 dark:text-amber-400">
                This calculator uses adult BMI references and is intended for ages 20 and older. For guidance on healthy weight management for those under 20, please consult a healthcare provider or registered dietitian.
              </p>
            </div>
          </div>
        )}

        {/* Invalid age */}
        {ageInvalid && (
          <div className="rounded-2xl border border-red-200 dark:border-red-800/40 bg-red-50 dark:bg-red-900/10 px-5 py-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="size-5 text-red-500 shrink-0 mt-0.5" />
              <p className="text-sm text-red-700 dark:text-red-400">
                Enter a valid whole-number age between 20 and 120.
              </p>
            </div>
          </div>
        )}

        {/* Weights prompt (only shown once age and attestation are satisfied) */}
        {ageAdult && affirmedNotPregnant && (currentKg == null || goalKg == null) && (
          <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-5 py-4 text-center">
            <p className="text-sm text-zinc-400">
              {currentKg == null
                ? 'Enter your current weight above to get started.'
                : 'Enter your goal weight to see the estimated timeline.'}
            </p>
          </div>
        )}

        {/* Error */}
        {ageAdult && affirmedNotPregnant && result != null && !result.ok && (
          <div className="rounded-2xl border border-red-200 dark:border-red-800/40 bg-red-50 dark:bg-red-900/10 px-5 py-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="size-5 text-red-500 shrink-0 mt-0.5" />
              <p className="text-sm text-red-700 dark:text-red-400">{result.message}</p>
            </div>
          </div>
        )}

        {/* Already at goal */}
        {ageAdult && affirmedNotPregnant && result?.ok && result.direction === 'maintain' && (
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/40 bg-emerald-50 dark:bg-emerald-900/10 px-5 py-4">
            <div className="flex items-start gap-3">
              <Info className="size-5 text-emerald-500 shrink-0 mt-0.5" />
              <p className="text-sm text-emerald-700 dark:text-emerald-400">
                Your current and goal weights are the same — you're already at your target.
              </p>
            </div>
          </div>
        )}

        {/* Timeline result */}
        {ageAdult && affirmedNotPregnant && result?.ok && result.direction !== 'maintain' && (
          <>
            <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
              <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide mb-4">
                Estimated timeline
              </p>

              <div className="grid grid-cols-3 gap-3 mb-4">
                <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800 px-3 py-3 text-center">
                  <p className="text-[10px] text-zinc-400 mb-1">
                    {result.direction === 'loss' ? 'To lose' : 'To gain'}
                  </p>
                  <p className="text-xl font-black text-zinc-900 dark:text-white leading-tight">
                    {fmtWeightDisplay(result.weightDiffKg, unit)}
                  </p>
                </div>

                <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800 px-3 py-3 text-center">
                  <p className="text-[10px] text-zinc-400 mb-1">Weeks</p>
                  <p className="text-3xl font-black text-emerald-600 dark:text-emerald-400 leading-tight">
                    {result.weeks}
                  </p>
                </div>

                <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800 px-3 py-3 text-center">
                  <p className="text-[10px] text-zinc-400 mb-1">Months</p>
                  <p className="text-xl font-black text-zinc-900 dark:text-white leading-tight">
                    {(result.weeks / 4.33).toFixed(1)}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800 px-4 py-3 flex items-center justify-between">
                <p className="text-xs text-zinc-400">Projected around</p>
                <p className="text-sm font-bold text-zinc-900 dark:text-white">
                  {fmtProjectedDate(result.projectedDate)}
                </p>
              </div>

              <p className="text-xs text-zinc-400 mt-3 leading-relaxed">
                At <strong className="text-zinc-500">{fmtRateLabel(effectiveRateKg, unit)}</strong> of change. Illustrative estimate only.
              </p>
            </div>

            {/* Milestones */}
            {milestones.length > 0 && (
              <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
                <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide mb-3">
                  Milestones
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {milestones.map(m => (
                    <div key={m.percent} className="rounded-xl bg-zinc-50 dark:bg-zinc-800 p-3">
                      <p className="text-[10px] font-semibold text-zinc-400 mb-1">{m.label}</p>
                      <p className="text-sm font-bold text-zinc-900 dark:text-white leading-tight">
                        {fmtWeightDisplay(m.weightKg, unit)}
                      </p>
                      <p className="text-[10px] text-zinc-400 mt-1">Week {m.estimatedWeeks}</p>
                      <p className="text-[10px] text-zinc-400">{fmtProjectedDate(m.estimatedDate)}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Weekly projection table */}
            {projection.length > 0 && (
              <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
                <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide mb-3">
                  Weekly projection
                </p>
                <div className="overflow-y-auto max-h-64 -mx-1">
                  <table className="w-full text-sm min-w-0">
                    <thead className="sticky top-0 bg-white dark:bg-zinc-900">
                      <tr className="text-left border-b border-zinc-100 dark:border-zinc-800">
                        <th className="pb-2 text-xs font-semibold text-zinc-400 pl-1">Wk</th>
                        <th className="pb-2 text-xs font-semibold text-zinc-400 text-right">Weight</th>
                        <th className="pb-2 text-xs font-semibold text-zinc-400 text-right pr-1">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-50 dark:divide-zinc-800/50">
                      {projection.map(row => (
                        <tr key={row.week}>
                          <td className="py-1.5 text-xs text-zinc-400 tabular-nums pl-1">{row.week}</td>
                          <td className="py-1.5 text-sm font-medium text-right tabular-nums text-zinc-900 dark:text-white">
                            {fmtWeightDisplay(row.weightKg, unit)}
                          </td>
                          <td className="py-1.5 text-xs text-right text-zinc-400 pr-1">
                            {fmtProjectedDate(row.date)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {result?.ok && projection.length < result.weeks && (
                  <p className="text-xs text-zinc-400 mt-2">
                    Showing {projection.length} of {result.weeks} weeks.
                  </p>
                )}
                <p className="text-[10px] text-zinc-400 mt-2">Mathematical projection only — not a prediction or guarantee.</p>
              </div>
            )}

            {/* Disclaimers */}
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-100 dark:border-amber-900/30 bg-amber-50 dark:bg-amber-900/10 px-4 py-3">
              <AlertCircle className="size-4 text-amber-500 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-700 dark:text-amber-400 leading-relaxed">
                Weight change is nonlinear — weekly fluctuations, water retention, and adaptation all affect actual progress.
                This is a mathematical illustration, not a prediction or guarantee.
                Not appropriate during pregnancy or breastfeeding, or for anyone with an eating disorder or medical condition affecting weight.
                Not medical advice. Consult a healthcare provider before starting any weight-change programme.
              </p>
            </div>

            <CalculatorSources sources={[
              { label: 'Hall KD et al. (2011) — quantification of caloric intake for body-weight change (PubMed)', href: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC3302369/' },
              { label: 'Healthy weight loss rate — CDC Healthy Weight guidance', href: 'https://www.cdc.gov/healthy-weight/losing-weight/index.html' },
            ]} />
          </>
        )}
      </div>
    </div>
  )
}
