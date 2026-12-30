'use client'

import { useState, useMemo, useEffect, useRef, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { AlertCircle, Lock, LockOpen, Loader2, RotateCcw } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { cn } from '@/lib/utils'
import {
  macrosFromSplit,
  calcCaloriesFromGrams,
  macroCalorieContributions,
  redistributeMacros,
  rebalanceMacrosForNewCalories,
  applyPresetRespectingLocks,
  MACRO_SPLITS,
  KCAL_PER_PROTEIN,
  KCAL_PER_CARB,
  KCAL_PER_FAT,
  type MacroGoal,
  type MacroGrams,
  type MacroLockState,
  type MacroField,
} from '@/lib/calculators/macros'
import { CalculatorSources } from '@/components/calculators/calculator-sources'

type Mode = 'A' | 'B'

// Neutral arithmetic labels for in-app presets — no goal prescription.
const PRESET_LABELS: Record<MacroGoal, string> = {
  weight_loss: 'High protein',
  maintenance: 'Balanced',
  muscle_gain: 'Protein + carb',
  endurance:   'High carb',
}

const MACRO_GOALS: MacroGoal[] = ['weight_loss', 'maintenance', 'muscle_gain', 'endurance']

const MACRO_ACCENT: Record<MacroField, string> = {
  protein: '#3b82f6',
  carb:    '#10b981',
  fat:     '#f59e0b',
}

function MacroBar({
  proteinKcal, carbKcal, fatKcal, totalKcal,
}: { proteinKcal: number; carbKcal: number; fatKcal: number; totalKcal: number }) {
  if (totalKcal <= 0) {
    return <div className="h-3 rounded-full bg-zinc-100 dark:bg-zinc-800" />
  }
  const pP = (proteinKcal / totalKcal) * 100
  const pC = (carbKcal    / totalKcal) * 100
  const pF = (fatKcal     / totalKcal) * 100
  return (
    <div className="h-3 rounded-full overflow-hidden flex">
      <div className="bg-blue-500 transition-all duration-150" style={{ width: `${pP}%` }} />
      <div className="bg-emerald-500 transition-all duration-150" style={{ width: `${pC}%` }} />
      <div className="bg-amber-500 transition-all duration-150" style={{ width: `${pF}%` }} />
    </div>
  )
}

function MacroRow({
  field, label, grams, locked, kcal, totalKcal, maxG, calories, onToggleLock, onChange,
}: {
  field:        MacroField
  label:        string
  grams:        number
  locked:       boolean
  kcal:         number
  totalKcal:    number
  maxG:         number
  calories:     number
  onToggleLock: () => void
  onChange:     (g: number) => void
}) {
  const pct = totalKcal > 0 ? Math.round(kcal / totalKcal * 100) : 0
  const accent = MACRO_ACCENT[field]

  // Local string state for the percentage input so the user can type freely.
  const [pctStr, setPctStr] = useState(String(pct))
  const isFocusedRef = useRef(false)

  // Keep pctStr in sync with computed pct when the input is not focused.
  useEffect(() => {
    if (!isFocusedRef.current) {
      setPctStr(String(pct))
    }
  }, [pct])

  function commitPct() {
    isFocusedRef.current = false
    const trimmed = pctStr.trim()
    if (trimmed === '') { setPctStr(String(pct)); return }
    const pctVal = Number(trimmed)
    if (!Number.isInteger(pctVal) || pctVal < 0 || pctVal > 100) {
      setPctStr(String(pct))
      return
    }
    const kcalPerG = field === 'fat' ? KCAL_PER_FAT : (field === 'carb' ? KCAL_PER_CARB : KCAL_PER_PROTEIN)
    const newGrams = Math.max(0, Math.round(calories * pctVal / 100 / kcalPerG))
    onChange(newGrams)
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleLock}
          title={locked ? `Unlock ${label}` : `Lock ${label}`}
          className={cn(
            'flex items-center justify-center size-7 rounded-lg border transition-colors shrink-0',
            locked
              ? 'border-zinc-400 dark:border-zinc-500 bg-zinc-100 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300'
              : 'border-zinc-200 dark:border-zinc-700 text-zinc-300 dark:text-zinc-600 hover:border-zinc-300 dark:hover:border-zinc-600'
          )}
        >
          {locked ? <Lock className="size-3" /> : <LockOpen className="size-3" />}
        </button>
        <span className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 flex-1">{label}</span>
        <span className="text-xs text-zinc-400 tabular-nums">{kcal} kcal</span>
        {/* Percentage input */}
        <div className="flex items-center gap-1 shrink-0">
          <input
            type="number"
            value={pctStr}
            disabled={locked}
            onChange={e => setPctStr(e.target.value)}
            onFocus={() => { isFocusedRef.current = true }}
            onBlur={commitPct}
            min={0}
            max={100}
            className="w-12 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-1.5 py-1 text-sm font-bold text-center text-zinc-900 dark:text-white focus:outline-none focus:border-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed"
          />
          <span className="text-xs text-zinc-400">%</span>
        </div>
        {/* Grams input */}
        <div className="flex items-center gap-1 shrink-0">
          <input
            type="number"
            value={grams}
            disabled={locked}
            onChange={e => {
              const str = e.target.value
              if (str === '') return
              const v = Number(str)
              if (Number.isInteger(v) && v >= 0) onChange(v)
            }}
            min={0}
            max={maxG}
            className="w-16 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1 text-sm font-bold text-center text-zinc-900 dark:text-white focus:outline-none focus:border-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed"
          />
          <span className="text-xs text-zinc-400">g</span>
        </div>
      </div>
      <input
        type="range"
        min={0}
        max={maxG}
        step={1}
        value={grams}
        disabled={locked}
        onChange={e => onChange(Number(e.target.value))}
        style={{ accentColor: accent }}
        className="w-full h-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      />
    </div>
  )
}

