'use client'

import { useState, useMemo } from 'react'
import { AlertCircle, Info } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { cn } from '@/lib/utils'
import {
  calcHRZonesFromAge,
  calcHRZonesFromAgeTraditional,
  calcHRZonesAdvanced,
  estimateMaxHR,
  estimateMaxHRTraditional,
} from '@/lib/calculators/heart-rate-zones'
import { CalculatorSources } from '@/components/calculators/calculator-sources'

type Mode = 'tanaka' | 'traditional' | 'measured_max' | 'karvonen'

const MODE_OPTIONS: Array<{ mode: Mode; label: string; description: string }> = [
  { mode: 'tanaka',       label: 'Tanaka (age)',      description: 'Modern: 208 − 0.7 × age' },
  { mode: 'traditional',  label: 'Traditional (age)', description: 'Classic: 220 − age' },
  { mode: 'measured_max', label: 'Measured max',      description: '% of measured max HR' },
  { mode: 'karvonen',     label: 'Karvonen',          description: 'Max + resting HR reserve' },
]

const METHOD_LABELS: Record<string, string> = {
  age_estimated:             'Tanaka formula (estimated)',
  age_estimated_traditional: 'Traditional formula (estimated)',
  measured_max:              '% of measured max HR',
  karvonen:                  'Karvonen heart-rate-reserve',
}

const ZONE_TEXT_COLORS = [
  'text-sky-600 dark:text-sky-400',
  'text-emerald-600 dark:text-emerald-400',
  'text-yellow-600 dark:text-yellow-500',
  'text-orange-500 dark:text-orange-400',
  'text-red-600 dark:text-red-500',
]

