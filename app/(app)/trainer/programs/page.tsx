'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Trash2, Plus, Sparkles, ChevronRight } from 'lucide-react'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/layout/PageHeader'
import { INVOLVED_CATALOG, type CatalogProgram } from '@/lib/trainer/involved-catalog'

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

function CatalogCard({ program }: { program: CatalogProgram }) {
  return (
    <Link href={`/trainer/programs/catalog/${program.slug}`}>
      <Card className="hover:border-emerald-500 transition-colors cursor-pointer h-full relative">
        <CardHeader>
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <CardTitle className="pr-2">{program.name}</CardTitle>
            </div>
            <span className="shrink-0 flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-900/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
              <Sparkles className="size-2.5" /> Involved
            </span>
          </div>
          <Badge className="text-xs capitalize w-fit">{program.level}</Badge>
        </CardHeader>
        <div className="text-sm space-y-2">
          {program.description && (
            <p className="text-xs text-zinc-500 line-clamp-2">{program.description}</p>
          )}
          <div className="flex flex-wrap gap-3 text-xs text-zinc-500">
            <span>{program.durationWeeks}w</span>
            <span>{program.sessionsPerWeek}x/week</span>
            <span>{program.days.length} day{program.days.length !== 1 ? 's' : ''}</span>
          </div>
          <div className="flex flex-wrap gap-1 pt-1">
            {program.tags.map(tag => (
              <span key={tag} className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-500">{tag}</span>
            ))}
          </div>
        </div>
      </Card>
    </Link>
  )
}

export default function TrainerProgramsPage() {
  const [programs, setPrograms] = useState<TrainerProgram[]>([])
  const [loading, setLoading]   = useState(true)
  const [deleting, setDeleting] = useState<string | null>(null)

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

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 md:px-8 space-y-10">
      <PageHeader title="Program Library" subtitle="Browse Involved programs or build your own templates">
        <Link href="/trainer/programs/new">
          <Button size="sm">
            <Plus className="size-3.5" />
            New Program
          </Button>
        </Link>
      </PageHeader>

      {/* ── Involved Programs ─────────────────────────────────────────── */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <Sparkles className="size-4 text-emerald-500" />
          <h2 className="text-sm font-bold text-zinc-900 dark:text-white uppercase tracking-wide">
            Involved Programs
          </h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {INVOLVED_CATALOG.map(p => (
            <CatalogCard key={p.slug} program={p} />
          ))}
        </div>
      </section>

      {/* ── My Programs ───────────────────────────────────────────────── */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-white uppercase tracking-wide">
            My Programs
          </h2>
          <Link href="/trainer/programs/new" className="flex items-center gap-1 text-xs text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors">
            <Plus className="size-3.5" /> Create
          </Link>
        </div>

        {loading ? (
          <p className="text-sm text-zinc-500">Loading…</p>
        ) : programs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-700 p-6 text-center">
            <p className="text-sm text-zinc-500 mb-3">
              No templates yet. Create one to reuse and assign it to multiple clients.
            </p>
            <Link href="/trainer/programs/new">
              <Button size="sm" variant="secondary">
                <Plus className="size-3.5" />
                Create first program
              </Button>
            </Link>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {programs.map(p => (
              <Link key={p.id} href={`/trainer/programs/${p.id}`}>
                <Card className="hover:border-emerald-500 transition-colors cursor-pointer h-full relative">
                  <button
                    onClick={e => handleDelete(e, p)}
                    disabled={deleting === p.id}
                    className="absolute top-3 right-3 flex size-7 items-center justify-center rounded-lg text-zinc-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                  <CardHeader>
                    <CardTitle className="pr-6">{p.name}</CardTitle>
                    {p.level && (
                      <Badge className="text-xs capitalize">{p.level}</Badge>
                    )}
                  </CardHeader>
                  <div className="text-sm space-y-2">
                    {p.description && <p className="text-xs text-zinc-500 line-clamp-2">{p.description}</p>}
                    <div className="flex gap-3 text-xs text-zinc-500">
                      {p.durationWeeks && <span>{p.durationWeeks}w</span>}
                      {p.sessionsPerWeek && <span>{p.sessionsPerWeek}x/week</span>}
                      <span>{p.days.length} day{p.days.length !== 1 ? 's' : ''}</span>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-xs text-zinc-400">
                        {p._count.assignments} assignment{p._count.assignments !== 1 ? 's' : ''}
                      </span>
                      <ChevronRight className="size-3 text-zinc-300 ml-auto" />
                    </div>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
