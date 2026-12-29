'use client'

import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { PageHeader } from '@/components/layout/PageHeader'
import { Search, Plus, X, Loader2, Calendar, Dumbbell, Sparkles, Link2, Unlink } from 'lucide-react'
import { ExerciseMedia } from '@/components/training/ExerciseMedia'
import { addGroupedExercise, cleanGroups, groupId, groupLabel, toggleLink } from '@/lib/training/groups'
import { GenerateWorkoutModal } from '@/components/v/GenerateWorkoutModal'

interface Exercise {
  id: string
  name: string
  bodyPart: string
  equipment: string
  target: string
}

interface SelectedExercise {
  exerciseId: string
  name: string
  equipment: string
  bodyPart: string
  sequencingGroup?: string | null
  targetSets: number
  targetReps: number | null
}

function LogWorkoutForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const isPlanMode = searchParams.get('mode') === 'plan'

  const [title, setTitle] = useState('')
  const [scheduledDate, setScheduledDate] = useState(() => {
    const d = new Date()
    return d.toISOString().slice(0, 10)
  })
  const [selected, setSelected] = useState<SelectedExercise[]>([])
  const [pairWith, setPairWith] = useState<string | null>(null)
  const [saveError, setSaveError] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Exercise[]>([])
  const [searching, setSearching] = useState(false)
  const [saving, setSaving] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [showGenerateModal, setShowGenerateModal] = useState(false)

  // Load exercises from static library
  useEffect(() => {
    if (!showSearch) return
    const request = new AbortController()
    const t = setTimeout(async () => {
      setSearching(true)
      try {
        const params = new URLSearchParams({ q: query, limit: '20' })
        const res = await fetch(`/api/training/exercises?${params}`, { signal: request.signal })
        if (res.ok) {
          const data = await res.json() as { exercises: Exercise[] }
          if (!request.signal.aborted) setResults(data.exercises ?? [])
        }
      } catch { /* ignore */ } finally {
        if (!request.signal.aborted) setSearching(false)
      }
    }, 200)
    return () => { clearTimeout(t); request.abort() }
  }, [query, showSearch])

  const addExercise = (ex: Exercise) => {
    if (selected.some(s => s.exerciseId === ex.id)) return
    const item: SelectedExercise = {
      exerciseId: ex.id,
      name: ex.name,
      equipment: ex.equipment,
      bodyPart: ex.bodyPart,
      targetSets: 3,
      targetReps: ex.equipment.toLowerCase().includes('body weight') ? null : 10,
    }
    const newId = 'fit-' + crypto.randomUUID()
    setSelected(prev => {
      if (prev.some(row => row.exerciseId === ex.id)) return prev
      const index = prev.findIndex(row => row.exerciseId === pairWith)
      return pairWith && index >= 0 ? addGroupedExercise(prev, index, item, newId) : [...prev, item]
    })
    setPairWith(null)
    setSearching(false)
    setShowSearch(false)
    setQuery('')
  }

  const removeExercise = (id: string) => setSelected(prev => cleanGroups(prev.filter(e => e.exerciseId !== id)))
  const updateSets = (id: string, val: number) => setSelected(prev => prev.map(e => e.exerciseId === id ? { ...e, targetSets: val } : e))
  const updateReps = (id: string, val: number | null) => setSelected(prev => prev.map(e => e.exerciseId === id ? { ...e, targetReps: val } : e))

  const openSearch = (anchor: string | null = null) => {
    setPairWith(anchor)
    setSearching(false)
    setQuery('')
    if (!showSearch || query) setResults([])
    setShowSearch(true)
  }
  const closeSearch = () => { setSearching(false); setShowSearch(false); setPairWith(null); setQuery('') }

  const handleSave = async () => {
    const workoutTitle = title.trim() || (selected.length > 0
      ? selected.slice(0, 2).map(e => e.name.split(' ')[0]).join(' + ')
      : 'My Workout')

    setSaving(true)
    setSaveError('')
    try {
      const res = await fetch('/api/workouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: workoutTitle,
          scheduledDate,
          startNow: !isPlanMode,
          source: 'manual',
          exercises: selected.map((ex, idx) => ({
            exerciseId: ex.exerciseId,
            order: idx,
            sequencingGroup: groupId(ex),
            targetSets: ex.targetSets,
            sets: Array.from({ length: ex.targetSets }, (_, i) => ({
              setNumber: i + 1,
              targetReps: ex.targetReps ?? undefined,
            })),
          })),
        }),
      })
      if (!res.ok) { const data = await res.json().catch(() => ({})); throw new Error(data.error ?? 'Could not save your workout. Try again.') }
      const data = await res.json() as { workout: { id: string } }
      router.push(isPlanMode ? '/training' : `/training/workout/${data.workout.id}`)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save your workout. Try again.')
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 md:px-8">

      <PageHeader title={isPlanMode ? 'Plan a Workout' : 'Log a Workout'} backHref="/training">
        {!isPlanMode && (
          <button
            onClick={() => setShowGenerateModal(true)}
            className="flex items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-900 hover:opacity-90 transition-opacity"
          >
            <Sparkles className="size-3" />
            Generate with V
          </button>
        )}
      </PageHeader>
      <GenerateWorkoutModal open={showGenerateModal} onOpenChange={setShowGenerateModal} />
      <Link
        href={isPlanMode ? '/training/choose-workout?mode=plan' : '/training/choose-workout'}
        className="mb-5 inline-flex rounded-xl border border-zinc-200 px-4 py-2 text-sm font-semibold dark:border-zinc-700"
      >
        Use an existing workout
      </Link>

      {/* Workout title */}
      <div className="mb-4">
        <input
          type="text"
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="Workout name (optional)"
          className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-3 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
        />
      </div>

      {/* Date picker */}
      <div className="mb-6 flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-3">
        <Calendar className="size-4 text-zinc-400 shrink-0" />
        <input
          type="date"
          value={scheduledDate}
          onChange={e => setScheduledDate(e.target.value)}
          className="flex-1 bg-transparent text-sm text-zinc-900 dark:text-white focus:outline-none"
        />
      </div>

      {/* Selected exercises */}
      {selected.length > 0 && (
        <div className="mb-4 flex flex-col gap-2">
          {selected.map((ex, idx) => {
            const group = groupId(ex)
            const members = group ? selected.filter(row => groupId(row) === group) : []
            const linked = !!group && group === groupId(selected[idx - 1])
            return (
            <div key={ex.exerciseId} className={`rounded-xl border bg-white dark:bg-zinc-900 p-3 ${group ? 'border-emerald-500/50' : 'border-zinc-100 dark:border-zinc-800'}`}>
              {group && <p className="mb-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">{groupLabel(members.length)} · {members.indexOf(ex) + 1}/{members.length}</p>}
              <div className="flex items-center gap-3">
                <div className="size-10 shrink-0 rounded-lg bg-zinc-50 dark:bg-zinc-800 overflow-hidden">
                  <ExerciseMedia exerciseId={ex.exerciseId} exerciseName={ex.name} className="h-full w-full" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{ex.name}</p>
                  <p className="text-xs text-zinc-400">{ex.bodyPart} · {ex.equipment}</p>
                </div>
                <button disabled={saving} onClick={() => { if (pairWith === ex.exerciseId) closeSearch(); removeExercise(ex.exerciseId) }} className="size-6 flex items-center justify-center text-zinc-300 hover:text-red-400 transition-colors">
                  <X className="size-4" />
                </button>
              </div>

              {/* Set/rep targets */}
              <div className="mt-2 flex items-center gap-3 pl-[52px]">
                <label className="flex items-center gap-1.5 text-xs text-zinc-500">
                  Sets
                  <input
                    type="number"
                    min={1} max={10}
                    value={ex.targetSets}
                    onChange={e => updateSets(ex.exerciseId, parseInt(e.target.value) || 1)}
                    className="w-12 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1 text-center text-sm text-zinc-900 dark:text-white focus:outline-none"
                  />
                </label>
                {!ex.equipment.toLowerCase().includes('body weight') && (
                  <label className="flex items-center gap-1.5 text-xs text-zinc-500">
                    Reps
                    <input
                      type="number"
                      min={1} max={100}
                      value={ex.targetReps ?? ''}
                      placeholder="—"
                      onChange={e => updateReps(ex.exerciseId, parseInt(e.target.value) || null)}
                      className="w-12 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1 text-center text-sm text-zinc-900 dark:text-white focus:outline-none"
                    />
                  </label>
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button type="button" disabled={saving} onClick={() => openSearch(ex.exerciseId)}
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-2.5 py-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  <Link2 className="size-4" /> {group ? 'Add to group' : 'Add superset partner'}
                </button>
                {idx > 0 && (
                  <button type="button" disabled={saving} onClick={() => {
                    const id = 'fit-' + crypto.randomUUID()
                    setSelected(current => toggleLink(current, idx, id))
                  }} className="flex items-center gap-1.5 px-1 py-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {linked ? <Unlink className="size-3.5" /> : <Link2 className="size-3.5" />}
                    {linked ? 'Unlink from previous' : 'Superset with previous'}
                  </button>
                )}
              </div>
            </div>
          )})}
        </div>
      )}

      {/* Add exercise */}
      {!showSearch ? (
        <button
          onClick={() => openSearch()}
          className="mb-6 flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-zinc-200 dark:border-zinc-700 py-4 text-sm font-medium text-zinc-500 hover:border-zinc-300 hover:text-zinc-700 dark:hover:border-zinc-600 dark:hover:text-zinc-300 transition-colors"
        >
          <Plus className="size-4" />
          Add exercise
        </button>
      ) : (
        <div className="mb-6 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 overflow-hidden">
          {pairWith && <p className="px-3 pt-3 text-xs font-semibold text-emerald-600 dark:text-emerald-400">Pair with {selected.find(row => row.exerciseId === pairWith)?.name}</p>}
          <div className="flex items-center gap-2 px-3 py-2 border-b border-zinc-100 dark:border-zinc-800">
            <Search className="size-4 text-zinc-400 shrink-0" />
            <input
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search exercises..."
              className="flex-1 bg-transparent text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none"
            />
            {searching && <Loader2 className="size-4 animate-spin text-zinc-400 shrink-0" />}
            <button onClick={closeSearch} className="text-zinc-400 hover:text-zinc-600">
              <X className="size-4" />
            </button>
          </div>
          <div className="max-h-64 overflow-y-auto">
            {results.map(ex => (
              <button
                key={ex.id}
                onClick={() => addExercise(ex)}
                disabled={saving || selected.some(row => row.exerciseId === ex.id)}
                className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors text-left"
              >
                <div className="size-8 shrink-0 rounded-lg bg-zinc-50 dark:bg-zinc-800 overflow-hidden">
                  <ExerciseMedia exerciseId={ex.id} exerciseName={ex.name} className="h-full w-full" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-900 dark:text-white truncate">{ex.name}</p>
                  <p className="text-xs text-zinc-400">{ex.bodyPart} · {ex.equipment}</p>
                </div>
                {selected.some(s => s.exerciseId === ex.id) && (
                  <span className="ml-auto text-xs text-emerald-500 shrink-0">Added</span>
                )}
              </button>
            ))}
            {!searching && results.length === 0 && query && (
              <p className="px-3 py-4 text-center text-sm text-zinc-400">No exercises found for &quot;{query}&quot;</p>
            )}
            {!query && results.length === 0 && (
              <p className="px-3 py-4 text-center text-sm text-zinc-400">Type to search 1,394 exercises</p>
            )}
          </div>
        </div>
      )}

      {/* Empty state */}
      {selected.length === 0 && !showSearch && (
        <div className="mb-6 flex flex-col items-center py-8 text-center">
          <Dumbbell className="size-8 text-zinc-200 dark:text-zinc-700 mb-2" />
          <p className="text-sm text-zinc-400">Add exercises to build your workout</p>
        </div>
      )}

      {saveError && <p role="alert" className="mb-3 text-sm text-red-500">{saveError}</p>}
      {/* Save button */}
      <button
        onClick={handleSave}
        disabled={saving}
        className="w-full flex items-center justify-center gap-2 rounded-2xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 py-4 font-black text-base hover:opacity-90 transition-opacity disabled:opacity-50"
      >
        {saving && <Loader2 className="size-5 animate-spin" />}
        {isPlanMode ? 'Save Workout Plan' : selected.length > 0 ? 'Start Workout' : 'Start Empty Workout'}
      </button>
    </div>
  )
}

export default function LogPage() {
  return (
    <Suspense fallback={<div className="flex h-screen items-center justify-center"><Loader2 className="size-6 animate-spin text-zinc-400" /></div>}>
      <LogWorkoutForm />
    </Suspense>
  )
}
