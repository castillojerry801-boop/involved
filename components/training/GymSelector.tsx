'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Dumbbell, Loader2, ChevronRight } from 'lucide-react'

interface GymProfile {
  id: string
  name: string
  isActive: boolean
  items: Array<{ equipment: string }>
}

export function GymSelector({ onEquipmentChange }: { onEquipmentChange?: (items: string[]) => void }) {
  const [profiles, setProfiles] = useState<GymProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const active = profiles.find(profile => profile.isActive)

  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch('/api/equipment-profiles', { cache: 'no-store', signal })
    if (!response.ok) throw new Error('Could not load your gyms.')
    const data = await response.json() as { profiles: GymProfile[] }
    if (signal?.aborted) return
    setProfiles(data.profiles)
    const current = data.profiles.find(profile => profile.isActive)
    onEquipmentChange?.(current ? [...new Set(['body weight', ...current.items.map(item => item.equipment)])] : [])
  }, [onEquipmentChange])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).catch(() => {
      if (!controller.signal.aborted) setError('Could not load your gyms.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [load])

  async function selectGym(id: string) {
    const target = id || active?.id
    if (!target || saving || id === active?.id) return
    setSaving(true)
    setError('')
    try {
      const response = await fetch('/api/equipment-profiles/' + encodeURIComponent(target), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !!id }),
      })
      if (!response.ok) throw new Error('Could not change gym.')
      await load()
    } catch {
      setError('Could not confirm your gym. Please try again.')
      // Re-read server state in case the write succeeded but its response failed.
      await load().catch(() => {})
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mb-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3">
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          <Dumbbell className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <label htmlFor="my-gym-select" className="block text-xs font-semibold text-zinc-500 dark:text-zinc-400">My Gym</label>
          {loading ? <span className="text-sm text-zinc-400">Loading…</span> : profiles.length ? (
            <select id="my-gym-select" aria-label="Active gym" value={active?.id ?? ''} disabled={saving}
              onChange={event => void selectGym(event.target.value)}
              className="w-full bg-transparent text-sm font-bold text-zinc-900 dark:text-white focus:outline-none disabled:opacity-50">
              <option value="" className="bg-white text-zinc-900 dark:bg-zinc-900 dark:text-white">All equipment</option>
              {profiles.map(profile => <option key={profile.id} value={profile.id} className="bg-white text-zinc-900 dark:bg-zinc-900 dark:text-white">{profile.name}</option>)}
            </select>
          ) : <p className="text-sm font-bold text-zinc-900 dark:text-white">Set up your gym</p>}
          {active && <p className="text-xs text-zinc-500">{active.items.length} equipment types · used for exercise suggestions</p>}
        </div>
        {saving && <Loader2 className="size-4 animate-spin text-emerald-500" />}
        <Link href="/training/equipment" className="flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
          {profiles.length ? 'Manage' : 'Set up'} <ChevronRight className="size-4" />
        </Link>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-red-500">{error} <button disabled={saving} onClick={() => { setError(''); void load().catch(() => setError('Could not load your gyms.')) }} className="underline">Retry</button></p>}
    </section>
  )
}
