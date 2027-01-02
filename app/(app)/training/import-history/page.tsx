'use client'

import type { Metadata } from 'next'
import { useState, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { Upload, CheckCircle, AlertTriangle, X, ChevronRight, RotateCcw, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ImportedWorkout } from '@/lib/importers/types'
import { parse as parseHevy }     from '@/lib/importers/hevy'
import { parse as parseStrong }   from '@/lib/importers/strong'
import { parse as parseFitnotes } from '@/lib/importers/fitnotes'

type Format = 'hevy' | 'strong' | 'fitnotes'
type WeightUnit = 'kg' | 'lbs'
type Step = 'format' | 'upload' | 'preview' | 'matching' | 'confirm' | 'importing' | 'done' | 'error'

interface MatchedWorkout extends ImportedWorkout {
  exercises: (ImportedWorkout['exercises'][number] & {
    resolvedExerciseId?: string
    resolvedName?: string
    confidence?: number
  })[]
}

interface BatchSummary {
  batchId: string
  imported: number
  skipped: number
  errors: string[]
}

const FORMAT_LABELS: Record<Format, { name: string; hint: string }> = {
  hevy:     { name: 'Hevy',     hint: 'Export from Hevy: Profile → Settings → Export Workout Data' },
  strong:   { name: 'Strong',   hint: 'Export from Strong: Settings → Export Workout Data' },
  fitnotes: { name: 'FitNotes', hint: 'Export from FitNotes: Menu → Backup/Export → Export to CSV' },
}

export default function ImportHistoryPage() {
  const router = useRouter()

  const [step, setStep]           = useState<Step>('format')
  const [format, setFormat]       = useState<Format | null>(null)
  const [weightUnit, setUnit]     = useState<WeightUnit>('kg')
  const [csvText, setCsvText]     = useState<string | null>(null)
  const [fileName, setFileName]   = useState<string | null>(null)
  const [workouts, setWorkouts]   = useState<MatchedWorkout[]>([])
  const [warnings, setWarnings]   = useState<string[]>([])
  const [parseErrors, setParseErrors] = useState<string[]>([])
  const [unmatched, setUnmatched] = useState<string[]>([])
  const [lowConf, setLowConf]     = useState<string[]>([])
  const [summary, setSummary]     = useState<BatchSummary | null>(null)
  const [errorMsg, setErrorMsg]   = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const reset = useCallback(() => {
    setStep('format')
    setFormat(null)
    setUnit('kg')
    setCsvText(null)
    setFileName(null)
    setWorkouts([])
    setWarnings([])
    setParseErrors([])
    setUnmatched([])
    setLowConf([])
    setSummary(null)
    setErrorMsg(null)
  }, [])

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file || !format) return

    if (file.size > 10 * 1024 * 1024) {
      setParseErrors(['File exceeds the 10 MB limit.'])
      return
    }

    setFileName(file.name)
    const reader = new FileReader()
    reader.onload = (evt) => {
      const text = evt.target?.result as string
      if (!text) { setParseErrors(['Could not read file.']); return }
      setCsvText(text)

      const opts = { weightUnit, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }
      let result
      try {
        switch (format) {
          case 'hevy':     result = parseHevy(text, opts);     break
          case 'strong':   result = parseStrong(text, opts);   break
          case 'fitnotes': result = parseFitnotes(text, opts); break
        }
      } catch (err) {
        setParseErrors([err instanceof Error ? err.message : 'Parse failed.'])
        return
      }

      const { workouts: parsed, warnings: w, errors: e } = result!
      if (e.length) { setParseErrors(e); return }
      setWarnings(w.slice(0, 50))
      setWorkouts(parsed as MatchedWorkout[])
      setStep('preview')
    }
    reader.onerror = () => setParseErrors(['File read error.'])
    reader.readAsText(file)
  }

  async function handleResolve() {
    setStep('matching')
    const names = [...new Set(workouts.flatMap(w => w.exercises.map(ex => ex.sourceName)))]
    try {
      const res = await fetch('/api/training/import/resolve-exercises', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ names }),
      })
      if (!res.ok) throw new Error('Exercise matching failed.')
      const { matches } = await res.json() as { matches: Record<string, { exerciseId: string; name: string; confidence: number } | null> }

      const unmatchedSet: string[] = []
      const lowConfSet: string[] = []

      const resolved: MatchedWorkout[] = workouts.map(w => ({
        ...w,
        exercises: w.exercises.map(ex => {
          const m = matches[ex.sourceName]
          if (!m) unmatchedSet.push(ex.sourceName)
          else if (m.confidence < 0.85) lowConfSet.push(ex.sourceName)
          return {
            ...ex,
            resolvedExerciseId: m?.exerciseId,
            resolvedName: m?.name,
            confidence: m?.confidence,
          }
        }),
      }))

      setWorkouts(resolved)
      setUnmatched([...new Set(unmatchedSet)])
      setLowConf([...new Set(lowConfSet)])
      setStep('confirm')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Matching failed.')
      setStep('error')
    }
  }

  async function handleImport() {
    setStep('importing')
    try {
      const CHUNK = 25
      let batchId: string | null = null
      let totalImported = 0
      let totalSkipped  = 0
      const allErrors: string[] = []

      // Only import workouts that have at least one resolved exercise
      const importable = workouts.filter(w => w.exercises.some(ex => ex.resolvedExerciseId))

      for (let i = 0; i < importable.length; i += CHUNK) {
        const chunk = importable.slice(i, i + CHUNK).map(w => ({
          ...w,
          exercises: w.exercises
            .filter(ex => ex.resolvedExerciseId)
            .map(ex => ({ ...ex })),
        }))

        const res = await fetch('/api/training/import/batch', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ format, batchId, workouts: chunk }),
        })
        if (!res.ok) {
          const e = await res.json().catch(() => ({})) as { error?: string }
          throw new Error(e.error ?? 'Import request failed.')
        }
        const data = await res.json() as { batchId: string; imported: number; skipped: number; errors: string[] }
        batchId = data.batchId
        totalImported += data.imported
        totalSkipped  += data.skipped
        if (data.errors?.length) allErrors.push(...data.errors)
      }

      // Mark batch complete
      if (batchId) {
        await fetch(`/api/training/import/batch/${batchId}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'completed', totalWorkouts: importable.length }),
        })
      }

      setSummary({ batchId: batchId!, imported: totalImported, skipped: totalSkipped, errors: allErrors })
      setStep('done')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Import failed.')
      setStep('error')
    }
  }

  async function handleRollback(batchId: string) {
    if (!confirm('Roll back this import? All imported workouts will be deleted.')) return
    try {
      const res = await fetch(`/api/training/import/batch/${batchId}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('Rollback failed.')
      reset()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Rollback failed.')
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 md:px-8">
      <div className="mb-6 flex items-center gap-3">
        <button onClick={() => router.back()} className="text-zinc-400 hover:text-zinc-200 text-sm">← Back</button>
        <h1 className="text-xl font-black text-white">Import Workout History</h1>
      </div>

      {/* Step: Format selection */}
      {step === 'format' && (
        <div className="space-y-3">
          <p className="text-sm text-zinc-400 mb-4">Choose the app you are importing from.</p>
          {(Object.keys(FORMAT_LABELS) as Format[]).map(f => (
            <button
              key={f}
              onClick={() => { setFormat(f); setStep('upload') }}
              className="w-full text-left flex items-center justify-between rounded-2xl border border-zinc-700 bg-zinc-900 px-4 py-4 hover:border-emerald-500/60 transition-colors"
            >
              <div>
                <p className="font-bold text-white">{FORMAT_LABELS[f].name}</p>
                <p className="text-xs text-zinc-400 mt-0.5">{FORMAT_LABELS[f].hint}</p>
              </div>
              <ChevronRight className="size-4 text-zinc-500 shrink-0" />
            </button>
          ))}
        </div>
      )}

      {/* Step: Upload */}
      {step === 'upload' && format && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-zinc-700 bg-zinc-900 px-4 py-4">
            <p className="font-bold text-white mb-0.5">{FORMAT_LABELS[format].name}</p>
            <p className="text-xs text-zinc-400">{FORMAT_LABELS[format].hint}</p>
          </div>

          {format === 'hevy' && (
            <div>
              <p className="text-xs text-zinc-400 mb-1">Weight unit in your Hevy export</p>
              <div className="flex gap-2">
                {(['kg', 'lbs'] as WeightUnit[]).map(u => (
                  <button
                    key={u}
                    onClick={() => setUnit(u)}
                    className={`rounded-lg border px-4 py-1.5 text-sm font-medium transition-colors ${
                      weightUnit === u
                        ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400'
                        : 'border-zinc-700 text-zinc-400 hover:border-zinc-500'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
          )}

          <label className="block cursor-pointer">
            <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-zinc-700 bg-zinc-900/50 px-6 py-10 hover:border-emerald-500/60 transition-colors">
              <Upload className="size-8 text-zinc-500" />
              <div className="text-center">
                <p className="font-semibold text-white">Choose CSV file</p>
                <p className="text-xs text-zinc-500 mt-0.5">Max 10 MB</p>
              </div>
              {fileName && <p className="text-sm text-emerald-400 font-medium">{fileName}</p>}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={handleFileChange}
            />
          </label>

          {parseErrors.length > 0 && (
            <div className="rounded-xl border border-red-800/50 bg-red-950/30 px-4 py-3 space-y-1">
              {parseErrors.map((e, i) => (
                <p key={i} className="text-sm text-red-400">{e}</p>
              ))}
            </div>
          )}

          <button onClick={reset} className="text-xs text-zinc-500 hover:text-zinc-300">← Change format</button>
        </div>
      )}

      {/* Step: Preview */}
      {step === 'preview' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-emerald-700/40 bg-emerald-950/20 px-4 py-4">
            <p className="font-bold text-emerald-400">{workouts.length} workout{workouts.length !== 1 ? 's' : ''} found</p>
            <p className="text-xs text-zinc-400 mt-0.5">
              {[...new Set(workouts.flatMap(w => w.exercises.map(e => e.sourceName)))].length} unique exercises
            </p>
          </div>

          {warnings.length > 0 && (
            <div className="rounded-xl border border-amber-800/40 bg-amber-950/20 px-4 py-3 space-y-1">
              <p className="text-xs font-bold text-amber-400 mb-1">Parse warnings ({warnings.length})</p>
              {warnings.slice(0, 5).map((w, i) => (
                <p key={i} className="text-xs text-amber-400/80">{w}</p>
              ))}
              {warnings.length > 5 && (
                <p className="text-xs text-zinc-500">…and {warnings.length - 5} more</p>
              )}
            </div>
          )}

          <div className="space-y-2">
            <p className="text-xs font-bold text-zinc-400 uppercase tracking-widest">Sample</p>
            {workouts.slice(0, 5).map((w, i) => (
              <div key={i} className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3">
                <p className="font-semibold text-sm text-white">{w.title}</p>
                <p className="text-xs text-zinc-400">
                  {new Date(w.startedAt).toLocaleDateString()} · {w.exercises.length} exercise{w.exercises.length !== 1 ? 's' : ''} · {w.exercises.reduce((n, e) => n + e.sets.length, 0)} sets
                </p>
              </div>
            ))}
            {workouts.length > 5 && (
              <p className="text-xs text-zinc-500 px-1">…and {workouts.length - 5} more</p>
            )}
          </div>

          <Button onClick={handleResolve} className="w-full">
            Match exercises <ChevronRight className="size-4 ml-1" />
          </Button>
          <button onClick={reset} className="text-xs text-zinc-500 hover:text-zinc-300 w-full text-center">Start over</button>
        </div>
      )}

      {/* Step: Matching */}
      {step === 'matching' && (
        <div className="flex flex-col items-center gap-4 py-16">
          <Loader2 className="size-8 text-emerald-400 animate-spin" />
          <p className="text-zinc-400">Matching exercises…</p>
        </div>
      )}

      {/* Step: Confirm */}
      {step === 'confirm' && (
        <div className="space-y-5">
          {unmatched.length > 0 && (
            <div className="rounded-xl border border-amber-800/40 bg-amber-950/20 px-4 py-3 space-y-1">
              <p className="text-sm font-bold text-amber-400">
                <AlertTriangle className="inline size-4 mr-1 relative -top-px" />
                {unmatched.length} exercise{unmatched.length !== 1 ? 's' : ''} could not be matched
              </p>
              <p className="text-xs text-zinc-400">
                Sets for unmatched exercises will be skipped. You can still import everything else.
              </p>
              <div className="mt-2 space-y-0.5">
                {unmatched.slice(0, 8).map((n, i) => (
                  <p key={i} className="text-xs text-amber-400/70 font-mono">{n}</p>
                ))}
                {unmatched.length > 8 && <p className="text-xs text-zinc-500">…and {unmatched.length - 8} more</p>}
              </div>
            </div>
          )}

          {lowConf.length > 0 && (
            <div className="rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 space-y-1">
              <p className="text-sm font-bold text-zinc-300">
                {lowConf.length} exercise{lowConf.length !== 1 ? 's' : ''} matched with low confidence
              </p>
              <p className="text-xs text-zinc-400">Review these after import.</p>
            </div>
          )}

          <div className="rounded-2xl border border-zinc-700 bg-zinc-900 px-4 py-4 space-y-1">
            <p className="font-bold text-white">Ready to import</p>
            <p className="text-sm text-zinc-400">
              {workouts.filter(w => w.exercises.some(ex => ex.resolvedExerciseId)).length} workout{workouts.length !== 1 ? 's' : ''}
              {' · '}
              {workouts.reduce((n, w) => n + w.exercises.filter(ex => ex.resolvedExerciseId).length, 0)} exercises matched
            </p>
            <p className="text-xs text-zinc-500 mt-2">
              Imported workouts are marked as completed and will appear in your workout history.
              Personal records are updated where applicable.
              You can roll back this import at any time.
            </p>
          </div>

          <Button onClick={handleImport} className="w-full" disabled={workouts.every(w => !w.exercises.some(ex => ex.resolvedExerciseId))}>
            Import {workouts.filter(w => w.exercises.some(ex => ex.resolvedExerciseId)).length} workouts
          </Button>
          <button onClick={reset} className="text-xs text-zinc-500 hover:text-zinc-300 w-full text-center">Start over</button>
        </div>
      )}

      {/* Step: Importing */}
      {step === 'importing' && (
        <div className="flex flex-col items-center gap-4 py-16">
          <Loader2 className="size-8 text-emerald-400 animate-spin" />
          <p className="text-zinc-400">Importing workouts…</p>
          <p className="text-xs text-zinc-500">This may take a moment.</p>
        </div>
      )}

      {/* Step: Done */}
      {step === 'done' && summary && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-emerald-700/60 bg-emerald-950/20 px-6 py-8 flex flex-col items-center gap-3 text-center">
            <CheckCircle className="size-10 text-emerald-400" />
            <p className="text-xl font-black text-white">Import complete</p>
            <p className="text-sm text-zinc-300">
              {summary.imported} workout{summary.imported !== 1 ? 's' : ''} imported
              {summary.skipped > 0 ? `, ${summary.skipped} skipped` : ''}
            </p>
            {summary.errors.length > 0 && (
              <div className="w-full mt-2 rounded-xl border border-amber-800/40 bg-amber-950/20 px-3 py-2 text-left space-y-0.5">
                {summary.errors.slice(0, 5).map((e, i) => (
                  <p key={i} className="text-xs text-amber-400">{e}</p>
                ))}
              </div>
            )}
          </div>

          <Button onClick={() => router.push('/training')} className="w-full">
            Go to Training
          </Button>

          <button
            onClick={() => handleRollback(summary.batchId)}
            className="flex items-center gap-1.5 w-full justify-center text-xs text-zinc-500 hover:text-red-400 transition-colors"
          >
            <RotateCcw className="size-3.5" />
            Undo — roll back this import
          </button>
        </div>
      )}

      {/* Step: Error */}
      {step === 'error' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-red-800/50 bg-red-950/20 px-6 py-8 flex flex-col items-center gap-3 text-center">
            <X className="size-10 text-red-400" />
            <p className="text-xl font-black text-white">Import failed</p>
            {errorMsg && <p className="text-sm text-red-400">{errorMsg}</p>}
          </div>
          <Button onClick={reset} variant="secondary" className="w-full">
            Start over
          </Button>
        </div>
      )}
    </div>
  )
}
