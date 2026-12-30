'use client'

import { useState, useMemo, useEffect, useRef, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { Loader2, AlertCircle, Lock, LockOpen, RotateCcw } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/button'
import { ApplyTargetDialog } from '@/components/nutrition/apply-target-dialog'
import { cn } from '@/lib/utils'
import {
  macrosFromSplit,
  calcCaloriesFromGrams,
  macroCalorieContributions,
  redistributeMacros,
  rebalanceMacrosForNewCalories,
  MACRO_GOAL_LABELS,
  MACRO_SPLITS,
  KCAL_PER_PROTEIN,
  KCAL_PER_CARB,
  KCAL_PER_FAT,
  type MacroGoal,
  type MacroGrams,
  type MacroLockState,
  type MacroField,
  type MacroTargets,
} from '@/lib/calculators/macros'
import { CalculatorSources } from '@/components/calculators/calculator-sources'
import {
  buildMacroPayload,
  FALLBACK_TARGET,
  type FullNutritionTarget,
} from '@/lib/calculators/apply-targets'

type Mode = 'A' | 'B'

type ApplyPhase =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'confirm'; existing: FullNutritionTarget; proposed: FullNutritionTarget; existingId: string | null; isFirstTarget: boolean }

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

// Apply a preset to unlocked macros only, preserving locked gram values.
function applyPresetRespectingLocks(
  goal:     MacroGoal,
  calories: number,
  current:  MacroGrams,
  locked:   MacroLockState,
): MacroGrams {
  const split = MACRO_SPLITS[goal]
  const result: MacroGrams = { ...current }

  const lockedKcal =
    (locked.protein ? result.proteinG * KCAL_PER_PROTEIN : 0) +
    (locked.carb    ? result.carbG    * KCAL_PER_CARB    : 0) +
    (locked.fat     ? result.fatG     * KCAL_PER_FAT     : 0)

  const remaining = Math.max(0, calories - lockedKcal)

  const unlocked: { field: MacroField; pct: number }[] = []
  if (!locked.protein) unlocked.push({ field: 'protein', pct: split.proteinPct })
  if (!locked.carb)    unlocked.push({ field: 'carb',    pct: split.carbPct })
  if (!locked.fat)     unlocked.push({ field: 'fat',     pct: split.fatPct })

  if (unlocked.length === 0) return result

  const totalPct = unlocked.reduce((sum, u) => sum + u.pct, 0)

  for (const { field, pct } of unlocked) {
    const fKcal = totalPct > 0 ? remaining * (pct / totalPct) : remaining / unlocked.length
    const kcalPerG = field === 'fat' ? KCAL_PER_FAT : (field === 'carb' ? KCAL_PER_CARB : KCAL_PER_PROTEIN)
    const grams = Math.max(0, Math.round(fKcal / kcalPerG))
    if (field === 'protein') result.proteinG = grams
    if (field === 'carb')    result.carbG    = grams
    if (field === 'fat')     result.fatG     = grams
  }

  return result
}

