/**
 * Workout history importer wizard.
 *
 * Steps: format → upload → preview → matching → review → confirm → importing → done | error
 *
 * Manual device verification required before release.
 * Golden path: Hevy CSV with 3 workouts, all exercises resolved.
 * Edge cases: unmatched exercises, custom exercise creation, rollback.
 */
'use client'

import { useState, useRef, useCallback, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Upload, CheckCircle, AlertTriangle, X, ChevronRight, RotateCcw, Loader2, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ImportedWorkout } from '@/lib/importers/types'
import type { ExerciseMeta } from '@/lib/exercises'
import { parse as parseHevy }     from '@/lib/importers/hevy'
import { parse as parseStrong }   from '@/lib/importers/strong'
import { parse as parseFitnotes } from '@/lib/importers/fitnotes'
import ExercisePicker from '@/components/training/ExercisePicker'
import { applyResolutions, makeChunks, canFinalize, type RecoveryBatch, type ExerciseResolution } from '@/lib/importers/wizard-logic'

type Format = 'hevy' | 'strong' | 'fitnotes'
type WeightUnit = 'kg' | 'lbs'
type Step = 'format' | 'upload' | 'preview' | 'matching' | 'review' | 'confirm' | 'importing' | 'done' | 'error'

type MatchKind = 'exact' | 'alias' | 'ambiguous' | 'none'
interface MatchCandidate { exerciseId: string; name: string; confidence: number }

interface MatchedExercise {
  sourceName: string
  resolvedExerciseId?: string
  resolvedName?: string
  matchKind?: MatchKind
  candidates?: MatchCandidate[]
  trackingType?: string
  sets: ImportedWorkout['exercises'][number]['sets']
}

interface MatchedWorkout extends Omit<ImportedWorkout, 'exercises'> {
  exercises: MatchedExercise[]
}

interface BatchSummary {
  batchId: string
  imported: number
  skipped: number
  conflicts: string[]
  prErrors: string[]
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
  const [fileName, setFileName]   = useState<string | null>(null)
  const [workouts, setWorkouts]   = useState<MatchedWorkout[]>([])
  const [warnings, setWarnings]   = useState<string[]>([])
  const [parseErrors, setParseErrors] = useState<string[]>([])

  // exercise review state
  const [reviewList, setReviewList]   = useState<string[]>([])  // source names needing review
  const [resolutions, setResolutions] = useState<Map<string, ExerciseResolution>>(new Map())
  const [creatingFor, setCreatingFor] = useState<string | null>(null)   // source name with open create form
  const [createName, setCreateName]   = useState('')
  const [createLoading, setCreateLoading] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  const [activeBatchId, setActiveBatchId] = useState<string | null>(null)
  const [summary, setSummary]     = useState<BatchSummary | null>(null)
  const [errorMsg, setErrorMsg]   = useState<string | null>(null)

  // ExercisePicker open for manual matching of a specific source exercise name
  const [pickingFor, setPickingFor] = useState<string | null>(null)

  const fileRef = useRef<HTMLInputElement>(null)
  const busy = useRef(false)
  const [recovering, setRecovering] = useState(false)
  const [recovery, setRecovery] = useState<RecoveryBatch | null>(null)
  const [recent, setRecent] = useState<RecoveryBatch[]>([])
  const plan = useRef<{ batchId: string; chunks: MatchedWorkout[][]; index: number; result: BatchSummary; initialized: boolean } | null>(null)

  async function recoverBatch(id: string) {
    setActiveBatchId(id)
    setStep('error')
    setRecovering(true)
    setRecovery(null)
    setErrorMsg(null)
    try {
      const response = await fetch(`/api/training/import/batch/${encodeURIComponent(id)}`, { cache: 'no-store' })
      if (!response.ok) throw new Error(response.status === 404 ? 'No saved import was found for this ID.' : 'Unable to verify the saved import. Please retry.')
      const { batch } = await response.json() as { batch: RecoveryBatch }
      setRecovery(batch)
    } catch (err) { setErrorMsg(err instanceof Error ? err.message : 'Unable to verify import.') }
    finally { setRecovering(false) }
  }

  function rememberBatch(id: string | null) {
    const url = new URL(window.location.href)
    if (id) url.searchParams.set('batchId', id)
    else url.searchParams.delete('batchId')
    window.history.replaceState(window.history.state, '', url)
  }

