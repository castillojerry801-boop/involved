'use client'

import { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Sparkles, ChevronDown, ChevronUp, Loader2, CheckCircle2, Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { INVOLVED_CATALOG } from '@/lib/trainer/involved-catalog'
import { notFound } from 'next/navigation'

interface Client {
  clientId:    string
  displayName: string | null
}

export default function CatalogProgramDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug }   = use(params)
  const program    = INVOLVED_CATALOG.find(p => p.slug === slug)

  const [clients, setClients]       = useState<Client[]>([])
  const [loadingClients, setLoadingClients] = useState(true)
  const [expanded, setExpanded]     = useState<Record<number, boolean>>(() =>
    Object.fromEntries(program?.days.map((_, i) => [i, true]) ?? [])
  )
  const [assignTarget, setAssignTarget] = useState('')
  const [assigning, setAssigning]   = useState(false)
  const [assigned, setAssigned]     = useState(false)
  const [assignError, setAssignError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/trainer/clients')
      .then(r => r.json())
      .then((d: { clients: Client[] }) => setClients(d.clients ?? []))
      .finally(() => setLoadingClients(false))
  }, [])

  if (!program) return notFound()

  async function handleAssign() {
    if (!assignTarget || !program) return
    setAssigning(true)
    setAssignError(null)
    const r = await fetch('/api/trainer/programs/catalog/assign', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ slug: program.slug, clientId: assignTarget }),
    })
    const d = await r.json() as { error?: string }
    if (!r.ok) {
      setAssignError(d.error ?? 'Failed to assign.')
      setAssigning(false)
      return
    }
    setAssigned(true)
    setAssignTarget('')
    setAssigning(false)
    setTimeout(() => setAssigned(false), 3000)
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 md:px-8">

      {/* Header */}
      <div className="mb-6 flex items-start gap-3 rounded-2xl border border-emerald-500 bg-zinc-900/80 backdrop-blur-sm px-5 py-4">
        <Link
          href="/trainer/programs"
          className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"
        >
          <ArrowLeft className="size-4 text-white" />
        </Link>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-black text-white">{program.name}</h1>
            <span className="flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
              <Sparkles className="size-2.5" /> Involved
            </span>
          </div>
          <div className="flex flex-wrap gap-2 mt-1.5">
            <Badge className="text-xs capitalize">{program.level}</Badge>
            <Badge variant="info" className="text-xs">{program.durationWeeks}w</Badge>
            <Badge variant="info" className="text-xs">{program.sessionsPerWeek}x/wk</Badge>
          </div>
          {program.description && (
            <p className="text-sm text-zinc-300 mt-2">{program.description}</p>
          )}
        </div>
      </div>

      {/* Assign to client */}
      <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 mb-6">
        <p className="text-xs font-semibold text-zinc-500 mb-2 flex items-center gap-1.5">
          <Users className="size-3.5" />
          Assign to a client
        </p>
        {loadingClients ? (
          <div className="flex justify-center py-2">
            <Loader2 className="size-4 animate-spin text-zinc-400" />
          </div>
        ) : clients.length === 0 ? (
          <p className="text-sm text-zinc-400">
            No active clients yet.{' '}
            <Link href="/trainer" className="text-emerald-600 hover:underline">Go to dashboard</Link>
          </p>
        ) : (
          <>
            <div className="flex gap-2">
              <select
                value={assignTarget}
                onChange={e => { setAssignTarget(e.target.value); setAssigned(false) }}
                className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-white focus:outline-none"
              >
                <option value="">Select client…</option>
                {clients.map(c => (
                  <option key={c.clientId} value={c.clientId}>
                    {c.displayName ?? c.clientId}
                  </option>
                ))}
              </select>
              <button
                onClick={handleAssign}
                disabled={assigning || !assignTarget || assigned}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2 text-sm font-bold hover:bg-emerald-700 disabled:opacity-40 transition-colors"
              >
                {assigned
                  ? <><CheckCircle2 className="size-4" /> Assigned!</>
                  : assigning
                  ? <><Loader2 className="size-4 animate-spin" /> Assigning…</>
                  : 'Assign'}
              </button>
            </div>
            {assignError && <p className="text-xs text-red-500 mt-2">{assignError}</p>}
            {assigned && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-2">
                Program assigned. The client will see it in their training plans.
              </p>
            )}
          </>
        )}
      </div>

      {/* Days preview */}
      <div className="space-y-4">
        {program.days.map((day, di) => (
          <div key={di} className="rounded-2xl border border-zinc-100 dark:border-zinc-800 overflow-hidden">
            <button
              onClick={() => setExpanded(prev => ({ ...prev, [di]: !prev[di] }))}
              className="flex w-full items-center justify-between px-4 py-3 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors"
            >
              <span className="font-semibold text-sm text-zinc-900 dark:text-white">{day.name}</span>
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <span>{day.exercises.length} exercise{day.exercises.length !== 1 ? 's' : ''}</span>
                {expanded[di] ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
              </div>
            </button>

            {expanded[di] && (
              <div className="divide-y divide-zinc-50 dark:divide-zinc-800">
                {day.exercises.map((ex, ei) => (
                  <div key={ei} className="px-4 py-3">
                    <div className="flex items-start justify-between mb-1">
                      <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                        {ei + 1}. {ex.exerciseId}
                      </p>
                      <span className="text-xs text-zinc-400">{ex.sets.length} sets</span>
                    </div>
                    {ex.notes && (
                      <p className="text-xs text-zinc-400 mb-1">{ex.notes}</p>
                    )}
                    <div className="space-y-1">
                      {ex.sets.map(s => (
                        <div key={s.setNumber} className="flex gap-4 text-xs text-zinc-500">
                          <span className="text-zinc-400 w-5">#{s.setNumber}</span>
                          {(s.targetRepsMin || s.targetRepsMax) && (
                            <span>{s.targetRepsMin ?? '?'}–{s.targetRepsMax ?? '?'} reps</span>
                          )}
                          {s.targetWeightKg && <span>{s.targetWeightKg} kg</span>}
                          {s.restSeconds && <span>{s.restSeconds}s rest</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
