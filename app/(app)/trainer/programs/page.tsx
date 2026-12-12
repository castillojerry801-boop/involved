'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Trash2, Plus, Sparkles, ChevronRight, Search, Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { getCatalogSummaries, type CatalogSummary } from '@/lib/trainer/involved-catalog'
import { cn } from '@/lib/utils'

const CATALOG_SUMMARIES = getCatalogSummaries()

interface TrainerProgram {
  id:              string
  name:            string
  description:     string | null
  level:           string | null
  durationWeeks:   number | null
  sessionsPerWeek: number | null
  isArchived:      boolean
  _count:          { assignments: number }
  days:            Array<{ id: string; name: string }>
}

// ─── Catalog row (Involved Programs tab) ──────────────────────────────────────

function CatalogRow({ program }: { program: CatalogSummary }) {
  return (
    <Link href={`/trainer/programs/catalog/${program.slug}`}>
      {/* Mobile: compact row */}
      <div className="flex items-center gap-3 p-3 md:hidden rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-emerald-400 dark:hover:border-emerald-600 transition-colors">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-900/20">
          <Sparkles className="size-3.5 text-emerald-600 dark:text-emerald-400" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{program.name}</p>
          <p className="text-xs text-zinc-400">
            {[
              program.durationWeeks ? `${program.durationWeeks}w` : null,
              `${program.sessionsPerWeek}x/week`,
              program.category,
            ].filter(Boolean).join(' · ')}
          </p>
        </div>
        <ChevronRight className="size-4 shrink-0 text-zinc-300" />
      </div>

      {/* Desktop: card */}
      <div className="hidden md:flex md:flex-col gap-2 rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 hover:border-emerald-400 dark:hover:border-emerald-600 transition-colors h-full">
        <div className="flex items-start gap-2">
          <p className="flex-1 font-semibold text-zinc-900 dark:text-white leading-snug">{program.name}</p>
          <span className="shrink-0 flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-900/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
            <Sparkles className="size-2.5" /> Involved
          </span>
        </div>
        <Badge className="text-xs capitalize w-fit">{program.category}</Badge>
        {program.summary && (
          <p className="text-xs text-zinc-500 line-clamp-2 flex-1">{program.summary}</p>
        )}
        <div className="flex gap-3 text-xs text-zinc-500 mt-auto pt-1">
          {program.durationWeeks && <span>{program.durationWeeks}w</span>}
          <span>{program.sessionsPerWeek}x/week</span>
        </div>
      </div>
    </Link>
  )
}

// ─── My Program row ────────────────────────────────────────────────────────────