export default function HeartRateZonesPage() {
  const [mode, setMode] = useState<Mode>('tanaka')

  const [ageStr, setAgeStr]           = useState('')
  const [maxHRStr, setMaxHRStr]       = useState('')
  const [restingHRStr, setRestingHRStr] = useState('')

  const ageNum = useMemo(() => {
    if (!ageStr.trim()) return null
    const n = Number(ageStr)
    return Number.isFinite(n) && Number.isInteger(n) && n >= 0 ? n : null
  }, [ageStr])

  const maxHRNum = useMemo(() => {
    if (!maxHRStr.trim()) return null
    const n = Number(maxHRStr)
    return Number.isFinite(n) && Number.isInteger(n) && n > 0 ? n : null
  }, [maxHRStr])

  const restingHRNum = useMemo(() => {
    if (!restingHRStr.trim()) return null
    const n = Number(restingHRStr)
    return Number.isFinite(n) && Number.isInteger(n) && n > 0 ? n : null
  }, [restingHRStr])

  const isAgeBased = mode === 'tanaka' || mode === 'traditional'

  const result = useMemo(() => {
    if (mode === 'tanaka') {
      if (ageNum == null) return null
      return calcHRZonesFromAge(ageNum)
    }
    if (mode === 'traditional') {
      if (ageNum == null) return null
      return calcHRZonesFromAgeTraditional(ageNum)
    }
    if (mode === 'karvonen') {
      if (maxHRNum == null) return null
      if (!restingHRStr.trim()) return null
      return calcHRZonesAdvanced(maxHRNum, restingHRNum ?? -1)
    }
    if (maxHRNum == null) return null
    return calcHRZonesAdvanced(maxHRNum)
  }, [mode, ageNum, maxHRNum, restingHRNum, restingHRStr])

  const estimatedPreview = useMemo(() => {
    if (!isAgeBased || ageNum == null || ageNum < 10 || ageNum > 100) return null
    return mode === 'tanaka' ? estimateMaxHR(ageNum) : estimateMaxHRTraditional(ageNum)
  }, [mode, isAgeBased, ageNum])

  const missingInput = isAgeBased
    ? ageStr.trim() === ''
    : mode === 'karvonen'
      ? maxHRStr.trim() === '' || restingHRStr.trim() === ''
      : maxHRStr.trim() === ''

  return (
    <div className="mx-auto max-w-lg px-4 py-8 md:px-8">
      <PageHeader
        title="Heart Rate Zones"
        backHref="/calculators"
        subtitle="Guidance — not precise physiological thresholds"
      />

      <div className="mt-6 space-y-4">

        {/* Method selector */}
        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
          <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
            Calculation method
          </p>
          <div className="grid grid-cols-2 gap-2">
            {MODE_OPTIONS.map(({ mode: m, label, description }) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={cn(
                  'rounded-xl border px-3 py-2.5 text-left transition-all',
                  mode === m
                    ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/10'
                    : 'border-zinc-200 dark:border-zinc-700 hover:border-zinc-300'
                )}
              >
                <p className={cn(
                  'text-xs font-semibold leading-tight',
                  mode === m ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-700 dark:text-zinc-300'
                )}>
                  {label}
                </p>
                <p className="text-[10px] text-zinc-400 mt-0.5 leading-tight">{description}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Age input (Tanaka / Traditional) */}
        {isAgeBased && (
          <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
            <label className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide block">
              Age (years)
            </label>
            <input
              type="number"
              inputMode="numeric"
              value={ageStr}
              onChange={e => setAgeStr(e.target.value)}
              placeholder="30"
              min={10}
              max={100}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-4 py-3 text-lg font-bold text-center text-zinc-900 dark:text-white placeholder:text-zinc-300 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
            />
            {estimatedPreview != null && (
              <p className="text-xs text-zinc-400">
                Estimated max HR: <strong className="text-zinc-500">{estimatedPreview} bpm</strong>
                {' '}({mode === 'tanaka' ? 'Tanaka, 2001' : 'traditional 220 − age'}). Zones are a percentage of this estimate. This is a population average — your individual max HR may differ significantly.
              </p>
            )}
          </div>
        )}

        {/* Max HR / Karvonen inputs */}
        {!isAgeBased && (
          <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-4">
            <div>
              <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide mb-1.5">
                Maximum heart rate (bpm)
              </p>
              <input
                type="number"
                inputMode="numeric"
                value={maxHRStr}
                onChange={e => setMaxHRStr(e.target.value)}
                placeholder="190"
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-4 py-3 text-lg font-bold text-center text-zinc-900 dark:text-white placeholder:text-zinc-300 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
              />
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                Use a value from a supervised test or structured field protocol.
                Peak HR recorded by a wearable may not represent your true maximum.
                Do not attempt to test your maximum heart rate without qualified supervision.
              </p>
            </div>

            {mode === 'karvonen' && (
              <div>
                <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide mb-1.5">
                  Resting heart rate (bpm)
                </p>
                <input
                  type="number"
                  inputMode="numeric"
                  value={restingHRStr}
                  onChange={e => setRestingHRStr(e.target.value)}
                  placeholder="60"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-4 py-3 text-lg font-bold text-center text-zinc-900 dark:text-white placeholder:text-zinc-300 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                />
                <p className="text-xs text-zinc-400 mt-1.5">
                  Measure resting HR after several minutes of quiet rest, ideally in the morning before getting up.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Results */}
      <div className="mt-6 space-y-4">

        {/* Prompt */}
        {missingInput && (
          <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-5 py-4 text-center">
            <p className="text-sm text-zinc-400">
              {isAgeBased
                ? 'Enter your age above to see your zones.'
                : mode === 'karvonen'
                  ? 'Enter your max HR and resting HR above to see your zones.'
                  : 'Enter your max HR above to see your zones.'}
            </p>
          </div>
        )}

        {/* Validation error */}
        {result != null && !result.ok && (
          <div className="rounded-2xl border border-red-200 dark:border-red-800/40 bg-red-50 dark:bg-red-900/10 px-5 py-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="size-5 text-red-500 shrink-0 mt-0.5" />
              <p className="text-sm text-red-700 dark:text-red-400">{result.message}</p>
            </div>
          </div>
        )}

        {/* Zones */}
        {result?.ok && (
          <>
            {/* Summary */}
            <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
              <div className="flex items-center justify-between mb-3">
                <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                  Training zones
                </p>
                <span className="text-[10px] font-medium text-zinc-400 bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 rounded-full">
                  {METHOD_LABELS[result.method]}
                </span>
              </div>

              <div className="flex items-center gap-3 mb-3">
                <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800 px-4 py-2.5 flex-1 text-center">
                  <p className="text-[10px] text-zinc-400">
                    {result.method === 'age_estimated' || result.method === 'age_estimated_traditional'
                      ? 'Est. max HR'
                      : 'Max HR'}
                  </p>
                  <p className="text-2xl font-black text-zinc-900 dark:text-white">{result.maxHR}</p>
                  <p className="text-[10px] text-zinc-400">bpm</p>
                </div>
                {result.restingHR != null && (
                  <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800 px-4 py-2.5 flex-1 text-center">
                    <p className="text-[10px] text-zinc-400">Resting HR</p>
                    <p className="text-2xl font-black text-zinc-900 dark:text-white">{result.restingHR}</p>
                    <p className="text-[10px] text-zinc-400">bpm</p>
                  </div>
                )}
                {result.restingHR != null && (
                  <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800 px-4 py-2.5 flex-1 text-center">
                    <p className="text-[10px] text-zinc-400">HR Reserve</p>
                    <p className="text-2xl font-black text-zinc-900 dark:text-white">
                      {result.maxHR - result.restingHR}
                    </p>
                    <p className="text-[10px] text-zinc-400">bpm</p>
                  </div>
                )}
              </div>

              {/* Horizontal zone color bar */}
              <div
                className="flex gap-0.5 rounded-lg overflow-hidden mb-3"
                role="img"
                aria-label="Heart rate zone chart"
              >
                {result.zones.map(zone => (
                  <div
                    key={zone.zone}
                    className={cn('flex-1 h-2.5', zone.color)}
                    title={`${zone.name}: ${zone.minBpm}–${zone.maxBpm} bpm`}
                  />
                ))}
              </div>

              <div className="space-y-2">
                {result.zones.map((zone, i) => (
                  <div
                    key={zone.zone}
                    className="flex items-center gap-3 rounded-xl border border-zinc-100 dark:border-zinc-800 px-3 py-2.5"
                  >
                    <div className={cn('w-1 self-stretch rounded-full shrink-0', zone.color)} />
                    <div className="flex-1 min-w-0">
                      <p className={cn('text-xs font-semibold leading-tight', ZONE_TEXT_COLORS[i])}>
                        {zone.name}
                      </p>
                      <p className="text-[11px] text-zinc-400 leading-tight mt-0.5">
                        {zone.purpose}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-black text-zinc-900 dark:text-white tabular-nums">
                        {zone.minBpm}–{zone.maxBpm}
                      </p>
                      <p className="text-[10px] text-zinc-400">bpm</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Age-estimated note */}
            {(result.method === 'age_estimated' || result.method === 'age_estimated_traditional') && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-sky-100 dark:border-sky-900/30 bg-sky-50 dark:bg-sky-900/10 px-4 py-3">
                <Info className="size-4 text-sky-500 shrink-0 mt-0.5" />
                <p className="text-xs text-sky-700 dark:text-sky-400 leading-relaxed">
                  Zones are based on an estimated max HR ({result.method === 'age_estimated' ? 'Tanaka, 2001' : '220 − age formula'}). Estimated max HR is a population average — individual values can differ by ±10–20 bpm or more. For more accurate zones, switch to Measured max or Karvonen and enter a value from a structured test.
                </p>
              </div>
            )}

            {/* Safety disclaimer */}
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-100 dark:border-amber-900/30 bg-amber-50 dark:bg-amber-900/10 px-4 py-3">
              <AlertCircle className="size-4 text-amber-500 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-700 dark:text-amber-400 leading-relaxed">
                Zone boundaries are guidance only — not precise physiological thresholds. Individual response varies by fitness level, genetics, and health status. Some medications, including beta-blockers, significantly lower heart rate response; if you take any cardiovascular medications, consult your doctor before using heart rate targets. Not medical advice.
              </p>
            </div>

            <CalculatorSources sources={[
              { label: 'Tanaka H et al. (2001) — age-predicted max HR formula (AHA Journals)', href: 'https://www.ahajournals.org/doi/10.1161/01.cir.103.6.820' },
              { label: 'Karvonen method — target heart rate zones (American Heart Association)', href: 'https://www.heart.org/en/healthy-living/fitness/fitness-basics/target-heart-rates' },
            ]} />
          </>
        )}
      </div>
    </div>
  )
}