function MacrosContent() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const [mode, setMode] = useState<Mode>('A')

  // ── Mode A state ──────────────────────────────────────────────────────────
  const [caloriesStr, setCaloriesStr] = useState(searchParams.get('calories') ?? '')
  const [macros, setMacros] = useState<MacroGrams>({ proteinG: 0, carbG: 0, fatG: 0 })
  const [locked, setLocked] = useState<MacroLockState>({ protein: false, carb: false, fat: false })
  const [preset, setPreset] = useState<MacroGoal>('maintenance')
  const initializedRef = useRef(false)
  const prevCaloriesNumRef = useRef<number | null>(null)
  const lockedRef = useRef(locked)
  useEffect(() => { lockedRef.current = locked }, [locked])

  // ── Mode B state ──────────────────────────────────────────────────────────
  const [bProteinStr, setBProteinStr] = useState('')
  const [bCarbStr,    setBCarbStr]    = useState('')
  const [bFatStr,     setBFatStr]     = useState('')

  // ── Shared state ──────────────────────────────────────────────────────────
  const [applyPhase, setApplyPhase] = useState<ApplyPhase>({ phase: 'idle' })
  const [applyError, setApplyError] = useState<string | null>(null)

  // Update calorie input when URL param changes (e.g. from TDEE page).
  // We deliberately do NOT reset initializedRef here — a new calorie target
  // from the TDEE page should rebalance existing macros, not wipe them.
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
      setMacros(prev => rebalanceMacrosForNewCalories(caloriesNum, prev, lockedRef.current))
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
  const totalOutOfRange = overflow || underfill

  // Apply is also blocked when the target is below the evidence-based clinical floor.
  const belowClinicalFloor = caloriesNum != null && caloriesNum < 1200

  const sliderMax = useMemo(() => {
    if (!caloriesNum) return { protein: 300, carb: 300, fat: 150 }
    // Per-field max accounts for locked macros so sliders can't reach impossible values.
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
    setMacros(result.macros)
  }

  function toggleLock(field: keyof MacroLockState) {
    setLocked(prev => ({ ...prev, [field]: !prev[field] }))
  }

  function applyPresetToModeA(goal: MacroGoal) {
    setPreset(goal)
    if (!caloriesNum) return
    const anyLocked = locked.protein || locked.carb || locked.fat
    if (anyLocked) {
      // Preserve locked values; apply preset proportionally to unlocked macros
      setMacros(applyPresetRespectingLocks(goal, caloriesNum, macros, locked))
    } else {
      const s = MACRO_SPLITS[goal]
      const r = macrosFromSplit(caloriesNum, s.proteinPct, s.fatPct, s.carbPct)
      if (r.ok) {
        setMacros({ proteinG: r.targets.proteinG, carbG: r.targets.carbohydrateG, fatG: r.targets.fatG })
      }
    }
  }

  function resetModeA() {
    if (!caloriesNum) return
    // Reset clears all locks and applies the preset fresh
    setLocked({ protein: false, carb: false, fat: false })
    const s = MACRO_SPLITS[preset]
    const r = macrosFromSplit(caloriesNum, s.proteinPct, s.fatPct, s.carbPct)
    if (r.ok) {
      setMacros({ proteinG: r.targets.proteinG, carbG: r.targets.carbohydrateG, fatG: r.targets.fatG })
    }
  }

  // Build MacroTargets for Mode A apply flow
  const modeATargets: MacroTargets | null = useMemo(() => {
    if (!caloriesNum) return null
    const { proteinKcal, carbKcal, fatKcal } = contributions
    const total = contributions.totalKcal
    return {
      calories:      caloriesNum,
      proteinG:      macros.proteinG,
      carbohydrateG: macros.carbG,
      fatG:          macros.fatG,
      proteinPct:    total > 0 ? Math.round(proteinKcal / total * 100) : 0,
      carbPct:       total > 0 ? Math.round(carbKcal    / total * 100) : 0,
      fatPct:        total > 0 ? Math.round(fatKcal     / total * 100) : 0,
    }
  }, [caloriesNum, macros, contributions])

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

  const modeBTargets: MacroTargets | null = useMemo(() => {
    if (!bCalories || bCalories < 1200 || bCalories > 15000) return null
    if (bGrams.proteinG == null || bGrams.carbG == null || bGrams.fatG == null) return null
    const { proteinKcal, carbKcal, fatKcal } = bContributions!
    return {
      calories:      bCalories,
      proteinG:      bGrams.proteinG,
      carbohydrateG: bGrams.carbG,
      fatG:          bGrams.fatG,
      proteinPct: Math.round(proteinKcal / bCalories * 100),
      carbPct:    Math.round(carbKcal    / bCalories * 100),
      fatPct:     Math.round(fatKcal     / bCalories * 100),
    }
  }, [bCalories, bGrams, bContributions])

  // ── Mode switching — preserve values across transitions ───────────────────
  function handleModeSwitch(newMode: Mode) {
    if (newMode === mode) return

    if (newMode === 'B' && mode === 'A' && calValid) {
      // Carry Mode A's current grams into Mode B inputs
      setBProteinStr(String(macros.proteinG))
      setBCarbStr(String(macros.carbG))
      setBFatStr(String(macros.fatG))
    } else if (newMode === 'A' && mode === 'B' && bCalories != null && bCalories >= 400 && bCalories <= 15000) {
      // Carry Mode B's calculated values into Mode A
      setCaloriesStr(String(bCalories))
      if (bGrams.proteinG != null && bGrams.carbG != null && bGrams.fatG != null) {
        setMacros({ proteinG: bGrams.proteinG, carbG: bGrams.carbG, fatG: bGrams.fatG })
        initializedRef.current = true
        prevCaloriesNumRef.current = bCalories
      }
    }

    setMode(newMode)
  }

  // ── Apply flow ────────────────────────────────────────────────────────────
  const activeTargets = mode === 'A' ? modeATargets : modeBTargets

  async function startApplyMacros() {
    if (!activeTargets) return
    setApplyError(null)
    setApplyPhase({ phase: 'loading' })
    try {
      const res = await fetch('/api/nutrition/targets')
      if (!res.ok) {
        setApplyPhase({ phase: 'idle' })
        setApplyError('Unable to load current goals. Please try again.')
        return
      }
      const { target } = await res.json() as { target: (FullNutritionTarget & { id: string }) | null }
      const existing = target ?? FALLBACK_TARGET
      setApplyPhase({
        phase: 'confirm',
        existing,
        proposed: buildMacroPayload(existing, activeTargets),
        existingId: target?.id ?? null,
        isFirstTarget: target === null,
      })
    } catch {
      setApplyPhase({ phase: 'idle' })
      setApplyError('Unable to load current goals. Please check your connection.')
    }
  }

  async function handleApplyConfirm(): Promise<{ ok: boolean; error?: string }> {
    if (applyPhase.phase !== 'confirm') return { ok: false, error: 'Invalid state.' }
    const { proposed, existingId } = applyPhase
    const payload = { ...proposed, existingTargetId: existingId }
    try {
      const res = await fetch('/api/nutrition/targets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string }
        return { ok: false, error: data.error ?? 'Failed to save goals.' }
      }
      router.refresh()
      return { ok: true }
    } catch {
      return { ok: false, error: 'Network error. Please try again.' }
    }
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
      <div className="mt-6 flex gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800">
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
          </div>

          {/* Goal presets + reset */}
          <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                Preset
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
                      {MACRO_GOAL_LABELS[goal]}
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
                Preset applied to unlocked macros — locked values are preserved. Reset to clear all locks.
              </p>
            ) : (
              <p className="text-xs text-zinc-400">
                Presets are starting points — adjust sliders below or lock individual macros.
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

              {/* Apply */}
              <div className="pt-1 space-y-2">
                {applyError && (
                  <div className="flex items-start gap-2 rounded-xl bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800/40 px-3 py-2">
                    <AlertCircle className="size-3.5 text-red-500 shrink-0 mt-0.5" />
                    <p className="text-xs text-red-700 dark:text-red-400">{applyError}</p>
                  </div>
                )}
                <Button
                  onClick={startApplyMacros}
                  disabled={applyPhase.phase === 'loading' || !modeATargets || totalOutOfRange || belowClinicalFloor}
                  className="w-full"
                >
                  {applyPhase.phase === 'loading'
                    ? <><Loader2 className="size-4 animate-spin" /> Loading current goals…</>
                    : 'Apply to Nutrition Goals'}
                </Button>
                {totalOutOfRange && !belowClinicalFloor && (
                  <p className="text-xs text-zinc-400 text-center">
                    Macro total must be within 50 kcal of the calorie target before applying.
                  </p>
                )}
                {belowClinicalFloor && (
                  <p className="text-xs text-amber-600 dark:text-amber-500 text-center">
                    Targets below 1 200 kcal/day cannot be applied as nutrition goals.
                    Consider consulting a registered dietitian.
                  </p>
                )}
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
                { label: 'Protein (g)', value: bProteinStr, onChange: setBProteinStr },
                { label: 'Carbs (g)',   value: bCarbStr,    onChange: setBCarbStr    },
                { label: 'Fat (g)',     value: bFatStr,     onChange: setBFatStr     },
              ] as const).map(({ label, value, onChange }) => (
                <div key={label}>
                  <label className="text-xs text-zinc-400 block mb-1 text-center">{label}</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={value}
                    onChange={e => onChange(e.target.value)}
                    placeholder="0"
                    min={0}
                    className={gramInputClass}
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
                      ? 'Total is below 1 200 kcal — values cannot be applied as nutrition goals. Consider consulting a registered dietitian.'
                      : 'Total exceeds 15 000 kcal — values cannot be applied to nutrition goals.'}
                  </p>
                </div>
              )}

              <div className="space-y-2">
                {applyError && (
                  <div className="flex items-start gap-2 rounded-xl bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800/40 px-3 py-2">
                    <AlertCircle className="size-3.5 text-red-500 shrink-0 mt-0.5" />
                    <p className="text-xs text-red-700 dark:text-red-400">{applyError}</p>
                  </div>
                )}
                <Button
                  onClick={startApplyMacros}
                  disabled={applyPhase.phase === 'loading' || !modeBTargets}
                  className="w-full"
                >
                  {applyPhase.phase === 'loading'
                    ? <><Loader2 className="size-4 animate-spin" /> Loading current goals…</>
                    : 'Apply to Nutrition Goals'}
                </Button>
              </div>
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

      {applyPhase.phase === 'confirm' && (
        <ApplyTargetDialog
          mode="macros"
          existing={applyPhase.existing}
          proposed={applyPhase.proposed}
          isFirstTarget={applyPhase.isFirstTarget}
          onConfirm={handleApplyConfirm}
          onClose={() => setApplyPhase({ phase: 'idle' })}
        />
      )}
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
