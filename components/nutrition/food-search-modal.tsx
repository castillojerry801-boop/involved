'use client'

import { useState, useRef, useCallback, useEffect } from 'react'
import { Search, Barcode, Camera, X, Plus, Loader2, ChevronDown, ChevronUp, Minus, Clock, CheckCircle2, AlertCircle, FlaskConical } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { BarcodeScanner } from './barcode-scanner'
import { PhotoAnalyzer } from './photo-analyzer'
import { FoodSearchController, isSearchable } from '@/lib/nutrition/food-search-controller'
import {
  amountForMultiplier, diaryMeasureChoices, diaryMultiplier, diaryNutrition,
  formatServing, hasKnownMeasure, isBulkPortion, needsPreparationLabel,
  preparationOf, preferredDiaryOption,
} from '@/lib/nutrition/diary-portions'

type Tab = 'search' | 'barcode' | 'photo'
type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'

interface FoodResult {
  provider?: string
  externalId: string
  internalId?: string
  name: string
  brand?: string
  barcode?: string
  servingSize: number
  servingUnit: string
  householdServingText?: string
  householdUnit?: string
  unitsPerServing?: number
  coreNutrients: {
    calories: number
    proteinG: number
    carbohydrateG: number
    fatG: number
  }
  extendedNutrients?: Record<string, number>
  nutriScore?: string
  novaGroup?: number
  incompleteData?: boolean
  servingSizeIsEstimated?: boolean
  secondaryPortion?: boolean
  servingOptions?: (FoodResult & { servingId: string })[]
}

interface Props {
  mealType: MealType
  logDate: string
  onLogged: () => void
  onClose: () => void
}

function ProviderBadge({ provider }: { provider?: string }) {
  if (!provider || provider === 'library') return (
    <span className="rounded-full bg-zinc-100 dark:bg-zinc-700 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">Library</span>
  )
  if (provider === 'usda_fooddata') return (
    <span className="rounded-full bg-sky-100 dark:bg-sky-900/40 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300 uppercase tracking-wide">USDA</span>
  )
  if (provider === 'open_food_facts') return (
    <span className="rounded-full bg-emerald-100 dark:bg-emerald-900/40 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 uppercase tracking-wide">OFF</span>
  )
  if (provider === 'fatsecret') return (
    <span className="rounded-full bg-orange-100 dark:bg-orange-900/40 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700 dark:text-orange-300 uppercase tracking-wide">FS</span>
  )
  if (provider === 'nih_dsld') return (
    <span className="rounded-full bg-violet-100 dark:bg-violet-900/40 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300 uppercase tracking-wide">DSLD</span>
  )
  return null
}

function NutriScoreBadge({ grade }: { grade?: string }) {
  if (!grade) return null
  const colors: Record<string, string> = {
    A: 'bg-green-500', B: 'bg-lime-400 text-zinc-800', C: 'bg-yellow-400 text-zinc-800',
    D: 'bg-orange-400', E: 'bg-red-500',
  }
  const cls = colors[grade.toUpperCase()] ?? 'bg-zinc-400'
  return (
    <span className={`${cls} text-white rounded px-1.5 py-0.5 text-[10px] font-black`}>
      {grade.toUpperCase()}
    </span>
  )
}

// ─── Expanded food card ───────────────────────────────────────────────────────

type DetailState = 'idle' | 'loading' | 'loaded' | 'failed'

