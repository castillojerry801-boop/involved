'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, Check } from 'lucide-react'
import { useWeightUnit } from '@/lib/hooks/use-weight-unit'
import { cn } from '@/lib/utils'

interface ProgressionConfig {
  paused: boolean
  defaultIncrementKg: number | null
}

export function ProgressionSettingsCard() {
  const { unit, toDisplay, fromInput } = useWeightUnit()
  const [config, setConfig]           = useState<ProgressionConfig | null>(null)
  const [loadingConfig, setLoadingConfig] = useState(true)
  const [loadError, setLoadError]     = useState(false)
  const [incrementInput, setIncrementInput] = useState('')
  const [saving, setSaving]           = useState(false)
  const [saveError, setSaveError]     = useState<string | null>(null)
  const [pendingPatch, setPendingPatch] = useState<Partial<ProgressionConfig & { defaultIncrementKg: number | null }> | null>(null)
  const [showSaved, setShowSaved]     = useState(false)
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function loadConfig() {
    setLoadingConfig(true)
    setLoadError(false)
    void fetch('/api/training/progression/config')
      .then(r => {
        if (!r.ok) throw new Error('Failed to load')
        return r.json() as Promise<ProgressionConfig>
      })
      .then(data => {
        setConfig(data)
        setIncrementInput(
          data.defaultIncrementKg != null
            ? toDisplay(data.defaultIncrementKg)
            : ''
        )
        setLoadError(false)
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoadingConfig(false))
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadConfig() }, [])

  useEffect(() => () => {
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
  }, [])

  function flashSaved() {
    setShowSaved(true)
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
    savedTimerRef.current = setTimeout(() => setShowSaved(false), 2000)
  }

  async function patchConfig(
    patch: Partial<ProgressionConfig & { defaultIncrementKg: number | null }>,
  ): Promise<boolean> {
    setSaving(true)
    setSaveError(null)
    setPendingPatch(null)
    try {
      const res = await fetch('/api/training/progression/config', {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(patch),
      })
      if (!res.ok) {
        setSaveError('Failed to save. Your change was not applied.')
        setPendingPatch(patch)
        return false
      }
      flashSaved()
      return true
    } catch {
      setSaveError('Failed to save. Your change was not applied.')
      setPendingPatch(patch)
      return false
    } finally {
      setSaving(false)
    }
  }

  async function retryPatch() {
    if (!pendingPatch) return
    await patchConfig(pendingPatch)
  }

  async function handlePauseToggle() {
    if (!config) return
    const newPaused = !config.paused
    // Optimistic update — revert on failure.
    setConfig(c => c ? { ...c, paused: newPaused } : c)
    const ok = await patchConfig({ paused: newPaused })
    if (!ok) setConfig(c => c ? { ...c, paused: !newPaused } : c)
  }

  async function handleIncrementSave() {
    if (!config) return
    const raw = incrementInput.trim()
    let kgValue: number | null = null
    if (raw !== '') {
      const kg = fromInput(raw)
      if (kg == null || kg > 50) {
        const maxLabel = unit === 'lbs' ? '110 lbs' : '50 kg'
        setSaveError(`Increment must be a positive number up to ${maxLabel}.`)
        return
      }
      kgValue = kg
    }
    const prevKg = config.defaultIncrementKg
    const ok = await patchConfig({ defaultIncrementKg: kgValue })
    if (ok) {
      setConfig(c => c ? { ...c, defaultIncrementKg: kgValue } : c)
    } else {
      // Revert input to last saved value.
      setIncrementInput(prevKg != null ? toDisplay(prevKg) : '')
    }
  }

  async function handleResetDefaults() {
    const prevConfig = config
    // Optimistic update.
    setConfig(c => c ? { ...c, paused: false, defaultIncrementKg: null } : c)
    setIncrementInput('')
    const ok = await patchConfig({ paused: false, defaultIncrementKg: null })
    if (!ok && prevConfig) {
      // Revert.
      setConfig(prevConfig)
      setIncrementInput(prevConfig.defaultIncrementKg != null ? toDisplay(prevConfig.defaultIncrementKg) : '')
    }
  }

  // ─── Loading state ────────────────────────────────────────────────────────

  if (loadingConfig) {
    return (
      <div
        aria-busy="true"
        aria-label="Loading progression settings"
        className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5"
      >
        <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide mb-4">Progression</p>
        <div className="flex items-center gap-2 text-zinc-400">
          <Loader2 className="size-3.5 animate-spin" />
          <span className="text-sm">Loading…</span>
        </div>
      </div>
    )
  }

  // ─── Load error state ─────────────────────────────────────────────────────

  if (loadError || config === null) {
    return (
      <div
        className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5"
        aria-label="Progression settings"
      >
        <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide mb-4">Progression</p>
        <p className="text-sm text-red-500 dark:text-red-400">
          Could not load your progression settings.{' '}
          <button
            onClick={loadConfig}
            className="underline hover:opacity-80 font-semibold"
          >
            Retry
          </button>
        </p>
      </div>
    )
  }

  // ─── Loaded state ─────────────────────────────────────────────────────────

  return (
    <div
      className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5"
      aria-label="Progression settings"
    >
      <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide mb-4">Progression</p>

      {/* Global pause toggle */}
      <div className="flex items-center justify-between">
        <div className="flex-1 min-w-0 mr-4">
          <label
            htmlFor="progression-pause-toggle"
            className="text-sm font-semibold text-zinc-900 dark:text-white cursor-pointer"
          >
            Pause all progression recommendations
          </label>
          <p className="text-xs text-zinc-400 mt-0.5">Pausing does not affect workout logging.</p>
        </div>
        <button
          id="progression-pause-toggle"
          role="switch"
          aria-checked={config.paused}
          onClick={handlePauseToggle}
          disabled={saving}
          className={cn(
            'shrink-0 relative inline-flex h-6 w-11 items-center rounded-full transition-colors',
            'focus:outline-none focus:ring-2 focus:ring-zinc-500 focus:ring-offset-2 disabled:opacity-50',
            config.paused
              ? 'bg-zinc-900 dark:bg-white'
              : 'bg-zinc-200 dark:bg-zinc-700'
          )}
        >
          <span
            className={cn(
              'inline-block h-4 w-4 transform rounded-full transition-transform',
              'bg-white dark:bg-zinc-900',
              config.paused ? 'translate-x-6' : 'translate-x-1'
            )}
          />
        </button>
      </div>

      {/* Preferred weight increment */}
      <div className="mt-4 pt-4 border-t border-zinc-100 dark:border-zinc-800">
        <label
          htmlFor="progression-increment"
          className="text-sm font-semibold text-zinc-900 dark:text-white"
        >
          Preferred weight increment
        </label>
        <p className="text-xs text-zinc-400 mt-0.5 mb-2">Overrides the per-equipment default when set.</p>
        <div className="flex items-center gap-2">
          <input
            id="progression-increment"
            type="number"
            value={incrementInput}
            onChange={e => { setIncrementInput(e.target.value); setSaveError(null) }}
            onBlur={handleIncrementSave}
            placeholder="Equipment default"
            min="0"
            step="any"
            className="w-32 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-1.5 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400"
          />
          <span className="text-sm text-zinc-400">{unit}</span>
          {saving && <Loader2 className="size-3.5 animate-spin text-zinc-400" />}
          {showSaved && !saving && (
            <span className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
              <Check className="size-3" /> Saved
            </span>
          )}
        </div>
      </div>

      {/* Reset and error row */}
      <div className="mt-4 pt-4 border-t border-zinc-100 dark:border-zinc-800 flex items-start justify-between gap-2">
        <button
          onClick={handleResetDefaults}
          disabled={saving}
          className="text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 disabled:opacity-50 transition-colors shrink-0"
        >
          Reset to defaults
        </button>
        {saveError && (
          <p role="alert" className="text-xs text-red-500 text-right">
            {saveError}{' '}
            {pendingPatch && (
              <button
                onClick={retryPatch}
                disabled={saving}
                className="underline font-semibold hover:opacity-80"
              >
                Retry
              </button>
            )}
          </p>
        )}
      </div>
    </div>
  )
}
