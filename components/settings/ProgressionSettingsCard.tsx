'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useWeightUnit } from '@/lib/hooks/use-weight-unit'
import { cn } from '@/lib/utils'

interface ProgressionConfig {
  paused: boolean
  defaultIncrementKg: number | null
}

export function ProgressionSettingsCard() {
  const { unit, toDisplay, fromInput } = useWeightUnit()
  const [config, setConfig]           = useState<ProgressionConfig | null>(null)
  const [incrementInput, setIncrementInput] = useState('')
  const [saving, setSaving]           = useState(false)
  const [saveError, setSaveError]     = useState<string | null>(null)

  useEffect(() => {
    void fetch('/api/training/progression/config')
      .then(r => r.json() as Promise<ProgressionConfig>)
      .then(data => {
        setConfig(data)
        setIncrementInput(
          data.defaultIncrementKg != null
            ? toDisplay(data.defaultIncrementKg)
            : ''
        )
      })
      .catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function patchConfig(patch: Partial<ProgressionConfig & { defaultIncrementKg: number | null }>) {
    setSaving(true)
    setSaveError(null)
    try {
      const res = await fetch('/api/training/progression/config', {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(patch),
      })
      if (!res.ok) {
        setSaveError('Could not update setting.')
        return false
      }
      return true
    } catch {
      setSaveError('Could not update setting.')
      return false
    } finally {
      setSaving(false)
    }
  }

  async function handlePauseToggle() {
    if (!config) return
    const newPaused = !config.paused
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
    const ok = await patchConfig({ defaultIncrementKg: kgValue })
    if (ok) setConfig(c => c ? { ...c, defaultIncrementKg: kgValue } : c)
  }

  async function handleResetDefaults() {
    const ok = await patchConfig({ paused: false, defaultIncrementKg: null })
    if (ok) {
      setConfig(c => c ? { ...c, paused: false, defaultIncrementKg: null } : c)
      setIncrementInput('')
    }
  }

  if (config === null) return null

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
            placeholder={`Equipment default`}
            min="0"
            step="any"
            className="w-32 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-1.5 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400"
          />
          <span className="text-sm text-zinc-400">{unit}</span>
          {saving && <Loader2 className="size-3.5 animate-spin text-zinc-400" />}
        </div>
      </div>

      {/* Reset and error row */}
      <div className="mt-4 pt-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
        <button
          onClick={handleResetDefaults}
          disabled={saving}
          className="text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 disabled:opacity-50 transition-colors"
        >
          Reset to defaults
        </button>
        {saveError && (
          <p role="alert" className="text-xs text-red-500">{saveError}</p>
        )}
      </div>
    </div>
  )
}
