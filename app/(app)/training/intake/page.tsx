'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, ChevronRight, ChevronLeft, Loader2, CheckCircle2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useWeightUnit } from '@/lib/hooks/use-weight-unit'
import { useBodyUnit } from '@/lib/hooks/use-body-unit'
import { resolveFieldForSave, lbToKg, inToCm, kgToLb, cmToIn } from '@/lib/units'

const GOAL_OPTIONS = ['Build muscle', 'Lose fat', 'Improve endurance', 'Increase strength', 'Better mobility', 'General fitness']
const EXPERIENCE_OPTIONS = [
  { value: 'none',         label: 'None — just getting started' },
  { value: 'beginner',     label: 'Beginner — less than 1 year' },
  { value: 'intermediate', label: 'Intermediate — 1–3 years' },
  { value: 'advanced',     label: 'Advanced — 3+ years' },
]
const EQUIPMENT_OPTIONS = ['Barbell & plates', 'Dumbbells', 'Resistance bands', 'Pull-up bar', 'Cables / machines', 'Cardio machines', 'Bodyweight only']
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

interface IntakeState {
  intro:              string
  goals:              string[]
  trainingExperience: string
  equipment:          string[]
  availableDays:      number[]
  movementsToAvoid:   string
  startingWeight:     string
  measurements:       { chest: string; waist: string; hips: string }
}

interface OriginalKgCm {
  weight: number | null
  chest:  number | null
  waist:  number | null
  hips:   number | null
}

type MeasurementField = 'chest' | 'waist' | 'hips'

const EMPTY: IntakeState = {
  intro: '', goals: [], trainingExperience: '', equipment: [],
  availableDays: [], movementsToAvoid: '', startingWeight: '',
  measurements: { chest: '', waist: '', hips: '' },
}

type ApiIntake = Partial<{
  intro: string | null
  goals: string[]
  trainingExperience: string | null
  equipment: string[]
  availableDays: number[]
  movementsToAvoid: string | null
  startingWeightKg: number | string | null
  measurements: Record<string, number> | null
  submittedAt: string | null
}>