function MacrosContent() {
  const searchParams = useSearchParams()

  const [mode, setMode] = useState<Mode>('A')

  // ── Mode A state ──────────────────────────────────────────────────────────
  const [caloriesStr, setCaloriesStr] = useState(searchParams.get('calories') ?? '')
  const [macros, setMacros] = useState<MacroGrams>({ proteinG: 0, carbG: 0, fatG: 0 })
  const [locked, setLocked] = useState<MacroLockState>({ protein: false, carb: false, fat: false })
  const [preset, setPreset] = useState<MacroGoal>('maintenance')
  const [rejectMsg, setRejectMsg] = useState<string | null>(null)
  const [calRebalanceMsg, setCalRebalanceMsg] = useState<string | null>(null)
  const [bSwitchError, setBSwitchError] = useState<string | null>(null)
  const initializedRef = useRef(false)
  const prevCaloriesNumRef = useRef<number | null>(null)
  const lockedRef = useRef(locked)
  useEffect(() => { lockedRef.current = locked }, [locked])
  const macrosRef = useRef(macros)
  useEffect(() => { macrosRef.current = macros }, [macros])

  // ── Mode B state ──────────────────────────────────────────────────────────
  const [bProteinStr, setBProteinStr] = useState('')
  const [bCarbStr,    setBCarbStr]    = useState('')
  const [bFatStr,     setBFatStr]     = useState('')
  const [bLocked, setBLocked] = useState<MacroLockState>({ protein: false, carb: false, fat: false })

  // Update calorie input when URL param changes (e.g. from TDEE page).
  useEffect(() => {
    const fromUrl = searchParams.get('calories')
    if (fromUrl) {
      setCaloriesStr(fromUrl)
    }
  }, [searchParams])

  // ── Mode A derived ────────────────────────────────────────────────────────
  const caloriesNum = useMemo(() => {
    if (caloriesStr.trim() === '') return null
    const n = Number(caloriesStr)
    return Number.isInteger(n) && n >= 400 && n <= 15000 ? n : null
  }, [caloriesStr])

  const calValid = caloriesNum != null
  const calTooLow  = caloriesStr !== '' && (!caloriesNum || caloriesNum < 400)
  const calTooHigh = caloriesStr !== '' && caloriesNum != null && caloriesNum > 15000

  // Initialize macros on first valid calorie; rebalance on subsequent changes.
  useEffect(() => {
    if (caloriesNum == null) return

    if (!initializedRef.current) {
      initializedRef.current = true
      prevCaloriesNumRef.current = caloriesNum
      const s = MACRO_SPLITS[preset]
      const r = macrosFromSplit(caloriesNum, s.proteinPct, s.fatPct, s.carbPct)
      if (r.ok) {
        setMacros({ proteinG: r.targets.proteinG, carbG: r.targets.carbohydrateG, fatG: r.targets.fatG })
      }
      return
    }

    if (caloriesNum !== prevCaloriesNumRef.current) {
      prevCaloriesNumRef.current = caloriesNum
      const { macros: newMacros, unchanged } = rebalanceMacrosForNewCalories(caloriesNum, macrosRef.current, lockedRef.current)
      setMacros(newMacros)
      const lk = lockedRef.current
      const allLocked = lk.protein && lk.carb && lk.fat
      if (unchanged && !allLocked) {
        setCalRebalanceMsg('Calorie target changed but macros could not be rebalanced — a macro would have been zeroed. Adjust macros manually.')
      } else {
        setCalRebalanceMsg(null)
      }
    }
  // preset omitted — init uses whatever preset is active at first valid calorie
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caloriesNum])

  const contributions = useMemo(
    () => macroCalorieContributions(macros.proteinG, macros.carbG, macros.fatG),
    [macros],
  )

  // Calorie delta: positive = macros over target, negative = macros under target.
  const calorieDelta = caloriesNum != null ? contributions.totalKcal - caloriesNum : 0
  const overflow  = caloriesNum != null && calorieDelta >  50
  const underfill = caloriesNum != null && calorieDelta < -50

  const allMacrosLocked = locked.protein && locked.carb && locked.fat

  // True when all macros are locked and their implied kcal differs from the calorie target by > 50.
  const allLockedCalMismatch = useMemo(() => {
    if (!caloriesNum || !allMacrosLocked) return false
    return Math.abs(contributions.totalKcal - caloriesNum) > 50
  }, [caloriesNum, allMacrosLocked, contributions.totalKcal])

  // True when locked macros alone exceed the current calorie target.
  const lockedMacrosExceedCalories = useMemo(() => {
    if (!caloriesNum) return false
    const lockedKcal =
      (locked.protein ? macros.proteinG * KCAL_PER_PROTEIN : 0) +
      (locked.carb    ? macros.carbG    * KCAL_PER_CARB    : 0) +
      (locked.fat     ? macros.fatG     * KCAL_PER_FAT     : 0)
    return lockedKcal > caloriesNum
  }, [caloriesNum, locked, macros])

  const sliderMax = useMemo(() => {
    if (!caloriesNum) return { protein: 300, carb: 300, fat: 150 }
    const lockedProteinKcal = locked.protein ? macros.proteinG * KCAL_PER_PROTEIN : 0
    const lockedCarbKcal    = locked.carb    ? macros.carbG    * KCAL_PER_CARB    : 0
    const lockedFatKcal     = locked.fat     ? macros.fatG     * KCAL_PER_FAT     : 0
    return {
      protein: Math.max(macros.proteinG, Math.max(0, Math.floor((caloriesNum - lockedCarbKcal - lockedFatKcal) / KCAL_PER_PROTEIN))),
      carb:    Math.max(macros.carbG,    Math.max(0, Math.floor((caloriesNum - lockedProteinKcal - lockedFatKcal) / KCAL_PER_CARB))),
      fat:     Math.max(macros.fatG,     Math.max(0, Math.floor((caloriesNum - lockedProteinKcal - lockedCarbKcal) / KCAL_PER_FAT))),
    }
  }, [caloriesNum, locked, macros])

  function handleMacroChange(field: MacroField, newValueG: number) {
    if (!caloriesNum) return
    const result = redistributeMacros(caloriesNum, macros, locked, field, newValueG)
    if (!result.rejected) {
      setMacros(result.macros)
      setRejectMsg(null)
    } else {
      setRejectMsg('Edit not applied — value would exceed the calorie budget or zero another macro.')
    }
  }

  function toggleLock(field: keyof MacroLockState) {
    setLocked(prev => ({ ...prev, [field]: !prev[field] }))
    setRejectMsg(null)
  }

  function applyPresetToModeA(goal: MacroGoal) {
    setPreset(goal)
    if (!caloriesNum) return
    const anyLocked = locked.protein || locked.carb || locked.fat
    if (anyLocked) {
      const { macros: newMacros, rejected } = applyPresetRespectingLocks(goal, caloriesNum, macros, locked)
      setMacros(newMacros)
      if (rejected) {
        setRejectMsg('Preset not applied — locked macros leave no budget for the remaining macros, or a macro would have been zeroed.')
        return
      }
    } else {
      const s = MACRO_SPLITS[goal]
      const r = macrosFromSplit(caloriesNum, s.proteinPct, s.fatPct, s.carbPct)
      if (r.ok) {
        setMacros({ proteinG: r.targets.proteinG, carbG: r.targets.carbohydrateG, fatG: r.targets.fatG })
      }
    }
    setRejectMsg(null)
  }

  function resetModeA() {
    if (!caloriesNum) return
    setLocked({ protein: false, carb: false, fat: false })
    const s = MACRO_SPLITS[preset]
    const r = macrosFromSplit(caloriesNum, s.proteinPct, s.fatPct, s.carbPct)
    if (r.ok) {
      setMacros({ proteinG: r.targets.proteinG, carbG: r.targets.carbohydrateG, fatG: r.targets.fatG })
    }
    setRejectMsg(null)
  }

  // ── Mode B derived ────────────────────────────────────────────────────────
  const bGrams = useMemo(() => {
    const strictInt = (s: string) => {
      if (s.trim() === '') return null
      const n = Number(s)
      return Number.isInteger(n) && n >= 0 ? n : null
    }
    return {
      proteinG: strictInt(bProteinStr),
      carbG:    strictInt(bCarbStr),
      fatG:     strictInt(bFatStr),
    }
  }, [bProteinStr, bCarbStr, bFatStr])

  const bCalories = useMemo(() => {
    if (bGrams.proteinG == null || bGrams.carbG == null || bGrams.fatG == null) return null
    return calcCaloriesFromGrams(bGrams.proteinG, bGrams.carbG, bGrams.fatG)
  }, [bGrams])

  const bContributions = useMemo(() => {
    if (bGrams.proteinG == null || bGrams.carbG == null || bGrams.fatG == null) return null
    return macroCalorieContributions(bGrams.proteinG, bGrams.carbG, bGrams.fatG)
  }, [bGrams])

  // ── Mode switching — preserve values and locks across transitions ──────────
  function handleModeSwitch(newMode: Mode) {
    if (newMode === mode) return

    if (newMode === 'B' && mode === 'A' && calValid) {
      setBProteinStr(String(macros.proteinG))
      setBCarbStr(String(macros.carbG))
      setBFatStr(String(macros.fatG))
      setBLocked({ ...locked })
    } else if (newMode === 'A' && mode === 'B') {
      // Refuse the switch and show a reason when B total is invalid or out of range.
      if (bCalories == null) {
        setBSwitchError('Enter all three gram values before switching to Fixed calories.')
        return
      }
      if (bCalories < 400) {
        setBSwitchError(`Total is ${bCalories} kcal — minimum is 400 kcal. Increase your gram values first.`)
        return
      }
      if (bCalories > 15000) {
        setBSwitchError(`Total is ${bCalories.toLocaleString()} kcal — maximum is 15 000 kcal. Reduce your gram values first.`)
        return
      }
      setCaloriesStr(String(bCalories))
      if (bGrams.proteinG != null && bGrams.carbG != null && bGrams.fatG != null) {
        setMacros({ proteinG: bGrams.proteinG, carbG: bGrams.carbG, fatG: bGrams.fatG })
        initializedRef.current = true
        prevCaloriesNumRef.current = bCalories
      }
      setLocked({ ...bLocked })
    }

    setMode(newMode)
    setRejectMsg(null)
    setBSwitchError(null)
  }

  const gramInputClass =
    'w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-4 py-3 text-lg font-bold text-center text-zinc-900 dark:text-white placeholder:text-zinc-300 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500'

  const anyLocked = locked.protein || locked.carb || locked.fat

  return (
    <div className="mx-auto max-w-lg px-4 py-8 md:px-8">
      <PageHeader
        title="Macro Goals"
        backHref="/calculators"
        subtitle="Estimates based on 4/4/9 kcal per gram"
      />

      {/* Mode toggle */}
      <div className="mt-6 flex gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800" role="tablist">
        <button
          onClick={() => handleModeSwitch('A')}
          className={cn(
            'flex-1 rounded-lg py-2 text-sm font-semibold transition-all',
            mode === 'A'
              ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
              : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300'
          )}
        >
          Fixed calories
        </button>
        <button
          onClick={() => handleModeSwitch('B')}
          className={cn(
            'flex-1 rounded-lg py-2 text-sm font-semibold transition-all',
            mode === 'B'
              ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
              : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300'
          )}
        >
          Fixed grams
        </button>
      </div>

      {/* B→A switch error (shown when user tries to switch but B total is invalid) */}
      {bSwitchError && mode === 'B' && (
        <div className="mt-2 flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-900/10 border border-amber-100 dark:border-amber-800/30 px-3 py-2">
          <AlertCircle className="size-3.5 text-amber-500 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-700 dark:text-amber-400">{bSwitchError}</p>
        </div>
      )}

      {/* ── Mode A ── */}
      {mode === 'A' && (
        <div className="mt-4 space-y-4">

          {/* Calorie input */}
          <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
            <label className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide block mb-2">
              Daily calorie target (kcal)
            </label>
            <input
              type="number"
              inputMode="numeric"
              value={caloriesStr}
              onChange={e => setCaloriesStr(e.target.value)}
              placeholder="2000"
              min={400}
              max={15000}
              className={gramInputClass}
            />
            {calTooLow  && <p className="text-xs text-red-500 mt-1.5">Minimum is 400 kcal.</p>}
            {calTooHigh && <p className="text-xs text-red-500 mt-1.5">Maximum is 15 000 kcal.</p>}
            {lockedMacrosExceedCalories && (
              <p className="text-xs text-amber-600 dark:text-amber-500 mt-1.5">
                Locked macros exceed this target — unlock a macro to adjust.
              </p>
            )}
            {allLockedCalMismatch && !lockedMacrosExceedCalories && (
              <p className="text-xs text-amber-600 dark:text-amber-500 mt-1.5">
                All macros are locked — macros reflect the previous target. Unlock a macro to rebalance.
              </p>
            )}
            {calRebalanceMsg && (
              <p className="text-xs text-amber-600 dark:text-amber-500 mt-1.5">{calRebalanceMsg}</p>
            )}
          </div>

          {/* Goal presets + reset */}
          <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                Starting ratio
              </p>
              <button
                type="button"
                onClick={resetModeA}
                disabled={!calValid}
                className="flex items-center gap-1 text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 disabled:opacity-40"
              >
                <RotateCcw className="size-3" />
                Reset
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {MACRO_GOALS.map(goal => {
                const s = MACRO_SPLITS[goal]
                const active = preset === goal
                return (
                  <button
                    key={goal}
                    type="button"
                    onClick={() => applyPresetToModeA(goal)}
                    className={cn(
                      'rounded-xl border px-3 py-2.5 text-left transition-all',
                      active
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/10'
                        : 'border-zinc-200 dark:border-zinc-700 hover:border-zinc-300 dark:hover:border-zinc-600'
                    )}
                  >
                    <p className={cn(
                      'text-sm font-semibold leading-tight',
                      active ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-800 dark:text-zinc-200'
                    )}>
                      {PRESET_LABELS[goal]}
                    </p>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {s.proteinPct}P / {s.fatPct}F / {s.carbPct}C
                    </p>
                  </button>
                )
              })}
            </div>
            {anyLocked ? (
              <p className="text-xs text-zinc-400">
                Ratio applied to unlocked macros — locked values are preserved. Reset to clear all locks.
              </p>
            ) : (
              <p className="text-xs text-zinc-400">
                Starting ratios are adjustable — move sliders or lock individual macros.
              </p>
            )}
          </div>

          {/* Macro sliders */}
          {calValid && (
            <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                  Adjust macros
                </p>
                <div className="flex items-center gap-1.5">
                  <Lock className="size-3 text-zinc-400" />
                  <span className="text-xs text-zinc-400">= locked, won&apos;t redistribute</span>
                </div>
              </div>

              {rejectMsg && (
                <div className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-900/10 border border-amber-100 dark:border-amber-800/30 px-3 py-2.5">
                  <AlertCircle className="size-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-700 dark:text-amber-400">{rejectMsg}</p>
                </div>
              )}

              <MacroRow
                field="protein"
                label="Protein"
                grams={macros.proteinG}
                locked={locked.protein}
                kcal={contributions.proteinKcal}
                totalKcal={contributions.totalKcal}
                maxG={sliderMax.protein}
                calories={caloriesNum!}
                onToggleLock={() => toggleLock('protein')}
                onChange={g => handleMacroChange('protein', g)}
              />
              <MacroRow
                field="carb"
                label="Carbohydrate"
                grams={macros.carbG}
                locked={locked.carb}
                kcal={contributions.carbKcal}
                totalKcal={contributions.totalKcal}
                maxG={sliderMax.carb}
                calories={caloriesNum!}
                onToggleLock={() => toggleLock('carb')}
                onChange={g => handleMacroChange('carb', g)}
              />
              <MacroRow
                field="fat"
                label="Fat"
                grams={macros.fatG}
                locked={locked.fat}
                kcal={contributions.fatKcal}
                totalKcal={contributions.totalKcal}
                maxG={sliderMax.fat}
                calories={caloriesNum!}
                onToggleLock={() => toggleLock('fat')}
                onChange={g => handleMacroChange('fat', g)}
              />
            </div>
          )}

          {/* Results */}
          {calValid && (
            <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-4">
              <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                Calorie distribution
              </p>

              <MacroBar
                proteinKcal={contributions.proteinKcal}
                carbKcal={contributions.carbKcal}
                fatKcal={contributions.fatKcal}
                totalKcal={contributions.totalKcal}
              />

              {/* Legend */}
              <div className="flex items-center gap-4 justify-center flex-wrap">
                {[
                  { label: 'Protein', color: 'bg-blue-500' },
                  { label: 'Carbs',   color: 'bg-emerald-500' },
                  { label: 'Fat',     color: 'bg-amber-500' },
                ].map(({ label, color }) => (
                  <div key={label} className="flex items-center gap-1.5">
                    <div className={`size-2.5 rounded-full ${color}`} />
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">{label}</span>
                  </div>
                ))}
              </div>

              {/* Budget summary */}
              <div className={cn(
                'flex items-center justify-between rounded-xl px-4 py-3',
                overflow
                  ? 'bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800/40'
                  : underfill
                  ? 'bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800/30'
                  : 'bg-zinc-50 dark:bg-zinc-800'
              )}>
                <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Calorie total
                </span>
                <div className="text-right">
                  <div className="flex items-baseline gap-1">
                    <span className={cn(
                      'text-lg font-black tabular-nums',
                      overflow ? 'text-red-600 dark:text-red-400' :
                      underfill ? 'text-amber-600 dark:text-amber-400' :
                      'text-zinc-900 dark:text-white'
                    )}>
                      {contributions.totalKcal.toLocaleString()}
                    </span>
                    <span className="text-xs text-zinc-400">/ {caloriesNum!.toLocaleString()} kcal</span>
                  </div>
                  {overflow && (
                    <p className="text-xs text-red-500 mt-0.5">
                      {Math.round(calorieDelta)} kcal over target — unlock a macro to allow redistribution
                    </p>
                  )}
                  {underfill && (
                    <p className="text-xs text-amber-600 dark:text-amber-500 mt-0.5">
                      {Math.round(-calorieDelta)} kcal unused — unlock a macro to fill the budget
                    </p>
                  )}
                  {!overflow && !underfill && (
                    <p className="text-xs text-zinc-400">
                      {contributions.totalKcal <= caloriesNum!
                        ? `${caloriesNum! - contributions.totalKcal} kcal remaining`
                        : 'Within rounding tolerance'
                      }
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {!calValid && caloriesStr === '' && (
            <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-5 py-4 text-center">
              <p className="text-sm text-zinc-400">Enter a calorie target above to get started.</p>
            </div>
          )}
        </div>
      )}

      {/* ── Mode B ── */}
      {mode === 'B' && (
        <div className="mt-4 space-y-4">

          <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
            <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
              Enter grams per day
            </p>
            <p className="text-xs text-zinc-400">
              All three macros are directly editable. Calories are calculated from your entries.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {([
                { label: 'Protein', field: 'protein' as MacroField, value: bProteinStr, onChange: setBProteinStr },
                { label: 'Carbs',   field: 'carb'    as MacroField, value: bCarbStr,    onChange: setBCarbStr    },
                { label: 'Fat',     field: 'fat'      as MacroField, value: bFatStr,     onChange: setBFatStr     },
              ]).map(({ label, field, value, onChange }) => (
                <div key={label} className="flex flex-col items-center gap-1">
                  <div className="flex items-center gap-1 mb-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        const isLocking = !bLocked[field]
                        if (isLocking) {
                          const n = Number(value.trim())
                          if (value.trim() === '' || !Number.isInteger(n) || n < 0) return
                        }
                        setBLocked(prev => ({ ...prev, [field]: !prev[field] }))
                      }}
                      title={bLocked[field] ? `Unlock ${label}` : `Lock ${label}`}
                      className={cn(
                        'flex items-center justify-center size-5 rounded border transition-colors shrink-0',
                        bLocked[field]
                          ? 'border-zinc-400 dark:border-zinc-500 bg-zinc-100 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300'
                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-300 dark:text-zinc-600 hover:border-zinc-300'
                      )}
                    >
                      {bLocked[field] ? <Lock className="size-2.5" /> : <LockOpen className="size-2.5" />}
                    </button>
                    <label className="text-xs text-zinc-400 text-center">{label} (g)</label>
                  </div>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={value}
                    disabled={bLocked[field]}
                    onChange={e => { onChange(e.target.value); setBSwitchError(null) }}
                    placeholder="0"
                    min={0}
                    className={cn(gramInputClass, bLocked[field] && 'opacity-50 cursor-not-allowed')}
                  />
                </div>
              ))}
            </div>
          </div>

          {bContributions != null && bCalories != null && (
            <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-4">
              <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                Results
              </p>

              <MacroBar
                proteinKcal={bContributions.proteinKcal}
                carbKcal={bContributions.carbKcal}
                fatKcal={bContributions.fatKcal}
                totalKcal={bContributions.totalKcal}
              />

              <div className="flex items-center gap-4 justify-center flex-wrap">
                {[
                  { label: 'Protein', color: 'bg-blue-500' },
                  { label: 'Carbs',   color: 'bg-emerald-500' },
                  { label: 'Fat',     color: 'bg-amber-500' },
                ].map(({ label, color }) => (
                  <div key={label} className="flex items-center gap-1.5">
                    <div className={`size-2.5 rounded-full ${color}`} />
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">{label}</span>
                  </div>
                ))}
              </div>

              <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800 px-4 py-3 flex items-center justify-between">
                <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">Total calories</span>
                <div className="flex items-baseline gap-1">
                  <span className="text-xl font-black text-zinc-900 dark:text-white tabular-nums">
                    {bCalories.toLocaleString()}
                  </span>
                  <span className="text-xs text-zinc-400">kcal</span>
                </div>
              </div>

              {(bCalories < 1200 || bCalories > 15000) && (
                <div className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-900/10 border border-amber-100 dark:border-amber-800/30 px-3 py-2">
                  <AlertCircle className="size-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    {bCalories < 1200
                      ? 'Total is below 1 200 kcal — extremely low intakes may not meet nutritional needs. Consult a registered dietitian.'
                      : 'Total exceeds 15 000 kcal — values are outside the typical supported range.'}
                  </p>
                </div>
              )}
            </div>
          )}

          {(bProteinStr === '' && bCarbStr === '' && bFatStr === '') && (
            <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-5 py-4 text-center">
              <p className="text-sm text-zinc-400">Enter your daily gram targets above.</p>
            </div>
          )}
        </div>
      )}

      {/* Sources */}
      <div className="mt-6">
        <p className="text-xs text-zinc-400 text-center px-2 leading-relaxed mb-4">
          Gram values are calculated using 4 kcal/g protein, 4 kcal/g carbohydrate, and 9 kcal/g fat.
          These are estimates — individual needs vary.
        </p>
        <CalculatorSources sources={[
          { label: 'Protein caloric density — USDA Dietary Reference Intakes (4 kcal/g protein/carb, 9 kcal/g fat)', href: 'https://www.nal.usda.gov/human-nutrition-and-food-safety/dri-calculator' },
          { label: 'Protein intake for muscle gain — ACSM/AND/DC Joint Position Statement (2016)', href: 'https://pubmed.ncbi.nlm.nih.gov/26891166/' },
        ]} />
      </div>
    </div>
  )
}

export default function MacrosPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-20">
          <Loader2 className="size-6 animate-spin text-zinc-400" />
        </div>
      }
    >
      <MacrosContent />
    </Suspense>
  )
}