function FoodCard({
  food,
  onLog,
  logging,
  allowServingOptions = false,
}: {
  food: FoodResult
  onLog: (food: FoodResult, multiplier: number) => void
  logging: boolean
  allowServingOptions?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [quantity, setQuantity] = useState('1')
  const [measureId, setMeasureId] = useState('serving')
  const [detailState, setDetailState] = useState<DetailState>('idle')
  const [detailedFood, setDetailedFood] = useState<FoodResult | null>(null)
  const [servingOptions, setServingOptions] = useState<(FoodResult & { servingId: string })[]>([])
  const [servingId, setServingId] = useState('original')
  const needsSupplementDetail = food.incompleteData && food.provider === 'nih_dsld'
  // Only a selected FatSecret search card requests extra portions. Recent food
  // snapshots and barcode/photo logging retain their existing behavior.
  const canLoadPortions = allowServingOptions && food.provider === 'fatsecret' && /^\d+$/.test(food.externalId)
  const selectedOption = servingOptions.find(p => p.servingId === servingId)
  const effectiveFood: FoodResult = selectedOption
    ? {
      ...food, ...selectedOption,
      // Undefined fields disappear in JSON. Explicitly clear the old portion's
      // label/household conversion when the selected option doesn't provide one.
      householdServingText: selectedOption.householdServingText,
      householdUnit: selectedOption.householdUnit,
      unitsPerServing: selectedOption.unitsPerServing,
      extendedNutrients: selectedOption.extendedNutrients,
      servingSizeIsEstimated: false,
    }
    : detailedFood ?? food
  const hasVerifiedNutrition = !effectiveFood.incompleteData && !effectiveFood.servingSizeIsEstimated
    && (!canLoadPortions || detailState !== 'loading')

  async function loadDetail() {
    if ((!needsSupplementDetail && !canLoadPortions) || detailState === 'loading') return
    setDetailState('loading')
    try {
      const url = `/api/nutrition/food?provider=${encodeURIComponent(food.provider!)}&id=${encodeURIComponent(food.externalId)}${canLoadPortions ? '&portions=1' : ''}`
      const res = await fetch(url)
      if (!res.ok) throw new Error('Food detail unavailable')
      const { food: detail } = await res.json() as { food: FoodResult }
      if (!detail || detail.externalId !== food.externalId || detail.provider !== food.provider) throw new Error('Invalid food detail')
      if (canLoadPortions) {
        const options = detail.servingOptions ?? []
        setServingOptions(options)
        const explicitlyRequestedBulk = food.secondaryPortion === false && isBulkPortion(food) && !food.servingSizeIsEstimated
        const preferred = explicitlyRequestedBulk ? undefined : preferredDiaryOption(food, options)
        if (preferred) setServingId(preferred.servingId)
      } else {
        setDetailedFood(detail)
      }
      setDetailState('loaded')
    } catch {
      setDetailState('failed')
    }
  }

  function toggleExpanded() {
    setExpanded(!expanded)
    if (!expanded && detailState === 'idle') void loadDetail()
  }

  const measures = diaryMeasureChoices(effectiveFood)
  const measure = measures.find(m => m.id === measureId) ?? measures[0]
  const multiplier = diaryMultiplier(quantity, measure)
  const macros = diaryNutrition(effectiveFood, multiplier ?? 0)
  const cal = macros.calories
  const pro = macros.proteinG
  const carb = macros.carbohydrateG
  const fat = macros.fatG
  const displayServing = formatServing(effectiveFood)
  const prep = preparationOf(effectiveFood.name, effectiveFood.householdServingText)
  const standardOptions = servingOptions.filter(p => !isBulkPortion(p))
  const packageOptions = servingOptions.filter(isBulkPortion)
  const roundedQuantity = Number(quantity)

  function changeServing(id: string) {
    setServingId(id)
    setMeasureId('serving')
    setQuantity('1')
  }

  function changeMeasure(id: string) {
    const next = measures.find(m => m.id === id)
    if (!next) return
    setQuantity(amountForMultiplier(multiplier ?? 1, next))
    setMeasureId(next.id)
  }

  function stepQuantity(direction: number) {
    const current = Number.isFinite(roundedQuantity) && roundedQuantity > 0 ? roundedQuantity : 0
    setQuantity(String(Math.max(measure.step, Math.round((current + direction * measure.step) * 10000) / 10000)))
  }

  return (
    <div className="flex flex-col border-b border-zinc-100 dark:border-zinc-800 last:border-0">
      {/* Row */}
      <button
        className="flex items-center gap-3 py-3 text-left w-full"
        onClick={toggleExpanded}
      >
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <p className="text-sm font-medium text-zinc-900 dark:text-white truncate">{food.name}</p>
            <ProviderBadge provider={food.provider} />
            {food.nutriScore && <NutriScoreBadge grade={food.nutriScore} />}
          </div>
          {food.brand && <p className="text-xs text-zinc-400 truncate">{food.brand}</p>}
          {food.incompleteData && detailState !== 'loaded' ? (
            // DSLD stub: don't display placeholder zeros as if they were real calories
            <p className="text-xs text-zinc-500 mt-0.5 flex items-center gap-1">
              <FlaskConical className="size-3 text-violet-400 shrink-0" />
              Supplement · tap to view nutrition
            </p>
          ) : (
            <p className="text-xs text-zinc-500 mt-0.5">
              {effectiveFood.coreNutrients.calories} cal per {displayServing}
              {' · '}P {effectiveFood.coreNutrients.proteinG}g · C {effectiveFood.coreNutrients.carbohydrateG}g · F {effectiveFood.coreNutrients.fatG}g
            </p>
          )}
          {allowServingOptions && !effectiveFood.incompleteData && (needsPreparationLabel(effectiveFood.name) || effectiveFood.servingSizeIsEstimated) && (
            <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-1">
              {needsPreparationLabel(effectiveFood.name) && (
                <span className={cn('text-[11px] font-medium', prep ? 'text-zinc-500 dark:text-zinc-400' : 'text-amber-600 dark:text-amber-400')}>
                  {prep === 'cooked' ? 'Cooked / prepared' : prep === 'uncooked' ? 'Dry / uncooked' : 'Cooked or dry not specified'}
                </span>
              )}
              {effectiveFood.servingSizeIsEstimated && <span className="text-[11px] text-amber-600 dark:text-amber-400">Weight not provided · tap to check</span>}
            </div>
          )}
        </div>
        {expanded
          ? <ChevronUp className="size-4 text-zinc-300 shrink-0" />
          : <ChevronDown className="size-4 text-zinc-300 shrink-0" />
        }
      </button>

      {/* Expanded: serving editor + add button */}
      {expanded && (
        <div className="pb-3 pl-0">
          {canLoadPortions && detailState === 'loading' && (
            <p className="mb-3 flex items-center gap-2 text-xs text-zinc-500"><Loader2 className="size-4 animate-spin" /> Loading serving sizes…</p>
          )}
          {canLoadPortions && detailState === 'failed' && (
            <div className="mb-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 px-3 py-2.5 text-xs text-amber-600 dark:text-amber-400">
              Could not load alternative portions.
              <button onClick={() => void loadDetail()} className="ml-1 underline">Retry</button>
            </div>
          )}
          {canLoadPortions && !hasVerifiedNutrition && detailState !== 'loading' && food.servingSizeIsEstimated && (
            <p className="mb-3 text-xs text-amber-600 dark:text-amber-400">
              {servingOptions.length > 0 ? 'Choose a verified serving size below.' : 'This entry has no verified serving weight. Choose a different result.'}
            </p>
          )}
          {servingOptions.length > 0 && (
            <label className="mb-3 block text-xs font-medium text-zinc-500">
              Serving size
              <select
                value={servingId}
                onChange={e => changeServing(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-2 text-sm text-zinc-900 dark:text-white"
              >
                <option value="original" disabled={food.servingSizeIsEstimated}>Search result: {formatServing(food)} · {food.coreNutrients.calories} cal</option>
                {standardOptions.length > 0 && <optgroup label="Individual portions">
                  {standardOptions.map(p => <option key={p.servingId} value={p.servingId}>{formatServing(p)} · {p.coreNutrients.calories} cal</option>)}
                </optgroup>}
                {packageOptions.length > 0 && <optgroup label="Whole items / packages">
                  {packageOptions.map(p => <option key={p.servingId} value={p.servingId}>{formatServing(p)} · {p.coreNutrients.calories} cal</option>)}
                </optgroup>}
              </select>
            </label>
          )}
          {needsPreparationLabel(effectiveFood.name) && (
            <p className={cn('mb-3 text-xs', prep ? 'text-zinc-500' : 'text-amber-600 dark:text-amber-400')}>
              {prep === 'cooked' ? 'Cooked / prepared' : prep === 'uncooked' ? 'Dry / uncooked' : 'Preparation not specified — check cooked versus dry before logging.'}
            </p>
          )}
          {isBulkPortion(effectiveFood) && <p className="mb-3 text-xs text-amber-600 dark:text-amber-400">Package-based or whole-item portion. Check the amount before adding.</p>}
          {/* DSLD: loading state */}
          {food.incompleteData && detailState === 'loading' && (
            <div className="mb-3 flex items-center gap-2 rounded-lg bg-violet-50 dark:bg-violet-900/20 px-3 py-2.5">
              <Loader2 className="size-4 animate-spin text-violet-500 shrink-0" />
              <p className="text-xs text-violet-700 dark:text-violet-300">Loading supplement nutrition info…</p>
            </div>
          )}

          {/* DSLD: failed to fetch detail */}
          {food.incompleteData && detailState === 'failed' && (
            <div className="mb-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 px-3 py-2.5">
              <p className="text-xs text-amber-700 dark:text-amber-300 font-medium">Could not load nutrition data.</p>
              <button
                onClick={() => void loadDetail()}
                className="mt-1 text-xs text-amber-600 dark:text-amber-400 underline"
              >
                Tap to retry
              </button>
            </div>
          )}

          {/* DSLD: loaded but nutrition still unavailable on the label */}
          {food.incompleteData && detailState === 'loaded' && effectiveFood.incompleteData && (
            <div className="mb-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 px-3 py-2.5">
              <p className="text-xs text-amber-700 dark:text-amber-300 font-medium">Nutrition info not available</p>
              <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                This supplement label does not include calorie or macro data.
                Search for a similar product with complete nutrition info.
              </p>
            </div>
          )}

          {/* Serving multiplier — only show when nutrition is verified */}
          {hasVerifiedNutrition && (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <p className="w-full text-xs font-medium text-zinc-500">Amount · {displayServing} per serving</p>
                {measures.length > 1 ? (
                  <select
                    aria-label="Measurement unit"
                    value={measure.id}
                    onChange={e => changeMeasure(e.target.value)}
                    className="max-w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1.5 text-sm text-zinc-900 dark:text-white"
                  >
                    {measures.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                ) : <span className="text-xs text-zinc-500">Servings</span>}
                <div className="flex items-center gap-2">
                  <button
                    aria-label="Decrease amount"
                    onClick={() => stepQuantity(-1)}
                    className="flex size-7 items-center justify-center rounded-full border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <Minus className="size-3" />
                  </button>
                  <input
                    aria-label="Amount"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={quantity}
                    onChange={e => setQuantity(e.target.value)}
                    className="w-20 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1 text-center text-sm text-zinc-900 dark:text-white focus:outline-none"
                  />
                  <button
                    aria-label="Increase amount"
                    onClick={() => stepQuantity(1)}
                    className="flex size-7 items-center justify-center rounded-full border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <Plus className="size-3" />
                  </button>
                </div>
                {multiplier !== null && hasKnownMeasure(effectiveFood) && (
                  <span className="text-xs text-zinc-400">
                    ≈ {Math.round(multiplier * effectiveFood.servingSize * 10) / 10} {effectiveFood.servingUnit}
                  </span>
                )}
              </div>

              {/* Calculated macros */}
              <div className="mb-3 flex items-center gap-4 rounded-lg bg-zinc-50 dark:bg-zinc-800 px-3 py-2">
                <div className="text-center">
                  <p className="text-base font-black text-zinc-900 dark:text-white">{cal}</p>
                  <p className="text-[10px] text-zinc-400">cal</p>
                </div>
                <div className="text-center">
                  <p className="text-sm font-bold text-zinc-900 dark:text-white">{pro}g</p>
                  <p className="text-[10px] text-zinc-400">protein</p>
                </div>
                <div className="text-center">
                  <p className="text-sm font-bold text-zinc-900 dark:text-white">{carb}g</p>
                  <p className="text-[10px] text-zinc-400">carbs</p>
                </div>
                <div className="text-center">
                  <p className="text-sm font-bold text-zinc-900 dark:text-white">{fat}g</p>
                  <p className="text-[10px] text-zinc-400">fat</p>
                </div>
              </div>

              {/* Quick serving presets */}
              {measure.id === 'serving' && <div className="mb-3 flex gap-1.5">
                {[0.5, 1, 1.5, 2, 3].map(n => (
                  <button
                    key={n}
                    onClick={() => setQuantity(String(n))}
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                      Number(quantity) === n
                        ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                    )}
                  >
                    {n}x
                  </button>
                ))}
              </div>}

              <button
                onClick={() => {
                  if (multiplier === null) return
                  const logFood = allowServingOptions && prep && !preparationOf(effectiveFood.name)
                    ? { ...effectiveFood, name: `${effectiveFood.name} (${prep})` }
                    : effectiveFood
                  onLog(logFood, multiplier)
                }}
                disabled={logging || multiplier === null}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-sm font-semibold text-white hover:bg-emerald-600 disabled:opacity-50 transition-colors"
              >
                {logging ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                {multiplier === null ? 'Enter a valid amount' : `Add ${cal} cal to meal`}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Main modal ───────────────────────────────────────────────────────────────

export function FoodSearchModal({ mealType, logDate, onLogged, onClose }: Props) {
  const [tab, setTab] = useState<Tab>('search')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<FoodResult[]>([])
  const [recentFoods, setRecentFoods] = useState<FoodResult[]>([])
  const [searching, setSearching] = useState(false)
  const [searchWarning, setSearchWarning] = useState<string | null>(null)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [logging, setLogging] = useState<string | null>(null)
  const [loggedFood, setLoggedFood] = useState<{ name: string; cal: number; multiplier: number } | null>(null)

  const inputRef      = useRef<HTMLInputElement>(null)
  const searchCtrl    = useRef(new FoodSearchController())
  const searchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Focus the search input without triggering iOS WKWebView's auto-scroll-to-focused-element.
  // autoFocus fires before the modal is visible and causes the native scroll offset to jump,
  // pushing the bottom sheet off screen. The delay lets the modal finish rendering; preventScroll
  // tells the browser not to scroll to the element when focus is acquired.
  useEffect(() => {
    const t = setTimeout(() => {
      inputRef.current?.focus({ preventScroll: true })
    }, 100)
    return () => clearTimeout(t)
  }, [])

  useEffect(() => {
    fetch('/api/nutrition/recent')
      .then(r => r.ok ? r.json() as Promise<{ foods: FoodResult[] }> : null)
      .then(d => { if (d) setRecentFoods(d.foods) })
      .catch(() => {})
  }, [])

  // Cancel any in-flight request on unmount
  useEffect(() => {
    const ctrl = searchCtrl.current
    return () => { ctrl.cancel(); if (searchTimeout.current) clearTimeout(searchTimeout.current) }
  }, [])

  const search = useCallback(async (q: string) => {
    if (!isSearchable(q)) {
      searchCtrl.current.cancel()
      setSearching(false)
      setResults([])
      setSearchWarning(null)
      setSearchError(null)
      return
    }

    const { signal, seq } = searchCtrl.current.begin()
    setSearching(true)
    setSearchWarning(null)
    setSearchError(null)

    try {
      const res = await fetch(`/api/nutrition/search?q=${encodeURIComponent(q)}`, { signal })
      if (!searchCtrl.current.isCurrent(seq)) return  // superseded — discard

      if (!res.ok) throw new Error(`Search failed (${res.status})`)
      const data = await res.json() as { results: FoodResult[]; warning?: string }
      if (!searchCtrl.current.isCurrent(seq)) return
      setResults(data.results ?? [])
      setSearchWarning(data.warning ?? null)
    } catch (err) {
      if ((err as Error).name === 'AbortError') return  // cancelled by newer search — silent
      if (!searchCtrl.current.isCurrent(seq)) return   // superseded — discard error too
      setSearchError('Search failed. Tap to retry.')
    } finally {
      // Only clear loading state if this is still the active request
      if (searchCtrl.current.isCurrent(seq)) setSearching(false)
    }
  }, [])

  const handleQueryChange = (q: string) => {
    setQuery(q)
    if (searchTimeout.current) clearTimeout(searchTimeout.current)
    searchTimeout.current = setTimeout(() => search(q), 400)
  }

  // Go/Enter and debounced typing now use the same multi-provider results.
  const handleNaturalSearch = () => {
    if (searchTimeout.current) clearTimeout(searchTimeout.current)
    void search(query)
  }

  const logFood = async (food: FoodResult, servingMultiplier = 1) => {
    setLogging(food.externalId)
    try {
      const res = await fetch('/api/nutrition/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mealType,
          logDate,
          foodName: food.name,
          brand: food.brand,
          barcode: food.barcode,
          servingMultiplier,
          servingSize: food.servingSize,
          servingUnit: food.servingUnit,
          householdServingText: food.householdServingText,
          householdUnit: food.householdUnit,
          unitsPerServing: food.unitsPerServing,
          calories: food.coreNutrients.calories,
          proteinG: food.coreNutrients.proteinG,
          carbohydrateG: food.coreNutrients.carbohydrateG,
          fatG: food.coreNutrients.fatG,
          extendedNutrients: food.extendedNutrients,
          sourceProvider: food.provider,
          externalId: food.externalId,
        }),
      })
      if (res.ok) {
        onLogged()
        setLoggedFood({
          name: food.brand ? `${food.name} (${food.brand})` : food.name,
          cal: Math.round(food.coreNutrients.calories * servingMultiplier),
          multiplier: servingMultiplier,
        })
        setTimeout(onClose, 1600)
      }
    } finally {
      setLogging(null)
    }
  }

  const TABS: { id: Tab; label: string; icon: typeof Search }[] = [
    { id: 'search', label: 'Search', icon: Search },
    { id: 'barcode', label: 'Barcode', icon: Barcode },
    { id: 'photo', label: 'Photo', icon: Camera },
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center p-0 sm:p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      {/* Modal */}
      <div className="relative w-full sm:max-w-lg bg-white dark:bg-zinc-900 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-3 shrink-0">
          <div>
            <h2 className="font-bold text-lg text-zinc-900 dark:text-white capitalize">Add to {mealType}</h2>
            <p className="text-xs text-zinc-400">Search, scan a barcode, or snap a photo</p>
          </div>
          <button onClick={onClose} className="flex size-8 items-center justify-center rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400">
            <X className="size-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-zinc-100 dark:border-zinc-800 px-5 shrink-0">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={cn(
                'flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors',
                tab === id
                  ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                  : 'border-transparent text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300'
              )}
            >
              <Icon className="size-4" />
              {label}
            </button>
          ))}
        </div>

        {/* Success overlay */}
        {loggedFood && (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 py-12 px-6 text-center">
            <div className="flex size-16 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/40">
              <CheckCircle2 className="size-8 text-emerald-500" />
            </div>
            <div>
              <p className="font-bold text-zinc-900 dark:text-white text-base">Logged!</p>
              <p className="text-sm text-zinc-500 mt-1 line-clamp-2">{loggedFood.name}</p>
              <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400 mt-1">
                {loggedFood.cal} cal · {loggedFood.multiplier}x serving
              </p>
            </div>
          </div>
        )}

        {/* Search input — pinned above the scroll area so it never scrolls away */}
        {!loggedFood && tab === 'search' && (
          <div className="shrink-0 px-4 pt-3 pb-2 border-b border-zinc-100 dark:border-zinc-800">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-zinc-400" />
                <input
                  ref={inputRef}
                  type="text"
                  inputMode="search"
                  value={query}
                  onChange={e => handleQueryChange(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleNaturalSearch()}
                  placeholder='e.g. "chicken breast" or "greek yogurt"'
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 pl-9 pr-4 py-2.5 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <Button size="sm" onClick={handleNaturalSearch} disabled={searching}>
                {searching ? <Loader2 className="size-4 animate-spin" /> : 'Go'}
              </Button>
            </div>
          </div>
        )}

        {/* Content */}
        <div className={loggedFood ? 'hidden' : 'flex-1 overflow-y-auto'}>
          {tab === 'search' && (
            <div className="p-4">
              {/* Results list — shown immediately; stays visible while a new search is in flight
                  to prevent a blank/dark content area during the loading period. */}
              {results.length > 0 && (
                <div className="flex flex-col">
                  {/* Subtle in-list loading indicator when refreshing results */}
                  {searching && (
                    <div className="flex items-center gap-1.5 pb-2 text-zinc-400">
                      <Loader2 className="size-3 animate-spin" />
                      <span className="text-xs">Searching…</span>
                    </div>
                  )}
                  {results.filter(food => !food.secondaryPortion).map(food => (
                    <FoodCard
                      key={`${food.provider}:${food.externalId}:${food.servingSize}:${food.householdServingText}:${food.coreNutrients.calories}`}
                      food={food}
                      onLog={logFood}
                      logging={logging === food.externalId}
                      allowServingOptions
                    />
                  ))}
                  {results.every(r => r.secondaryPortion) && (
                    <p className="text-xs text-zinc-500 pb-2">No verified individual portions found. Try a more specific search or open the other portions below.</p>
                  )}
                  {results.some(r => r.secondaryPortion) && (
                    <details key={results.map(r => r.externalId).join('|')} className="mt-3 border-t border-zinc-200 dark:border-zinc-700 pt-3">
                      <summary className="cursor-pointer text-sm font-medium text-zinc-500">Other portions and packages ({results.filter(r => r.secondaryPortion).length})</summary>
                      {results.filter(r => r.secondaryPortion).map(food => (
                        <FoodCard
                          key={`${food.provider}:${food.externalId}:${food.servingSize}:${food.householdServingText}:${food.coreNutrients.calories}`}
                          food={food}
                          onLog={logFood}
                          logging={logging === food.externalId}
                          allowServingOptions
                        />
                      ))}
                    </details>
                  )}
                  {results.some(r => r.provider === 'fatsecret') && (
                    <p className="pt-2 text-[10px] text-zinc-400 text-center">
                      Powered by FatSecret
                    </p>
                  )}
                </div>
              )}

              {/* Full spinner only when there are no prior results to show */}
              {searching && results.length === 0 && (
                <div className="flex justify-center py-8">
                  <Loader2 className="size-5 animate-spin text-zinc-400" />
                </div>
              )}

              {/* Error state */}
              {searchError && !searching && (
                <div className="py-8 text-center">
                  <div className="flex justify-center mb-2">
                    <AlertCircle className="size-5 text-zinc-400" />
                  </div>
                  <p className="text-sm text-zinc-400 mb-3">{searchError}</p>
                  <button
                    onClick={() => search(query)}
                    className="text-sm font-medium text-emerald-600 dark:text-emerald-400"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* Empty state */}
              {!searching && !searchError && isSearchable(query) && results.length === 0 && (
                <div className="py-8 text-center">
                  {searchWarning ? (
                    <p className="text-sm text-zinc-400">{searchWarning}</p>
                  ) : (
                    <>
                      <p className="text-sm text-zinc-400 mb-1">No results found.</p>
                      <p className="text-xs text-zinc-300">Try a different spelling or scan the barcode instead.</p>
                    </>
                  )}
                </div>
              )}

              {/* Recent foods — shown when search field is empty */}
              {!query && recentFoods.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <Clock className="size-3.5 text-zinc-400" />
                    <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide">Recently logged</p>
                  </div>
                  <div className="flex flex-col">
                    {recentFoods.map((food, i) => (
                      <FoodCard
                        key={`recent-${i}`}
                        food={food}
                        onLog={logFood}
                        logging={logging === food.externalId}
                      />
                    ))}
                  </div>
                </div>
              )}

              {!query && recentFoods.length === 0 && (
                <div className="py-6 text-center">
                  <p className="text-xs text-zinc-400">Results from FatSecret · USDA · NIH DSLD · Open Food Facts</p>
                </div>
              )}
            </div>
          )}

          {tab === 'barcode' && (
            <BarcodeScanner onFound={food => logFood(food)} mealType={mealType} logDate={logDate} onLogged={onLogged} />
          )}

          {tab === 'photo' && (
            <PhotoAnalyzer mealType={mealType} logDate={logDate} onLogged={onLogged} onClose={onClose} />
          )}
        </div>
      </div>
    </div>
  )
}