export default function IntakePage() {
  const router = useRouter()
  const { unit: wUnit, setUnit: setWUnit, fromInput: wFromInput } = useWeightUnit()
  const { unit: bUnit, setUnit: setBUnit, fromInput: bFromInput } = useBodyUnit()

  const [form, setForm]               = useState<IntakeState>(EMPTY)
  const [screen, setScreen]           = useState<'edit' | 'review'>('edit')
  const [trainerName, setTrainerName] = useState<string | null>(null)
  const [lastSubmitted, setLastSubmitted] = useState<string | null>(null)
  const [loading, setLoading]         = useState(true)
  const [submitting, setSubmitting]   = useState(false)
  const [submitted, setSubmitted]     = useState(false)
  const [saveError, setSaveError]     = useState<string | null>(null)
  const [dirtyFields, setDirtyFields] = useState<Set<string>>(new Set())

  // Original SI values from API — never mutated after load
  const originalKgCm = useRef<OriginalKgCm>({ weight: null, chest: null, waist: null, hips: null })

  // Unit system derived from weight unit (both hooks stay in sync)
  const isUS = wUnit === 'lbs'

  // isUSRef: always-current unit flag for the async fetch callback (avoids stale closure)
  const isUSRef = useRef(isUS)
  useEffect(() => { isUSRef.current = isUS }, [isUS])

  // workingKgCm tracks the SI value for all measurement fields (updated on every onChange)
  const workingKgCm = useRef<OriginalKgCm>({ weight: null, chest: null, waist: null, hips: null })

  const markDirty = (field: string) => {
    setDirtyFields(prev => new Set([...prev, field]))
  }

  useEffect(() => {
    fetch('/api/training/intake')
      .then(r => r.json())
      .then((d: { intake: ApiIntake | null; trainerName: string | null }) => {
        setTrainerName(d.trainerName)
        if (d.intake) {
          const weightKg = d.intake.startingWeightKg != null ? Number(d.intake.startingWeightKg) : null
          const chestCm  = d.intake.measurements?.['chest']  ?? null
          const waistCm  = d.intake.measurements?.['waist']  ?? null
          const hipsCm   = d.intake.measurements?.['hips']   ?? null

          originalKgCm.current = { weight: weightKg, chest: chestCm, waist: waistCm, hips: hipsCm }
          workingKgCm.current  = { ...originalKgCm.current }
          if (d.intake.submittedAt) setLastSubmitted(d.intake.submittedAt.slice(0, 10))

          const us = isUSRef.current
          setForm({
            intro:              d.intake.intro ?? '',
            goals:              d.intake.goals ?? [],
            trainingExperience: d.intake.trainingExperience ?? '',
            equipment:          d.intake.equipment ?? [],
            availableDays:      d.intake.availableDays ?? [],
            movementsToAvoid:   d.intake.movementsToAvoid ?? '',
            startingWeight:     weightKg != null ? (us ? String(kgToLb(weightKg)) : String(weightKg)) : '',
            measurements: {
              chest: chestCm != null ? (us ? String(cmToIn(chestCm)) : String(chestCm)) : '',
              waist: waistCm != null ? (us ? String(cmToIn(waistCm)) : String(waistCm)) : '',
              hips:  hipsCm  != null ? (us ? String(cmToIn(hipsCm))  : String(hipsCm))  : '',
            },
          })
        }
      })
      .finally(() => setLoading(false))
  }, []) // run exactly once on mount

  const handleUnitSwitch = (us: boolean) => {
    // Flush current display values → working SI using current unit
    if (form.startingWeight) {
      const n = parseFloat(form.startingWeight)
      if (!isNaN(n) && n > 0) workingKgCm.current.weight = isUS ? lbToKg(n) : n
    }
    for (const field of ['chest', 'waist', 'hips'] as const) {
      const v = form.measurements[field]
      if (v) {
        const n = parseFloat(v)
        if (!isNaN(n) && n > 0) workingKgCm.current[field] = isUS ? inToCm(n) : n
      }
    }
    // Re-derive display in new unit
    setForm(prev => ({
      ...prev,
      startingWeight: workingKgCm.current.weight != null
        ? (us ? String(kgToLb(workingKgCm.current.weight)) : String(workingKgCm.current.weight))
        : '',
      measurements: {
        chest: workingKgCm.current.chest != null
          ? (us ? String(cmToIn(workingKgCm.current.chest)) : String(workingKgCm.current.chest))
          : '',
        waist: workingKgCm.current.waist != null
          ? (us ? String(cmToIn(workingKgCm.current.waist)) : String(workingKgCm.current.waist))
          : '',
        hips: workingKgCm.current.hips != null
          ? (us ? String(cmToIn(workingKgCm.current.hips)) : String(workingKgCm.current.hips))
          : '',
      },
    }))
    setWUnit(us ? 'lbs' : 'kg')
    setBUnit(us ? 'in' : 'cm')
  }

  const toggle = (key: 'goals' | 'equipment', val: string) => {
    setSaveError(null)
    setForm(prev => ({
      ...prev,
      [key]: prev[key].includes(val) ? prev[key].filter(v => v !== val) : [...prev[key], val],
    }))
  }

  const toggleDay = (d: number) => {
    setForm(prev => ({
      ...prev,
      availableDays: prev.availableDays.includes(d)
        ? prev.availableDays.filter(x => x !== d)
        : [...prev.availableDays, d].sort((a, b) => a - b),
    }))
  }

  const handleWeightChange = (val: string) => {
    setSaveError(null)
    markDirty('weight')
    // Keep workingKgCm in sync
    const kg = wFromInput(val)
    workingKgCm.current.weight = kg ?? null
    setForm(p => ({ ...p, startingWeight: val }))
  }

  const handleMeasurementChange = (field: MeasurementField, val: string) => {
    setSaveError(null)
    markDirty(field)
    const cm = bFromInput(val)
    workingKgCm.current[field] = cm ?? null
    setForm(p => ({ ...p, measurements: { ...p.measurements, [field]: val } }))
  }

  const handleSubmit = async () => {
    setSubmitting(true)
    setSaveError(null)

    const weightConvertFn = isUS ? lbToKg : (v: number) => v
    const lengthConvertFn = isUS ? inToCm : (v: number) => v

    const weightKg = resolveFieldForSave({
      original:     originalKgCm.current.weight,
      displayValue: form.startingWeight,
      isDirty:      dirtyFields.has('weight'),
      unitSystem:   isUS ? 'us' : 'metric',
      convertFn:    weightConvertFn,
    })
    const chestCm = resolveFieldForSave({
      original:     originalKgCm.current.chest,
      displayValue: form.measurements.chest,
      isDirty:      dirtyFields.has('chest'),
      unitSystem:   isUS ? 'us' : 'metric',
      convertFn:    lengthConvertFn,
    })
    const waistCm = resolveFieldForSave({
      original:     originalKgCm.current.waist,
      displayValue: form.measurements.waist,
      isDirty:      dirtyFields.has('waist'),
      unitSystem:   isUS ? 'us' : 'metric',
      convertFn:    lengthConvertFn,
    })
    const hipsCm = resolveFieldForSave({
      original:     originalKgCm.current.hips,
      displayValue: form.measurements.hips,
      isDirty:      dirtyFields.has('hips'),
      unitSystem:   isUS ? 'us' : 'metric',
      convertFn:    lengthConvertFn,
    })

    const measurements: Record<string, number> = {}
    if (chestCm != null) measurements['chest'] = chestCm
    if (waistCm != null) measurements['waist'] = waistCm
    if (hipsCm  != null) measurements['hips']  = hipsCm

    const response = await fetch('/api/training/intake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intro:              form.intro.trim() || undefined,
        goals:              form.goals,
        trainingExperience: form.trainingExperience || undefined,
        equipment:          form.equipment,
        availableDays:      form.availableDays,
        movementsToAvoid:   form.movementsToAvoid.trim() || undefined,
        startingWeightKg:   weightKg ?? null,
        measurements:       Object.keys(measurements).length ? measurements : null,
        submit:             true,
      }),
    })

    setSubmitting(false)
    if (!response.ok) {
      setSaveError('Failed to save. Please try again.')
      return
    }
    setSubmitted(true)
    setTimeout(() => router.push('/training'), 1500)
  }

  if (loading) return (
    <div className="flex justify-center py-20">
      <Loader2 className="size-6 animate-spin text-zinc-400" />
    </div>
  )

  if (submitted) return (
    <div className="mx-auto max-w-2xl px-4 py-20 text-center">
      <CheckCircle2 className="size-12 text-emerald-500 mx-auto mb-4" />
      <p className="font-bold text-zinc-900 dark:text-white text-lg">Intake submitted!</p>
      <p className="text-sm text-zinc-400 mt-1">Your trainer can now view your preferences.</p>
    </div>
  )

  const weightLabel       = `Weight (${wUnit})`
  const weightPlaceholder = wUnit === 'lbs' ? 'e.g. 180' : 'e.g. 82'
  const lengthLabel       = bUnit === 'in' ? 'in' : 'cm'

  if (screen === 'review') {
    const expLabel = EXPERIENCE_OPTIONS.find(e => e.value === form.trainingExperience)?.label
    const fmtMeasurements = [form.measurements.chest, form.measurements.waist, form.measurements.hips]
      .map(v => v ? `${v} ${lengthLabel}` : '—').join(' / ')

    return (
      <div className="mx-auto max-w-2xl px-4 py-6 md:px-8 pb-32">
        <div className="flex items-center gap-3 mb-6">
          <button
            onClick={() => { setScreen('edit'); setSaveError(null) }}
            className="flex size-8 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800"
          >
            <ChevronLeft className="size-4 text-zinc-600 dark:text-zinc-400" />
          </button>
          <h1 className="text-lg font-bold text-zinc-900 dark:text-white">Review your intake</h1>
        </div>

        {trainerName && (
          <div className="mb-5 rounded-2xl border border-emerald-200 dark:border-emerald-800/40 bg-emerald-50 dark:bg-emerald-900/10 px-4 py-3">
            <p className="text-sm text-emerald-700 dark:text-emerald-400">
              This will be shared with <strong>{trainerName}</strong>. Only your connected trainer can see it.
            </p>
          </div>
        )}

        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 divide-y divide-zinc-100 dark:divide-zinc-800 mb-6">
          {([
            ['About you',           form.intro || '—'],
            ['Goals',               form.goals.length ? form.goals.join(', ') : '—'],
            ['Experience',          expLabel ?? '—'],
            ['Equipment',           form.equipment.length ? form.equipment.join(', ') : '—'],
            ['Training days',       form.availableDays.length ? form.availableDays.map(d => DAY_LABELS[d]).join(', ') : '—'],
            ['Avoid',               form.movementsToAvoid || '—'],
            ['Starting weight',     form.startingWeight ? `${form.startingWeight} ${wUnit}` : '—'],
            ['Chest / Waist / Hips', fmtMeasurements],
          ] as [string, string][]).map(([label, val]) => (
            <div key={label} className="flex gap-4 px-4 py-3">
              <span className="text-xs font-semibold text-zinc-400 w-32 shrink-0 pt-0.5">{label}</span>
              <span className="text-sm text-zinc-700 dark:text-zinc-300">{val}</span>
            </div>
          ))}
        </div>

        <div className="fixed bottom-0 left-0 right-0 md:left-64 bg-white dark:bg-zinc-950 border-t border-zinc-200 dark:border-zinc-800 px-4 py-4 flex flex-col gap-2">
          {saveError && (
            <p className="text-xs text-red-500 text-center">{saveError}</p>
          )}
          <div className="flex gap-3">
            <button
              onClick={() => { setScreen('edit'); setSaveError(null) }}
              className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 py-3 text-sm font-semibold text-zinc-600 dark:text-zinc-400"
            >
              Edit
            </button>
            <button
              onClick={() => void handleSubmit()}
              disabled={submitting}
              className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-emerald-600 text-white py-3 text-sm font-bold hover:bg-emerald-700 disabled:opacity-40"
            >
              {submitting && <Loader2 className="size-4 animate-spin" />}
              Submit to trainer
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 md:px-8 pb-32">
      <div className="flex items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/training"
            className="flex size-8 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors shrink-0"
          >
            <ArrowLeft className="size-4 text-zinc-600 dark:text-zinc-400" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-zinc-900 dark:text-white">Training intake</h1>
            {lastSubmitted
              ? <p className="text-xs text-zinc-400">Last submitted {lastSubmitted}</p>
              : <p className="text-xs text-zinc-400">Help your trainer understand your background and goals</p>
            }
          </div>
        </div>

        {/* Unit toggle */}
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="text-xs text-zinc-400">Units:</span>
          <div className="flex rounded-lg border border-zinc-200 dark:border-zinc-700 overflow-hidden text-xs font-semibold">
            {([['U.S.', true], ['Metric', false]] as [string, boolean][]).map(([label, us]) => (
              <button
                key={label}
                onClick={() => handleUnitSwitch(us)}
                className={cn(
                  'px-2.5 py-1.5 transition-colors',
                  isUS === us
                    ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                    : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-5">
        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
          <label className="block text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-2">About you</label>
          <textarea
            value={form.intro}
            onChange={e => { setSaveError(null); setForm(p => ({ ...p, intro: e.target.value })) }}
            placeholder="A brief intro for your trainer — lifestyle, job, typical schedule…"
            rows={3}
            className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2.5 text-sm text-zinc-900 dark:text-white focus:outline-none resize-none"
          />
        </div>

        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
          <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-3">Goals</p>
          <div className="flex flex-wrap gap-2">
            {GOAL_OPTIONS.map(g => (
              <button
                key={g}
                onClick={() => toggle('goals', g)}
                className={cn(
                  'rounded-full px-3 py-1.5 text-xs font-medium border transition-colors',
                  form.goals.includes(g)
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:border-emerald-400',
                )}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
          <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-3">Training experience</p>
          <div className="space-y-2">
            {EXPERIENCE_OPTIONS.map(o => (
              <button
                key={o.value}
                onClick={() => setForm(p => ({ ...p, trainingExperience: o.value }))}
                className={cn(
                  'w-full text-left rounded-xl border px-4 py-2.5 text-sm transition-colors',
                  form.trainingExperience === o.value
                    ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 font-medium'
                    : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300',
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
          <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-3">Available equipment</p>
          <div className="flex flex-wrap gap-2">
            {EQUIPMENT_OPTIONS.map(e => (
              <button
                key={e}
                onClick={() => toggle('equipment', e)}
                className={cn(
                  'rounded-full px-3 py-1.5 text-xs font-medium border transition-colors',
                  form.equipment.includes(e)
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:border-emerald-400',
                )}
              >
                {e}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
          <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-3">Days you can train</p>
          <div className="flex gap-2 justify-between">
            {DAY_LABELS.map((label, i) => (
              <button
                key={i}
                onClick={() => toggleDay(i)}
                className={cn(
                  'flex-1 rounded-xl py-2 text-xs font-semibold transition-colors',
                  form.availableDays.includes(i)
                    ? 'bg-emerald-600 text-white'
                    : 'border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:border-emerald-400',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
          <label className="block text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-2">Movements to avoid</label>
          <textarea
            value={form.movementsToAvoid}
            onChange={e => { setSaveError(null); setForm(p => ({ ...p, movementsToAvoid: e.target.value })) }}
            placeholder="Injuries, discomfort, or movements you'd rather skip…"
            rows={2}
            className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2.5 text-sm text-zinc-900 dark:text-white focus:outline-none resize-none"
          />
        </div>

        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
          <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-1">
            Starting measurements{' '}
            <span className="font-normal text-zinc-400">(optional)</span>
          </p>
          <p className="text-xs text-zinc-400 mb-3">
            {isUS ? 'Weight in lb, body measurements in in' : 'Weight in kg, body measurements in cm'}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-zinc-400 block mb-1">{weightLabel}</label>
              <input
                type="number"
                placeholder={weightPlaceholder}
                value={form.startingWeight}
                onChange={e => handleWeightChange(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-white focus:outline-none"
              />
            </div>
            {(['chest', 'waist', 'hips'] as const).map(m => (
              <div key={m}>
                <label className="text-xs text-zinc-400 block mb-1 capitalize">{m} ({lengthLabel})</label>
                <input
                  type="number"
                  placeholder={lengthLabel}
                  value={form.measurements[m]}
                  onChange={e => handleMeasurementChange(m, e.target.value)}
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-white focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 md:left-64 bg-white dark:bg-zinc-950 border-t border-zinc-200 dark:border-zinc-800 px-4 py-4 flex gap-3">
        <Link
          href="/training"
          className="flex-1 text-center rounded-xl border border-zinc-200 dark:border-zinc-700 py-3 text-sm font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800"
        >
          Save & finish later
        </Link>
        <button
          onClick={() => setScreen('review')}
          className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 py-3 text-sm font-bold hover:opacity-90"
        >
          Review & Submit <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  )
}