  useEffect(() => {
    const id = new URL(window.location.href).searchParams.get('batchId')
    if (id) void recoverBatch(id)
    else void fetch('/api/training/import/batch', { cache: 'no-store' })
      .then(async r => { if (r.ok) setRecent((await r.json()).batches) })
      .catch(() => {})
  }, [])

  const reset = useCallback(() => {
    rememberBatch(null)
    plan.current = null
    setRecovery(null)
    setStep('format')
    setFormat(null)
    setUnit('kg')
    setFileName(null)
    setWorkouts([])
    setWarnings([])
    setParseErrors([])
    setReviewList([])
    setResolutions(new Map())
    setCreatingFor(null)
    setCreateName('')
    setCreateError(null)
    setActiveBatchId(null)
    setSummary(null)
    setErrorMsg(null)
    setPickingFor(null)
    void fetch('/api/training/import/batch', { cache: 'no-store' }).then(async r => { if (r.ok) setRecent((await r.json()).batches) }).catch(() => {})
  }, [])

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file || !format) return

    if (file.size > 10 * 1024 * 1024) {
      setParseErrors(['File exceeds the 10 MB limit.'])
      return
    }

    setParseErrors([])
    setFileName(file.name)
    const reader = new FileReader()
    reader.onload = (evt) => {
      const text = evt.target?.result as string
      if (!text || text.includes('\0')) { setParseErrors(['Could not read a valid CSV file.']); return }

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
      if (!parsed.length || parsed.length > 5000) { setParseErrors(['Import between 1 and 5,000 workouts per file.']); return }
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
      const matches: Record<string, { kind: MatchKind; candidates: MatchCandidate[] }> = Object.create(null)
      for (let offset = 0; offset < names.length; offset += 500) {
      const res = await fetch('/api/training/import/resolve-exercises', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ names: names.slice(offset, offset + 500) }),
      })
      if (!res.ok) throw new Error('Exercise matching failed.')
      Object.assign(matches, (await res.json()).matches)
      }

      const needsReview: string[] = []
      const initialResolutions = new Map<string, ExerciseResolution>()

      const resolved: MatchedWorkout[] = workouts.map(w => ({
        ...w,
        exercises: w.exercises.map(ex => {
          const m = matches[ex.sourceName] ?? { kind: 'none' as const, candidates: [] }
          if ((m.kind === 'exact' || m.kind === 'alias') && m.candidates.length === 1 && m.candidates[0].confidence >= 0.85) {
            // Unambiguous match — auto-confirm
            initialResolutions.set(ex.sourceName, {
              action: 'confirmed',
              resolvedExerciseId: m.candidates[0]?.exerciseId,
              resolvedName: m.candidates[0]?.name,
            })
          } else {
            // ambiguous or none — always requires user decision, never auto-select
            if (!needsReview.includes(ex.sourceName)) needsReview.push(ex.sourceName)
          }
          return {
            ...ex,
            matchKind: m.candidates.length && needsReview.includes(ex.sourceName) ? 'ambiguous' : m.kind,
            candidates: m.candidates,
            resolvedExerciseId: undefined,
            resolvedName: undefined,
          }
        }),
      }))

      setResolutions(initialResolutions)

      if (needsReview.length > 0) {
        setWorkouts(resolved)
        setReviewList(needsReview)
        setStep('review')
      } else {
        // All exercises auto-confirmed — apply initialResolutions directly to workouts
        // before advancing to confirm so that resolvedExerciseId is populated.
        setWorkouts(applyResolutions(resolved, initialResolutions))
        setStep('confirm')
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Matching failed.')
      setStep('error')
    }
  }

  function setResolution(sourceName: string, resolution: ExerciseResolution) {
    setResolutions(prev => new Map(prev).set(sourceName, resolution))
  }

  async function handleCreateCustomExercise(sourceName: string) {
    const name = createName.trim()
    if (!name) return
    setCreateLoading(true)
    setCreateError(null)
    try {
      const res = await fetch('/api/custom-exercises', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string }
        throw new Error(err.error ?? 'Failed to create exercise.')
      }
      const { exercise } = await res.json() as { exercise: { id: string; name: string } }
      setResolution(sourceName, { action: 'created', resolvedExerciseId: exercise.id, resolvedName: exercise.name })
      setCreatingFor(null)
      setCreateName('')
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create exercise.')
    } finally {
      setCreateLoading(false)
    }
  }

  const allReviewResolved = reviewList.every(name => resolutions.has(name))

  function applyResolutionsAndConfirm() {
    setWorkouts(applyResolutions(workouts, resolutions))
    setStep('confirm')
  }

  async function handleImport() {
    if (busy.current || !format) return
    busy.current = true
    setErrorMsg(null)
    setRecovery(null)
    setStep('importing')
    try {
      if (!plan.current) {
        const chunks = makeChunks(workouts)
        if (!chunks.length) throw new Error('No confirmed exercises to import.')
        const batchId = crypto.randomUUID()
        const result = { batchId, imported: 0, skipped: 0, conflicts: [], prErrors: [], errors: [] }
        plan.current = { batchId, chunks, index: 0, result, initialized: false }
        // Save identity synchronously before the first network request.
        rememberBatch(batchId)
        setActiveBatchId(batchId)
      }
      const p = plan.current
      const totalWorkouts = p.chunks.reduce((n, chunk) => n + chunk.length, 0)
      if (!p.initialized) {
        const res = await fetch('/api/training/import/batch', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ format, batchId: p.batchId, initialize: true, totalWorkouts }),
        })
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Unable to initialize import.')
        p.initialized = true
      }
      while (p.index < p.chunks.length) {
        const res = await fetch('/api/training/import/batch', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ format, batchId: p.batchId, chunkIndex: p.index, workouts: p.chunks[p.index] }),
        })
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Import request failed.')
        const data = await res.json() as BatchSummary
        p.result.imported += data.imported
        p.result.skipped += data.skipped
        p.result.conflicts.push(...data.conflicts)
        p.result.prErrors.push(...data.prErrors)
        p.result.errors.push(...data.errors)
        p.index++
      }
      const patch = await fetch(`/api/training/import/batch/${p.batchId}`, {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'completed' }),
      })
      if (!patch.ok) throw new Error((await patch.json().catch(() => ({}))).error ?? 'Unable to finalize import.')
      setSummary({ ...p.result })
      plan.current = null
      setStep('done')
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Import interrupted.'
      if (plan.current) await recoverBatch(plan.current.batchId)
      setErrorMsg(detail)
      setStep('error')
    } finally { busy.current = false }
  }

  async function handleFinalize(id: string) {
    if (busy.current) return
    busy.current = true
    setRecovering(true)
    try {
      const res = await fetch(`/api/training/import/batch/${id}`, {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'completed' }),
      })
      if (!res.ok) throw new Error('Unable to finalize. Retry after checking the import.')
      await recoverBatch(id)
    } catch (err) { setErrorMsg(err instanceof Error ? err.message : 'Unable to finalize.') }
    finally { busy.current = false; setRecovering(false) }
  }

  async function handleRollback(batchId: string) {
    if (busy.current || !confirm('Undo this import? Only workouts created in this batch will be deleted.')) return
    busy.current = true
    setRecovering(true)
    setErrorMsg(null)
    try {
      let remaining: number
      do {
        const res = await fetch(`/api/training/import/batch/${batchId}`, { method: 'DELETE' })
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Undo interrupted.')
        const data = await res.json()
        if (!Number.isInteger(data.remaining) || data.remaining < 0) throw new Error('Cannot confirm undo status.')
        remaining = data.remaining
      } while (remaining > 0)
      reset()
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Undo interrupted.'
      await recoverBatch(batchId)
      setErrorMsg(detail)
    } finally { busy.current = false; setRecovering(false) }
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
          {recent.length > 0 && <div className="space-y-2 pb-3">
            <p className="text-sm font-bold text-zinc-300">Recent imports</p>
            {recent.filter(b => b.status !== 'rolled_back').slice(0, 10).map(b =>
              <button key={b.id} className="block w-full rounded-xl border border-zinc-700 px-3 py-2 text-left text-sm text-zinc-200"
                onClick={() => { rememberBatch(b.id); void recoverBatch(b.id) }}>
                {b.source} · {b.importedCount} imported · {b.status.replaceAll('_', ' ')}
              </button>)}
          </div>}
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

          {(format === 'hevy' || format === 'strong') && (
            <div>
              <p className="text-xs text-zinc-400 mb-1">Weight unit in your {FORMAT_LABELS[format].name} export</p>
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

      {/* Step: Review — resolve unmatched / low-confidence exercises */}
      {step === 'review' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-amber-800/40 bg-amber-950/20 px-4 py-3">
            <p className="text-sm font-bold text-amber-400">
              <AlertTriangle className="inline size-4 mr-1 relative -top-px" />
              {reviewList.length} exercise{reviewList.length !== 1 ? 's' : ''} need review
            </p>
            <p className="text-xs text-zinc-400 mt-1">
              Confirm each match, skip the exercise, or create a new custom exercise before continuing.
            </p>
          </div>

          <div className="space-y-3">
            {reviewList.map(sourceName => {
              const exercise = workouts.flatMap(w => w.exercises).find(ex => ex.sourceName === sourceName)
              const resolution = resolutions.get(sourceName)
              const isResolved = resolution !== undefined
              const candidates = exercise?.candidates ?? []
              const isAmbiguous = exercise?.matchKind === 'ambiguous'
              const isCreatingThis = creatingFor === sourceName
              const isPickingThis  = pickingFor === sourceName

              return (
                <div key={sourceName} className={`rounded-2xl border px-4 py-4 transition-colors ${isResolved ? 'border-emerald-700/40 bg-emerald-950/10' : 'border-zinc-700 bg-zinc-900'}`}>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <p className="font-semibold text-sm text-white font-mono">{sourceName}</p>
                      {isAmbiguous && candidates.length > 0 && (
                        <p className="text-xs text-amber-400 mt-0.5">
                          {candidates.length} possible match{candidates.length !== 1 ? 'es' : ''} — choose one below
                        </p>
                      )}
                      {!isAmbiguous && candidates.length === 0 && (
                        <p className="text-xs text-zinc-500 mt-0.5">No match found in catalog</p>
                      )}
                    </div>
                    {isResolved && (
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${
                        resolution!.action === 'skipped'
                          ? 'bg-zinc-800 text-zinc-400'
                          : 'bg-emerald-900/60 text-emerald-400'
                      }`}>
                        {resolution!.action === 'confirmed' ? `✓ ${resolution!.resolvedName}` :
                         resolution!.action === 'created'   ? `✓ Created` :
                         'Skipped'}
                      </span>
                    )}
                  </div>

                  {/* Ambiguous: show candidate list — user must explicitly choose */}
                  {!isResolved && !isCreatingThis && !isPickingThis && isAmbiguous && (
                    <div className="space-y-2 mb-3">
                      {candidates.map(c => (
                        <button
                          key={c.exerciseId}
                          onClick={() => setResolution(sourceName, {
                            action: 'confirmed',
                            resolvedExerciseId: c.exerciseId,
                            resolvedName: c.name,
                          })}
                          className="w-full text-left flex items-center justify-between rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm hover:border-emerald-600/60 transition-colors"
                        >
                          <span className="text-zinc-100">{c.name}</span>
                          <span className="text-xs text-zinc-500 shrink-0 ml-2">{Math.round(c.confidence * 100)}%</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {!isResolved && !isCreatingThis && !isPickingThis && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => setPickingFor(sourceName)}
                        className="flex items-center gap-1 rounded-lg border border-zinc-600 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-400 transition-colors"
                      >
                        <Search className="size-3" />
                        Search catalog
                      </button>
                      <button
                        onClick={() => { setCreatingFor(sourceName); setCreateName(sourceName); setCreateError(null) }}
                        className="flex items-center gap-1 rounded-lg border border-zinc-600 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-400 transition-colors"
                      >
                        <Plus className="size-3" />
                        Create custom
                      </button>
                      <button
                        onClick={() => setResolution(sourceName, { action: 'skipped' })}
                        className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
                      >
                        Skip
                      </button>
                    </div>
                  )}

                  {/* Inline custom exercise creation form */}
                  {isCreatingThis && (
                    <div className="space-y-2 mt-1">
                      <input
                        type="text"
                        value={createName}
                        onChange={e => setCreateName(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') handleCreateCustomExercise(sourceName) }}
                        placeholder="Custom exercise name"
                        className="w-full rounded-lg border border-zinc-600 bg-zinc-800 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                        autoFocus
                      />
                      {createError && <p className="text-xs text-red-400">{createError}</p>}
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => handleCreateCustomExercise(sourceName)}
                          disabled={createLoading || !createName.trim()}
                          className="flex-1"
                        >
                          {createLoading ? <Loader2 className="size-3.5 animate-spin" /> : 'Create'}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => { setCreatingFor(null); setCreateName(''); setCreateError(null) }}
                          disabled={createLoading}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Change button for resolved items */}
                  {isResolved && (
                    <button
                      onClick={() => {
                        setResolutions(prev => { const m = new Map(prev); m.delete(sourceName); return m })
                        setCreatingFor(null)
                        setPickingFor(null)
                      }}
                      className="text-xs text-zinc-500 hover:text-zinc-300 mt-2"
                    >
                      Change
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          {/* ExercisePicker modal for manual catalog search */}
          {pickingFor !== null && (
            <ExercisePicker
              initialQuery={pickingFor}
              title={`Match "${pickingFor}"`}
              selectionMode="swap"
              onSelect={(exercise: ExerciseMeta) => {
                setResolution(pickingFor, {
                  action: 'confirmed',
                  resolvedExerciseId: exercise.id,
                  resolvedName: exercise.name,
                })
                setPickingFor(null)
              }}
              onClose={() => setPickingFor(null)}
            />
          )}

          <Button
            onClick={applyResolutionsAndConfirm}
            className="w-full"
            disabled={!allReviewResolved}
          >
            {allReviewResolved ? 'Continue' : `Resolve ${reviewList.filter(n => !resolutions.has(n)).length} remaining`}
            <ChevronRight className="size-4 ml-1" />
          </Button>
          <button onClick={reset} className="text-xs text-zinc-500 hover:text-zinc-300 w-full text-center">Start over</button>
        </div>
      )}

      {/* Step: Confirm */}
      {step === 'confirm' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-zinc-700 bg-zinc-900 px-4 py-4 space-y-1">
            <p className="font-bold text-white">Ready to import</p>
            <p className="text-sm text-zinc-400">
              {workouts.filter(w => w.exercises.some(ex => ex.resolvedExerciseId)).length} workout{workouts.length !== 1 ? 's' : ''}
              {' · '}
              {workouts.reduce((n, w) => n + w.exercises.filter(ex => ex.resolvedExerciseId).length, 0)} exercises matched
            </p>
            {workouts.some(w => w.exercises.some(ex => !ex.resolvedExerciseId)) && (
              <p className="text-xs text-zinc-500 mt-1">
                Sets for skipped exercises will not be imported.
              </p>
            )}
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
            {summary.conflicts.length > 0 && (
              <div className="w-full mt-2 rounded-xl border border-amber-800/40 bg-amber-950/20 px-3 py-2 text-left space-y-1">
                <p className="text-xs font-bold text-amber-400">
                  {summary.conflicts.length} workout{summary.conflicts.length !== 1 ? 's' : ''} skipped — data changed since last import
                </p>
                <p className="text-xs text-zinc-400">These workouts already exist but their exercise data differs. Re-import after rolling back the original import to update them.</p>
              </div>
            )}
            {summary.prErrors.length > 0 && (
              <div className="w-full mt-2 rounded-xl border border-amber-800/40 bg-amber-950/20 px-3 py-2 text-left space-y-0.5">
                <p className="text-xs font-bold text-amber-400">PR reconciliation warnings</p>
                {summary.prErrors.slice(0, 3).map((e, i) => (
                  <p key={i} className="text-xs text-amber-400/80">{e}</p>
                ))}
              </div>
            )}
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
            disabled={recovering}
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
            <p className="text-xl font-black text-white">{recovery?.status === 'completed' ? 'Import complete' : 'Review import'}</p>
            {recovering && <p className="text-sm text-zinc-300">Checking saved import…</p>}
            {recovery && <p className="text-sm text-zinc-300">
              {recovery.status.replaceAll('_', ' ')} · {recovery.importedCount} imported · {recovery.skippedCount} skipped · {recovery.totalWorkouts} requested
              {recovery.errorCount ? ` · ${recovery.errorCount} conflicts` : ''}
            </p>}
            {errorMsg && <p className="text-sm text-red-400">{errorMsg}</p>}
          </div>
          <Button onClick={() => router.push('/training')} className="w-full">View Training History</Button>
          {activeBatchId && !recovering && <>
            <Button variant="secondary" onClick={() => recoverBatch(activeBatchId)} className="w-full">Refresh saved status</Button>
            {recovery && canFinalize(recovery) && <Button onClick={() => handleFinalize(activeBatchId)} className="w-full">Finish import</Button>}
            {plan.current && (!recovery || recovery.status === 'processing') && <Button onClick={handleImport} className="w-full">Retry import</Button>}
            {recovery && recovery.status !== 'rolled_back' && <Button variant="secondary" onClick={() => handleRollback(activeBatchId)} className="w-full">Undo this import</Button>}
            {recovery?.status === 'processing' && !canFinalize(recovery) && !plan.current && <p className="text-sm text-zinc-400">To restart an incomplete import after leaving this page, undo this batch and select the CSV again. Your file is not stored in the browser.</p>}
          </>}
          <Button disabled={recovering} onClick={reset} variant="secondary" className="w-full">Start over</Button>

        </div>
      )}
    </div>
  )
}