function ProgramRow({
  program,
  onDelete,
  deleting,
}: {
  program:  TrainerProgram
  onDelete: (e: React.MouseEvent) => void
  deleting: boolean
}) {
  const meta = [
    program.durationWeeks ? `${program.durationWeeks}w` : null,
    program.sessionsPerWeek ? `${program.sessionsPerWeek}x/week` : null,
    `${program.days.length} day${program.days.length !== 1 ? 's' : ''}`,
    `${program._count.assignments} assigned`,
  ].filter(Boolean).join(' · ')

  return (
    <Link href={`/trainer/programs/${program.id}`} className="group block">
      {/* Mobile row */}
      <div className="flex items-center gap-3 p-3 md:hidden rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 group-hover:border-emerald-400 dark:group-hover:border-emerald-600 transition-colors">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{program.name}</p>
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            {program.level && (
              <Badge className="text-[10px] capitalize py-0 px-1.5 leading-4">{program.level}</Badge>
            )}
            <span className="text-xs text-zinc-400">{meta}</span>
          </div>
        </div>
        <button
          onClick={onDelete}
          disabled={deleting}
          className="flex size-7 shrink-0 items-center justify-center rounded-lg text-zinc-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-40"
          aria-label="Delete program"
        >
          {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
        </button>
        <ChevronRight className="size-4 shrink-0 text-zinc-300" />
      </div>

      {/* Desktop card */}
      <div className="hidden md:flex md:flex-col gap-2 rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 group-hover:border-emerald-400 dark:group-hover:border-emerald-600 transition-colors h-full relative">
        <button
          onClick={onDelete}
          disabled={deleting}
          className="absolute top-3 right-3 flex size-7 items-center justify-center rounded-lg text-zinc-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-40"
          aria-label="Delete program"
        >
          {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
        </button>
        <p className="font-semibold text-zinc-900 dark:text-white leading-snug pr-8">{program.name}</p>
        {program.level && (
          <Badge className="text-xs capitalize w-fit">{program.level}</Badge>
        )}
        {program.description && (
          <p className="text-xs text-zinc-500 line-clamp-2 flex-1">{program.description}</p>
        )}
        <div className="flex gap-3 text-xs text-zinc-500 mt-auto pt-1 flex-wrap">
          {program.durationWeeks && <span>{program.durationWeeks}w</span>}
          {program.sessionsPerWeek && <span>{program.sessionsPerWeek}x/week</span>}
          <span>{program.days.length} day{program.days.length !== 1 ? 's' : ''}</span>
          <span className="ml-auto flex items-center gap-1">
            {program._count.assignments} assigned
            <ChevronRight className="size-3 text-zinc-300" />
          </span>
        </div>
      </div>
    </Link>
  )
}

// ─── Page ──────────────────────────────────────────────────────────────────────

export default function TrainerProgramsPage() {
  const [programs, setPrograms] = useState<TrainerProgram[]>([])
  const [loading, setLoading]   = useState(true)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [tab, setTab]           = useState<'mine' | 'involved'>('mine')
  const [query, setQuery]       = useState('')

  useEffect(() => {
    fetch('/api/trainer/programs')
      .then(r => r.json())
      .then(d => setPrograms(d.programs ?? []))
      .finally(() => setLoading(false))
  }, [])

  async function handleDelete(e: React.MouseEvent, p: TrainerProgram) {
    e.preventDefault()
    if (!confirm(`Delete "${p.name}"? This cannot be undone.`)) return
    setDeleting(p.id)
    await fetch(`/api/trainer/programs/${p.id}`, { method: 'DELETE' })
    setPrograms(prev => prev.filter(x => x.id !== p.id))
    setDeleting(null)
  }

  const filtered = query.trim()
    ? programs.filter(p => p.name.toLowerCase().includes(query.toLowerCase()))
    : programs

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 md:px-8 md:py-8">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-5">
        <h1 className="text-lg font-black text-zinc-900 dark:text-white md:text-xl">Program Library</h1>
        <Link href="/trainer/programs/new">
          {/* Icon-only on mobile, text on md+ */}
          <Button size="sm" className="md:hidden size-9 p-0 flex items-center justify-center" aria-label="New Program">
            <Plus className="size-4" />
          </Button>
          <Button size="sm" className="hidden md:flex">
            <Plus className="size-3.5" />
            New Program
          </Button>
        </Link>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-zinc-100 dark:border-zinc-800 mb-5">
        {(['mine', 'involved'] as const).map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              'px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors',
              tab === t
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200',
            )}
          >
            {t === 'mine' ? 'My Programs' : 'Involved Programs'}
            {t === 'mine' && programs.length > 0 && (
              <span className="ml-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-500">
                {programs.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* My Programs tab */}
      {tab === 'mine' && (
        <div className="space-y-3">
          {/* Search */}
          {programs.length > 0 && (
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-zinc-400 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search programs…"
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 pl-9 pr-4 py-2 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
              />
            </div>
          )}

          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="size-5 animate-spin text-zinc-400" />
            </div>
          ) : programs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-700 p-8 text-center">
              <p className="text-sm text-zinc-500 mb-4">
                No templates yet. Create one to reuse and assign to multiple clients.
              </p>
              <Link href="/trainer/programs/new">
                <Button size="sm" variant="secondary">
                  <Plus className="size-3.5" />
                  Create first program
                </Button>
              </Link>
            </div>
          ) : filtered.length === 0 ? (
            <p className="text-sm text-zinc-400 text-center py-6">No programs match &ldquo;{query}&rdquo;</p>
          ) : (
            /* Mobile: list; Desktop: grid */
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
              {filtered.map(p => (
                <ProgramRow
                  key={p.id}
                  program={p}
                  onDelete={e => void handleDelete(e, p)}
                  deleting={deleting === p.id}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Involved Programs tab */}
      {tab === 'involved' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
          {CATALOG_SUMMARIES.map(p => (
            <CatalogRow key={p.slug} program={p} />
          ))}
        </div>
      )}
    </div>
  )
}
