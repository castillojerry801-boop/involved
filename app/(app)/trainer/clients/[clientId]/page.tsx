'use client'

import { use, useEffect, useLayoutEffect, useState, useCallback, useRef, useMemo } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useWeightUnit } from '@/lib/hooks/use-weight-unit'
import { useBodyUnit } from '@/lib/hooks/use-body-unit'
import { describeResult, metricLabels, type ResultSet } from '@/lib/trainer/results'
import { ClientNutrition } from '@/components/trainer/ClientNutrition'
import Link from 'next/link'
import {
  ArrowLeft, Plus, Trash2, Loader2, Trophy, Dumbbell,
  FileText, Target, Lock, Unlock, ChevronRight, ChevronDown, ChevronUp, Send, CheckCircle2, Sparkles, MessageCircle, Pencil, X, Check,
} from 'lucide-react'
import { getCatalogSummaries } from '@/lib/trainer/involved-catalog'
import { WorkoutCalendar, type CalendarWorkout } from '@/components/calendar/WorkoutCalendar'

const CATALOG_SUMMARIES = getCatalogSummaries()
import { cn } from '@/lib/utils'

type Tab = 'overview' | 'workouts' | 'nutrition' | 'programs' | 'notes' | 'messages' | 'schedule'

interface TrainerNote { id: string; content: string; createdAt: string; isPrivate: boolean }
interface TrainerTarget { id: string; targetType: string; targetValue: number; unit: string; effectiveDate: string }
interface Goal { type: string; title: string; targetDate: string | null }
interface TrainerClientIntake {
  intro:              string | null
  goals:              string[]
  trainingExperience: string | null
  equipment:          string[]
  availableDays:      number[]
  movementsToAvoid:   string | null
  startingWeightKg:   string | number | null
  measurements:       Record<string, number> | null
  submittedAt:        string | null
}
interface Workout { programName: string | null; exercises: { id: string; name: string; sets: ResultSet[] }[]; id: string; title: string; status: string; scheduledDate: string | null; completedAt: string | null; totalSets: number; assignedById: string | null; source: string }
interface PR { name: string; metric: keyof typeof metricLabels; value: number; unit: string; achievedAt: string }
interface AssignedProgram { id: string; name: string; isActive: boolean }
interface Compliance { total: number; completed: number }

interface TrainerProgramDay { id: string; name: string }
interface TrainerProgramBrief { id: string; name: string; days: TrainerProgramDay[] }

interface TrainerMeasurementEntry {
  id:            string
  date:          string
  weightKg:      number | null
  chestCm:       number | null
  waistCm:       number | null
  hipsCm:        number | null
  loggedByUser:  { id: string; displayName: string | null }
}
interface TrainerMeasurementBaseline {
  weightKg: number | null; chestCm: number | null; waistCm: number | null; hipsCm: number | null; source: 'intake'
}
interface TrainerMeasurementData {
  entries:      TrainerMeasurementEntry[]
  baseline:     TrainerMeasurementBaseline | null
  trainerCanLog: boolean
}

interface ClientDetail {
  profile:          { displayName: string | null; fitnessLevel: string | null; heightCm: number | null; weightKg: number | null } | null
  goals:            Goal[]
  recentWorkouts:   Workout[]
  personalRecords:  PR[]
  assignedPrograms: AssignedProgram[]
  trainerTargets:   TrainerTarget[]
  trainerNotes:     TrainerNote[]
  pendingDrafts:    number
  compliance:       Compliance
  unreadMessageCount: number
}

const TARGET_OPTIONS: { type: string; label: string; unit: string; placeholder: string }[] = [
  { type: 'daily_calories',       label: 'Daily calories',       unit: 'kcal', placeholder: '2400' },
  { type: 'daily_protein_g',      label: 'Daily protein',        unit: 'g',    placeholder: '180' },
  { type: 'daily_carbs_g',        label: 'Daily carbs',          unit: 'g',    placeholder: '250' },
  { type: 'daily_fat_g',          label: 'Daily fat',            unit: 'g',    placeholder: '70' },
  { type: 'weekly_workouts',      label: 'Weekly workouts',      unit: 'sessions', placeholder: '4' },
  { type: 'weekly_cardio_minutes',label: 'Weekly cardio',        unit: 'min',  placeholder: '150' },
  { type: 'body_weight_kg',       label: 'Body weight target',   unit: 'kg',   placeholder: '80' },
  { type: 'body_fat_pct',         label: 'Body fat target',      unit: '%',    placeholder: '15' },
]

const TARGET_LABEL: Record<string, string> = Object.fromEntries(TARGET_OPTIONS.map(o => [o.type, o.label]))

// ─── Subcomponents ────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    completed: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400',
    skipped:   'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400',
    in_progress: 'bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-400',
    planned:   'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400',
  }
  return (
    <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize', styles[status] ?? styles.planned)}>
      {status.replace('_', ' ')}
    </span>
  )
}

function NoteComposer({ clientId, onSaved }: { clientId: string; onSaved: () => void }) {
  const [text, setText] = useState('')
  const [isPrivate, setIsPrivate] = useState(true)
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    if (!text.trim()) return
    setSaving(true)
    await fetch(`/api/trainer/clients/${clientId}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text.trim(), isPrivate }),
    })
    setText('')
    onSaved()
    setSaving(false)
  }

  return (
    <div className="rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-4 space-y-3">
      <textarea
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder="Session notes, cues, observations..."
        rows={3}
        className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400 resize-none"
      />
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setIsPrivate(v => !v)}
          className="flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 transition-colors"
        >
          {isPrivate ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
          {isPrivate ? 'Private (trainer only)' : 'Visible to client'}
        </button>
        <button
          onClick={handleSave}
          disabled={saving || !text.trim()}
          className="flex items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-4 py-2 text-xs font-bold hover:opacity-90 disabled:opacity-40 transition-opacity"
        >
          {saving && <Loader2 className="size-3 animate-spin" />}
          Save note
        </button>
      </div>
    </div>
  )
}

function TargetSetter({ clientId, onSaved }: { clientId: string; onSaved: () => void }) {
  const { unit: wUnit, fromInput: wFromInput } = useWeightUnit()
  const [type, setType] = useState(TARGET_OPTIONS[0].type)
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [open, setOpen] = useState(false)

  const selected = TARGET_OPTIONS.find(o => o.type === type) ?? TARGET_OPTIONS[0]
  const isBodyWeight = type === 'body_weight_kg'
  // Display unit label: lbs/kg for body weight, otherwise the stored unit label
  const displayUnit = isBodyWeight ? wUnit : selected.unit
  const displayPlaceholder = isBodyWeight ? (wUnit === 'lbs' ? '220' : '100') : selected.placeholder

  const handleSave = async () => {
    const v = parseFloat(value)
    if (isNaN(v) || v <= 0) return
    setSaving(true)
    // Convert lbs → kg before storing body weight
    const storedValue = isBodyWeight ? (wFromInput(value) ?? v) : v
    await fetch(`/api/trainer/clients/${clientId}/targets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetType: type, targetValue: storedValue, unit: selected.unit }),
    })
    setValue('')
    setOpen(false)
    onSaved()
    setSaving(false)
  }

  if (!open) return (
    <button
      onClick={() => setOpen(true)}
      className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 transition-colors"
    >
      <Plus className="size-3.5" /> Set target
    </button>
  )

  return (
    <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 p-3 space-y-2">
      <div className="flex gap-2">
        <select
          value={type}
          onChange={e => { setType(e.target.value); setValue('') }}
          className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-600 bg-white dark:bg-zinc-700 px-2 py-1.5 text-xs text-zinc-900 dark:text-white focus:outline-none"
        >
          {TARGET_OPTIONS.map(o => (
            <option key={o.type} value={o.type}>{o.label}</option>
          ))}
        </select>
        <input
          type="number"
          value={value}
          onChange={e => setValue(e.target.value)}
          placeholder={displayPlaceholder}
          className="w-24 rounded-lg border border-zinc-200 dark:border-zinc-600 bg-white dark:bg-zinc-700 px-2 py-1.5 text-xs text-zinc-900 dark:text-white focus:outline-none text-center"
        />
        <span className="flex items-center text-xs text-zinc-400">{displayUnit}</span>
      </div>
      <div className="flex gap-2 justify-end">
        <button onClick={() => setOpen(false)} className="text-xs text-zinc-400 hover:text-zinc-600 transition-colors">Cancel</button>
        <button
          onClick={handleSave}
          disabled={saving || !value}
          className="flex items-center gap-1 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-3 py-1 text-xs font-bold hover:opacity-90 disabled:opacity-40"
        >
          {saving && <Loader2 className="size-3 animate-spin" />}
          Set
        </button>
      </div>
    </div>
  )
}

function WorkoutSender({ clientId, programs, onSent }: {
  clientId: string
  programs: TrainerProgramBrief[]
  onSent: () => void
}) {
  const [workout, setWorkout] = useState<{ programId: string; dayId: string; label: string; isSingleDay: boolean; programName: string } | null>(null)
  const [date, setDate] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [open, setOpen] = useState(false)

  const workoutOptions = programs.flatMap<WorkoutOption>(p =>
    p.days.length === 1
      ? [{ programId: p.id, dayId: p.days[0].id, label: p.name, isSingleDay: true as boolean, programName: p.name }]
      : p.days.map(d => ({ programId: p.id, dayId: d.id, label: `${p.name} — ${d.name}`, isSingleDay: false as boolean, programName: p.name }))
  )

  const handleSend = async () => {
    if (!workout) return
    setSending(true)
    const r = await fetch(`/api/trainer/clients/${clientId}/workouts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trainerProgramId: workout.programId,
        dayId:            workout.dayId,
        scheduledDate:    date || undefined,
        title:            workout.isSingleDay ? workout.programName : undefined,
      }),
    })
    setSending(false)
    if (r.ok) {
      setSent(true)
      setWorkout(null)
      setDate('')
      setTimeout(() => { setSent(false); setOpen(false) }, 1500)
      onSent()
    }
  }

  if (!open) return (
    <button
      onClick={() => setOpen(true)}
      className="flex items-center gap-1.5 w-full rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-700 px-4 py-3 text-sm font-medium text-zinc-400 hover:border-emerald-300 hover:text-emerald-600 dark:hover:border-emerald-700 dark:hover:text-emerald-400 transition-colors"
    >
      <Send className="size-4" /> Send a workout
    </button>
  )

  return (
    <div className="rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-4 space-y-3">
      <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide">Send a workout</p>

      {workoutOptions.length === 0 ? (
        <p className="text-sm text-zinc-400">
          No programs in your library yet.{' '}
          <Link href="/trainer/programs/new" className="text-emerald-600 hover:underline">Build one</Link>
        </p>
      ) : (
        <>
          <div className="space-y-2">
            <select
              value={workout ? `${workout.programId}:${workout.dayId}` : ''}
              onChange={e => {
                if (!e.target.value) { setWorkout(null); return }
                const [pId, dId] = e.target.value.split(':')
                const opt = workoutOptions.find(w => w.programId === pId && w.dayId === dId)
                if (opt) setWorkout(opt)
              }}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-white focus:outline-none"
            >
              <option value="">Pick a workout…</option>
              {workoutOptions.map(w => (
                <option key={`${w.programId}:${w.dayId}`} value={`${w.programId}:${w.dayId}`}>
                  {w.label}
                </option>
              ))}
            </select>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Schedule for (optional)</label>
              <input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-white focus:outline-none"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => { setOpen(false); setWorkout(null); setDate('') }}
              className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 py-2 text-xs text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSend}
              disabled={!workout || sending || sent}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-white py-2 text-xs font-bold hover:bg-emerald-700 disabled:opacity-40 transition-colors"
            >
              {sent ? (
                <><CheckCircle2 className="size-3.5" /> Sent!</>
              ) : sending ? (
                <><Loader2 className="size-3.5 animate-spin" /> Sending...</>
              ) : (
                <><Send className="size-3.5" /> Send workout</>
              )}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// ─── AssignProgramPanel ───────────────────────────────────────────────────────

function AssignProgramPanel({ clientId, onAssigned }: {
  clientId:   string
  onAssigned: () => void
}) {
  const [open, setOpen]               = useState(false)
  const [tab, setTab]                 = useState<'involved' | 'mine'>('involved')
  const [trainerPrograms, setTrainer] = useState<TrainerProgramBrief[] | null>(null)
  const [loadingTP, setLoadingTP]     = useState(false)
  const [assigning, setAssigning]     = useState<string | null>(null)
  const [assigned, setAssigned]       = useState<string | null>(null)
  const [error, setError]             = useState<string | null>(null)

  const loadTrainerPrograms = () => {
    if (trainerPrograms !== null) return
    setLoadingTP(true)
    fetch('/api/trainer/programs')
      .then(r => r.json())
      .then((d: { programs: TrainerProgramBrief[] }) => setTrainer(d.programs ?? []))
      .finally(() => setLoadingTP(false))
  }

  const handleTabChange = (t: 'involved' | 'mine') => {
    setTab(t)
    if (t === 'mine') loadTrainerPrograms()
  }

  const assignCatalog = async (slug: string) => {
    setAssigning(slug)
    setError(null)
    const r = await fetch('/api/trainer/programs/catalog/assign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, clientId }),
    })
    const d = await r.json() as { error?: string }
    if (!r.ok) { setError(d.error ?? 'Failed to assign.'); setAssigning(null); return }
    setAssigned(slug)
    setAssigning(null)
    setTimeout(() => { setAssigned(null); setOpen(false); onAssigned() }, 1500)
  }

  const assignTrainerProgram = async (programId: string) => {
    setAssigning(programId)
    setError(null)
    const r = await fetch(`/api/trainer/programs/${programId}/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId }),
    })
    const d = await r.json() as { error?: string }
    if (!r.ok) { setError(d.error ?? 'Failed to assign.'); setAssigning(null); return }
    setAssigned(programId)
    setAssigning(null)
    setTimeout(() => { setAssigned(null); setOpen(false); onAssigned() }, 1500)
  }

  if (!open) return (
    <button
      onClick={() => setOpen(true)}
      className="flex items-center gap-1.5 w-full rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-700 px-4 py-3 text-sm font-medium text-zinc-400 hover:border-emerald-300 hover:text-emerald-600 dark:hover:border-emerald-700 dark:hover:text-emerald-400 transition-colors"
    >
      <Dumbbell className="size-4" /> Assign a full program
    </button>
  )

  return (
    <div className="rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-100 dark:border-zinc-800">
        <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide">Assign program</p>
        <button onClick={() => setOpen(false)} className="text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors">Cancel</button>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-zinc-100 dark:border-zinc-800">
        <button
          onClick={() => handleTabChange('involved')}
          className={cn(
            'flex-1 py-2 text-xs font-semibold transition-colors',
            tab === 'involved' ? 'text-emerald-600 dark:text-emerald-400 border-b-2 border-emerald-500' : 'text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300',
          )}
        >
          <span className="flex items-center justify-center gap-1"><Sparkles className="size-3" /> Involved</span>
        </button>
        <button
          onClick={() => handleTabChange('mine')}
          className={cn(
            'flex-1 py-2 text-xs font-semibold transition-colors',
            tab === 'mine' ? 'text-emerald-600 dark:text-emerald-400 border-b-2 border-emerald-500' : 'text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300',
          )}
        >
          My Programs
        </button>
      </div>

      {/* Content */}
      <div className="max-h-72 overflow-y-auto divide-y divide-zinc-50 dark:divide-zinc-800">
        {tab === 'involved' && CATALOG_SUMMARIES.map(p => (
          <div key={p.slug} className="flex items-center gap-3 px-4 py-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{p.name}</p>
              <p className="text-xs text-zinc-400 truncate">
                {p.category}
                {p.durationWeeks ? ` · ${p.durationWeeks}w` : ''}
                {` · ${p.sessionsPerWeek}x/wk`}
              </p>
            </div>
            <div className="shrink-0 flex items-center gap-1.5">
              {/* Preview opens catalog detail with this client preselected */}
              <Link
                href={`/trainer/programs/catalog/${p.slug}?clientId=${clientId}`}
                className="flex items-center gap-1 rounded-xl border border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-500 hover:text-emerald-600 hover:border-emerald-300 dark:hover:border-emerald-700 transition-colors"
              >
                Preview
              </Link>
              <button
                onClick={() => assignCatalog(p.slug)}
                disabled={!!assigning}
                className="flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-3 py-1.5 text-xs font-bold hover:bg-emerald-700 disabled:opacity-40 transition-colors"
              >
                {assigned === p.slug ? (
                  <><CheckCircle2 className="size-3.5" /> Done!</>
                ) : assigning === p.slug ? (
                  <><Loader2 className="size-3.5 animate-spin" /></>
                ) : 'Assign'}
              </button>
            </div>
          </div>
        ))}

        {tab === 'mine' && (
          loadingTP ? (
            <div className="flex justify-center py-6">
              <Loader2 className="size-4 animate-spin text-zinc-400" />
            </div>
          ) : !trainerPrograms || trainerPrograms.length === 0 ? (
            <div className="px-4 py-6 text-center">
              <p className="text-sm text-zinc-400 mb-2">No templates yet.</p>
              <Link href="/trainer/programs/new" className="text-xs text-emerald-600 hover:underline">Create one</Link>
            </div>
          ) : trainerPrograms.map(p => (
            <div key={p.id} className="flex items-center gap-3 px-4 py-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{p.name}</p>
                <p className="text-xs text-zinc-400">{p.days.length} day{p.days.length !== 1 ? 's' : ''}</p>
              </div>
              <button
                onClick={() => assignTrainerProgram(p.id)}
                disabled={!!assigning}
                className="shrink-0 flex items-center gap-1 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-3 py-1.5 text-xs font-bold hover:opacity-90 disabled:opacity-40 transition-opacity"
              >
                {assigned === p.id ? (
                  <><CheckCircle2 className="size-3.5" /> Done!</>
                ) : assigning === p.id ? (
                  <><Loader2 className="size-3.5 animate-spin" /></>
                ) : 'Assign'}
              </button>
            </div>
          ))
        )}
      </div>

      {error && <p className="px-4 pb-3 text-xs text-red-500">{error}</p>}
    </div>
  )
}

// ─── TrainerClientChat ───────────────────────────────────────────────────────

interface TCMessage {
  id: string
  senderId: string
  body: string
  readAt: string | null
  createdAt: string
}

function TrainerClientChat({ clientId }: { clientId: string }) {
  const [recentMsgs, setRecentMsgs]   = useState<TCMessage[]>([])
  const [olderMsgs, setOlderMsgs]     = useState<TCMessage[]>([])
  const [hasMore, setHasMore]         = useState(false)
  const [myId, setMyId]               = useState<string | null>(null)
  const [input, setInput]             = useState('')
  const [sending, setSending]         = useState(false)
  const [loaded, setLoaded]           = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  const bottomRef           = useRef<HTMLDivElement>(null)
  const listRef             = useRef<HTMLDivElement>(null)
  const inputRef            = useRef<HTMLTextAreaElement>(null)
  const prevScrollHeightRef = useRef(0)
  const shouldScrollRef     = useRef(false)
  const hasLoadedRef        = useRef(false)
  const allMessagesRef      = useRef<TCMessage[]>([])
  const myIdRef             = useRef<string | null>(null)
  // IDs of incoming messages that have entered the scroll container's visible area
  const seenMsgIdsRef       = useRef<Set<string>>(new Set())
  const observerRef         = useRef<IntersectionObserver | null>(null)
  const ackTimerRef         = useRef<ReturnType<typeof setTimeout> | null>(null)
  const ackRetryTimerRef    = useRef<ReturnType<typeof setTimeout> | null>(null)

  const allMessages = useMemo(() => {
    const recentIds = new Set(recentMsgs.map(m => m.id))
    return [...olderMsgs.filter(m => !recentIds.has(m.id)), ...recentMsgs]
  }, [olderMsgs, recentMsgs])

  allMessagesRef.current = allMessages
  myIdRef.current = myId

  const isNearBottom = useCallback(() => {
    const list = listRef.current
    if (!list) return true
    return list.scrollHeight - list.scrollTop - list.clientHeight < 150
  }, [])

  // Only marks messages that have actually entered the visible scroll area
  const ack = useCallback(async () => {
    const all = allMessagesRef.current
    const me = myIdRef.current
    if (!me || document.visibilityState === 'hidden') return
    const unread = all.filter(m =>
      m.senderId !== me &&
      m.readAt === null &&
      seenMsgIdsRef.current.has(m.id),
    )
    if (unread.length === 0) return
    const r = await fetch(`/api/trainer/clients/${clientId}/messages/ack`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ messageIds: unread.map(m => m.id) }),
    })
    if (!r.ok) {
      // IDs remain in seenMsgIdsRef; retry once after 5s
      if (ackRetryTimerRef.current) clearTimeout(ackRetryTimerRef.current)
      ackRetryTimerRef.current = setTimeout(() => void ack(), 5_000)
      return
    }
    if (ackRetryTimerRef.current) { clearTimeout(ackRetryTimerRef.current); ackRetryTimerRef.current = null }
    const readAt = new Date().toISOString()
    const ackedIds = new Set(unread.map(m => m.id))
    for (const id of ackedIds) seenMsgIdsRef.current.delete(id)
    setRecentMsgs(prev => prev.map(m => ackedIds.has(m.id) ? { ...m, readAt } : m))
    setOlderMsgs(prev => prev.map(m => ackedIds.has(m.id) ? { ...m, readAt } : m))
  }, [clientId])

  // Debounced wrapper — batches multiple bubbles entering the viewport at once
  const triggerAck = useCallback(() => {
    if (ackTimerRef.current) clearTimeout(ackTimerRef.current)
    ackTimerRef.current = setTimeout(() => void ack(), 300)
  }, [ack])

  const fetchLatest = useCallback(async () => {
    if (document.visibilityState === 'hidden') return
    const r = await fetch(`/api/trainer/clients/${clientId}/messages`)
    if (!r.ok) { setLoaded(true); return }
    const d = await r.json() as { messages: TCMessage[]; myId: string; hasMore: boolean }
    setRecentMsgs(d.messages)
    setHasMore(d.hasMore)
    setMyId(d.myId)
    if (!hasLoadedRef.current) {
      hasLoadedRef.current = true
      shouldScrollRef.current = true
    }
    setLoaded(true)
  }, [clientId])

  useEffect(() => {
    void fetchLatest()
    const timer = setInterval(() => void fetchLatest(), 10_000)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchLatest()
        triggerAck()  // flush messages already seen before the tab went hidden
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', handleVisibility) }
  }, [fetchLatest, triggerAck])

  // Set up IntersectionObserver with the scroll container as root so only
  // messages visible inside the list panel count — not the full viewport.
  // Declared before the observe-elements effect so it always runs first.
  useEffect(() => {
    if (!loaded || !listRef.current) return
    const el = listRef.current
    const observer = new IntersectionObserver(
      (entries) => {
        if (document.visibilityState === 'hidden') return
        let changed = false
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const id = (entry.target as HTMLElement).dataset.msgId
            if (id) { seenMsgIdsRef.current.add(id); changed = true }
            observer.unobserve(entry.target)
          }
        }
        if (changed) triggerAck()
      },
      // threshold: 0 so messages taller than the scroll container still ack
      // when any part enters the visible area
      { threshold: 0, root: el },
    )
    observerRef.current = observer
    return () => { observer.disconnect(); observerRef.current = null }
  }, [loaded, triggerAck])

  // After every allMessages update, queue unread incoming bubbles for observation.
  useEffect(() => {
    if (!observerRef.current || !listRef.current) return
    listRef.current.querySelectorAll<HTMLElement>('[data-msg-id]').forEach(el => {
      observerRef.current!.observe(el)
    })
  }, [allMessages])

  // Smart scroll: only auto-scroll when near bottom or after send
  useEffect(() => {
    if (loaded) {
      const nearBottom = isNearBottom()
      const forced = shouldScrollRef.current
      if (forced || nearBottom) {
        bottomRef.current?.scrollIntoView({ behavior: forced ? 'instant' : 'smooth' })
        shouldScrollRef.current = false
      }
    }
  }, [recentMsgs, loaded, isNearBottom])

  // Restore scroll position when older messages are prepended
  useLayoutEffect(() => {
    if (prevScrollHeightRef.current > 0 && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight - prevScrollHeightRef.current
      prevScrollHeightRef.current = 0
    }
  }, [olderMsgs])

  // Cancel pending ack timers on unmount
  useEffect(() => {
    return () => {
      if (ackTimerRef.current) clearTimeout(ackTimerRef.current)
      if (ackRetryTimerRef.current) clearTimeout(ackRetryTimerRef.current)
    }
  }, [])

  const loadOlder = async () => {
    const oldest = allMessages[0]
    if (!oldest || loadingMore) return
    setLoadingMore(true)
    prevScrollHeightRef.current = listRef.current?.scrollHeight ?? 0
    const r = await fetch(`/api/trainer/clients/${clientId}/messages?before=${encodeURIComponent(oldest.createdAt)}`)
    if (r.ok) {
      const d = await r.json() as { messages: TCMessage[]; myId: string; hasMore: boolean }
      if (d.messages.length > 0) setOlderMsgs(prev => [...d.messages, ...prev])
      setHasMore(d.hasMore)
    }
    setLoadingMore(false)
  }

  const handleSend = async () => {
    const text = input.trim()
    if (!text || sending) return
    setSending(true)
    setInput('')
    const r = await fetch(`/api/trainer/clients/${clientId}/messages`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ body: text }),
    })
    if (r.ok) {
      shouldScrollRef.current = true
      await fetchLatest()
      triggerAck()  // flush any already-seen unacked messages
    }
    setSending(false)
    inputRef.current?.focus()
  }

  if (!loaded) return (
    <div className="flex justify-center py-10">
      <Loader2 className="size-5 animate-spin text-zinc-400" />
    </div>
  )

  const lastOutgoingIdx = allMessages.reduce(
    (last, msg, idx) => (myId !== null && msg.senderId === myId ? idx : last),
    -1,
  )

  return (
    <div className="flex flex-col" style={{ height: 'calc(100dvh - 280px)', minHeight: '300px' }}>
      <div
        ref={listRef}
        className="flex-1 overflow-y-auto space-y-1 pb-2"
      >
        {/* Load older button */}
        {hasMore && (
          <div className="flex justify-center pb-3">
            <button
              onClick={() => void loadOlder()}
              disabled={loadingMore}
              className="flex items-center gap-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 px-4 py-1.5 text-xs font-medium text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-50 transition-colors"
            >
              {loadingMore ? <Loader2 className="size-3 animate-spin" /> : null}
              {loadingMore ? 'Loading…' : 'Load earlier messages'}
            </button>
          </div>
        )}

        {allMessages.length === 0 && (
          <p className="text-center text-sm text-zinc-400 py-8">No messages yet.</p>
        )}

        {allMessages.map((msg, idx) => {
          const isMe = msg.senderId === myId
          const time = new Date(msg.createdAt).toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit',
          })
          return (
            <div
              key={msg.id}
              // data-msg-id marks unread incoming bubbles for IntersectionObserver
              {...(!isMe && msg.readAt === null ? { 'data-msg-id': msg.id } : {})}
            >
              <div className={cn('flex', isMe ? 'justify-end' : 'justify-start')}>
                <div className={cn(
                  'max-w-[75%] rounded-2xl px-4 py-2.5 text-sm',
                  isMe
                    ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 rounded-br-sm'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-white rounded-bl-sm',
                )}>
                  <p className="leading-relaxed whitespace-pre-wrap break-words">{msg.body}</p>
                  <p className="text-[10px] mt-1 text-zinc-400">{time}</p>
                </div>
              </div>
              {isMe && idx === lastOutgoingIdx && (
                <p className="text-right text-[10px] text-zinc-400 mt-0.5 pr-1">
                  {msg.readAt
                    ? `Seen ${new Date(msg.readAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
                    : 'Delivered'}
                </p>
              )}
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>

      <div className="shrink-0 border-t border-zinc-100 dark:border-zinc-800 pt-3">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void handleSend() }
            }}
            placeholder="Message client…"
            rows={1}
            className="flex-1 resize-none rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-4 py-3 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400 max-h-28 overflow-y-auto"
          />
          <button
            onClick={() => void handleSend()}
            disabled={!input.trim() || sending}
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 hover:opacity-90 disabled:opacity-30 transition-opacity"
          >
            {sending
              ? <Loader2 className="size-4 animate-spin" />
              : <Send className="size-4" />}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── TrainerScheduleTab ───────────────────────────────────────────────────────

interface WorkoutOption {
  programId:   string
  dayId:       string
  label:       string
  isSingleDay: boolean
  programName: string
}

interface ScheduleExerciseSet {
  setNumber: number
  setType: string
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetWeightKg: string | null
  targetDurationSeconds: number | null
}

interface ScheduleExercise {
  id: string
  name: string
  targetSets: number | null
  sets: ScheduleExerciseSet[]
}

interface ScheduleWorkout {
  id: string
  title: string
  status: string
  scheduledDate: string
  completedAt: string | null
  assignedById: string | null
  exercises: ScheduleExercise[]
}

function TrainerScheduleTab({
  clientId,
  programs,
}: {
  clientId: string
  programs: TrainerProgramBrief[] | null
}) {
  const { unit: schedUnit, toDisplay: schedToDisplay } = useWeightUnit()
  const schedWeight = (kg: number) => schedToDisplay(kg) + ' ' + schedUnit
  const today = new Date().toISOString().slice(0, 10)
  const [year, setYear]           = useState(() => parseInt(today.slice(0, 4)))
  const [month, setMonth]         = useState(() => parseInt(today.slice(5, 7)))
  const [workouts, setWorkouts]   = useState<ScheduleWorkout[]>([])
  const [loadingCal, setLoadingCal] = useState(true)
  const [selectedDate, setSelectedDate]         = useState<string | null>(null)
  const [selectedWorkouts, setSelectedWorkouts] = useState<ScheduleWorkout[]>([])

  const [assignWorkout, setAssignWorkout] = useState<WorkoutOption | null>(null)
  const [assigning, setAssigning]         = useState(false)
  const [assigned, setAssigned]           = useState(false)

  const workoutOptions = useMemo<WorkoutOption[]>(() =>
    (programs ?? []).flatMap<WorkoutOption>(p =>
      p.days.length === 1
        ? [{ programId: p.id, dayId: p.days[0].id, label: p.name, isSingleDay: true as boolean, programName: p.name }]
        : p.days.map(d => ({ programId: p.id, dayId: d.id, label: `${p.name} — ${d.name}`, isSingleDay: false as boolean, programName: p.name }))
    ),
    [programs],
  )

  const [reschedulingId, setReschedulingId]   = useState<string | null>(null)
  const [rescheduleDate, setRescheduleDate]   = useState('')
  const [rescheduling, setRescheduling]       = useState(false)

  const loadSchedule = useCallback(async (y: number, m: number) => {
    setLoadingCal(true)
    const r = await fetch(`/api/trainer/clients/${clientId}/schedule?month=${y}-${String(m).padStart(2, '0')}`)
    if (r.ok) {
      const d = await r.json() as { workouts: ScheduleWorkout[] }
      setWorkouts(d.workouts)
    }
    setLoadingCal(false)
  }, [clientId])

  useEffect(() => { void loadSchedule(year, month) }, [year, month, loadSchedule])

  const prevMonth = () => {
    if (month === 1) { setYear(y => y - 1); setMonth(12) }
    else setMonth(m => m - 1)
    setSelectedDate(null)
  }
  const nextMonth = () => {
    if (month === 12) { setYear(y => y + 1); setMonth(1) }
    else setMonth(m => m + 1)
    setSelectedDate(null)
  }

  const handleDayClick = (dateStr: string, _dayWorkouts: CalendarWorkout[]) => {
    setSelectedDate(dateStr)
    setSelectedWorkouts(workouts.filter(w => w.scheduledDate === dateStr))
    setReschedulingId(null)
    setAssignWorkout(null)
  }

  const handleAssign = async () => {
    if (!assignWorkout || !selectedDate) return
    setAssigning(true)
    const r = await fetch(`/api/trainer/clients/${clientId}/workouts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trainerProgramId: assignWorkout.programId,
        dayId:            assignWorkout.dayId,
        scheduledDate:    selectedDate,
        title:            assignWorkout.isSingleDay ? assignWorkout.programName : undefined,
      }),
    })
    setAssigning(false)
    if (r.ok) {
      setAssigned(true)
      setTimeout(() => {
        setAssigned(false)
        setAssignWorkout(null)
        void loadSchedule(year, month)
      }, 1000)
    }
  }

  const handleReschedule = async (workoutId: string) => {
    if (!rescheduleDate) return
    setRescheduling(true)
    const r = await fetch(`/api/trainer/clients/${clientId}/workouts/${workoutId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scheduledDate: rescheduleDate }),
    })
    setRescheduling(false)
    if (r.ok) {
      setReschedulingId(null)
      setRescheduleDate('')
      setSelectedDate(null)
      void loadSchedule(year, month)
    }
  }

  const calendarWorkouts: CalendarWorkout[] = workouts.map(w => ({
    id: w.id, title: w.title, status: w.status, scheduledDate: w.scheduledDate,
  }))

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
        {loadingCal ? (
          <div className="flex justify-center py-8">
            <Loader2 className="size-5 animate-spin text-zinc-400" />
          </div>
        ) : (
          <WorkoutCalendar
            year={year}
            month={month}
            workouts={calendarWorkouts}
            today={today}
            selectedDate={selectedDate ?? undefined}
            onPrevMonth={prevMonth}
            onNextMonth={nextMonth}
            onDayClick={handleDayClick}
          />
        )}
      </div>

      {selectedDate && (
        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
          <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide">
            {new Date(selectedDate + 'T12:00:00Z').toLocaleDateString('en-US', {
              timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric',
            })}
          </p>

          {selectedWorkouts.map(w => (
            <div key={w.id} className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{w.title}</p>
                  <StatusBadge status={w.status} />
                </div>
                {w.assignedById && w.status !== 'completed' && (
                  <button
                    onClick={() => {
                      setReschedulingId(reschedulingId === w.id ? null : w.id)
                      setRescheduleDate(w.scheduledDate)
                    }}
                    className="shrink-0 text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300 transition-colors"
                  >
                    Move
                  </button>
                )}
              </div>

              {reschedulingId === w.id && (
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={rescheduleDate}
                    onChange={e => setRescheduleDate(e.target.value)}
                    className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-1.5 text-sm text-zinc-900 dark:text-white focus:outline-none"
                  />
                  <button
                    onClick={() => void handleReschedule(w.id)}
                    disabled={!rescheduleDate || rescheduling}
                    className="flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-3 py-1.5 text-xs font-bold hover:bg-emerald-700 disabled:opacity-40 transition-colors"
                  >
                    {rescheduling ? <Loader2 className="size-3 animate-spin" /> : null}
                    Confirm
                  </button>
                  <button
                    onClick={() => { setReschedulingId(null); setRescheduleDate('') }}
                    className="rounded-xl border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {w.exercises.length > 0 && (
                <div className="space-y-2 pt-1">
                  {w.exercises.map(ex => (
                    <div key={ex.id}>
                      <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">{ex.name}</p>
                      <table className="w-full table-fixed text-left text-xs">
                        <thead className="text-zinc-400">
                          <tr><th className="w-8">Set</th><th>Reps</th><th>Weight</th></tr>
                        </thead>
                        <tbody>
                          {ex.sets.map(s => (
                            <tr key={s.setNumber} className="border-t dark:border-zinc-800">
                              <td className="py-1">{s.setNumber}</td>
                              <td className="py-1 pr-2">
                                {s.targetDurationSeconds
                                  ? `${s.targetDurationSeconds}s`
                                  : s.targetRepsMin != null
                                  ? s.targetRepsMin === s.targetRepsMax
                                    ? `${s.targetRepsMin}`
                                    : `${s.targetRepsMin}–${s.targetRepsMax ?? '?'}`
                                  : '—'}
                              </td>
                              <td className="py-1">
                                {s.targetWeightKg ? schedWeight(Number(s.targetWeightKg)) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}

          {programs !== null && (
            <div className="space-y-2 pt-1 border-t border-zinc-100 dark:border-zinc-800">
              <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide">
                {selectedWorkouts.length > 0 ? 'Add another workout' : 'Assign workout'}
              </p>
              {workoutOptions.length === 0 ? (
                <p className="text-sm text-zinc-400">
                  No programs yet.{' '}
                  <Link href="/trainer/programs/new" className="text-emerald-600 hover:underline">Build one</Link>
                </p>
              ) : (
                <>
                  <select
                    value={assignWorkout ? `${assignWorkout.programId}:${assignWorkout.dayId}` : ''}
                    onChange={e => {
                      if (!e.target.value) { setAssignWorkout(null); return }
                      const [pId, dId] = e.target.value.split(':')
                      const opt = workoutOptions.find(w => w.programId === pId && w.dayId === dId)
                      if (opt) setAssignWorkout(opt)
                    }}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-white focus:outline-none"
                  >
                    <option value="">Pick a workout…</option>
                    {workoutOptions.map(w => (
                      <option key={`${w.programId}:${w.dayId}`} value={`${w.programId}:${w.dayId}`}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => void handleAssign()}
                    disabled={!assignWorkout || assigning || assigned}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-white py-2 text-xs font-bold hover:bg-emerald-700 disabled:opacity-40 transition-colors"
                  >
                    {assigned
                      ? <><CheckCircle2 className="size-3.5" /> Assigned!</>
                      : assigning
                      ? <><Loader2 className="size-3.5 animate-spin" /> Assigning...</>
                      : <><Send className="size-3.5" /> Assign to {selectedDate}</>}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ClientDetailPage({ params }: { params: Promise<{ clientId: string }> }) {
  const { unit, toDisplay } = useWeightUnit()
  const weight = (kg: number) => toDisplay(kg) + ' ' + unit
  const { unit: bUnit, toDisplay: bToDisplay } = useBodyUnit()
  const { clientId } = use(params)
  const router = useRouter()
  const searchParams = useSearchParams()
  const [detail, setDetail] = useState<ClientDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Tab>(() => {
    const t = searchParams.get('tab')
    const valid: Tab[] = ['overview', 'workouts', 'nutrition', 'programs', 'notes', 'messages', 'schedule']
    return (valid.includes(t as Tab) ? t : 'overview') as Tab
  })
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [deletingNote, setDeletingNote] = useState<string | null>(null)
  const [trainerPrograms, setTrainerPrograms] = useState<TrainerProgramBrief[] | null>(null)
  const [intake, setIntake] = useState<TrainerClientIntake | null | 'loading'>('loading')
  const [goalsExpanded, setGoalsExpanded] = useState(true)
  const [mData, setMData] = useState<TrainerMeasurementData | null | 'loading'>('loading')
  const [trainerLogOpen, setTrainerLogOpen] = useState(false)
  const [tLogDate, setTLogDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [tLogWeight, setTLogWeight] = useState('')
  const [tLogChest, setTLogChest] = useState('')
  const [tLogWaist, setTLogWaist] = useState('')
  const [tLogHips, setTLogHips] = useState('')
  const [tLogSaving, setTLogSaving] = useState(false)
  const [tLogError, setTLogError] = useState<string | null>(null)
  // Check-in state
  const [ciSchedule, setCiSchedule] = useState<{ id?: string; cadence: string; nextDueDate: string; pausedAt: string | null } | null | 'loading'>('loading')
  const [ciCheckIns, setCiCheckIns] = useState<Array<{ id: string; dueDate: string; status: string; wentWell: string | null; gotInTheWay: string | null; wantsHelpWith: string | null; submittedAt: string | null; reviewedAt: string | null }>>([])
  const [ciSetupOpen, setCiSetupOpen] = useState(false)
  const [ciFirstDate, setCiFirstDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [ciCadence, setCiCadence] = useState<'weekly' | 'biweekly' | 'monthly' | 'one_time'>('biweekly')
  const [ciSaving, setCiSaving] = useState(false)
  const [ciMarkingId, setCiMarkingId] = useState<string | null>(null)

  const [editingTargetId, setEditingTargetId] = useState<string | null>(null)
  const [editingTargetValue, setEditingTargetValue] = useState('')
  const [savingTargetId, setSavingTargetId] = useState<string | null>(null)
  const [deletingTargetId, setDeletingTargetId] = useState<string | null>(null)
  const [targetEditError, setTargetEditError] = useState<string | null>(null)
  const [targetDeleteErrors, setTargetDeleteErrors] = useState<Record<string, string>>({})

  const fetchDetail = useCallback(async () => {
    const r = await fetch(`/api/trainer/clients/${clientId}`)
    if (r.ok) setDetail(await r.json() as ClientDetail)
    setLoading(false)
  }, [clientId])

  useEffect(() => { void fetchDetail() }, [fetchDetail])

  // Load intake and measurements lazily when overview tab is opened
  useEffect(() => {
    if (tab !== 'overview') return
    fetch(`/api/trainer/clients/${clientId}/intake`)
      .then(r => r.json())
      .then((d: { intake: TrainerClientIntake | null }) => setIntake(d.intake))
      .catch(() => setIntake(null))
    fetch(`/api/trainer/clients/${clientId}/measurements`)
      .then(r => r.json())
      .then((d: TrainerMeasurementData & { sharingDisabled?: boolean }) => {
        if (d.sharingDisabled) setMData(null)
        else setMData(d)
      })
      .catch(() => setMData(null))
    // load check-in schedule + history
    Promise.all([
      fetch(`/api/trainer/clients/${clientId}/checkins/schedule`).then(r => r.json()),
      fetch(`/api/trainer/clients/${clientId}/checkins`).then(r => r.json()),
    ]).then(([sched, ci]) => {
      setCiSchedule((sched as { schedule: typeof ciSchedule }).schedule ?? null)
      setCiCheckIns((ci as { checkIns: typeof ciCheckIns }).checkIns ?? [])
    }).catch(() => setCiSchedule(null))
  }, [clientId, tab])

  // Load trainer programs lazily when programs or schedule tab is first opened
  useEffect(() => {
    if ((tab === 'programs' || tab === 'schedule') && trainerPrograms === null) {
      fetch('/api/trainer/programs')
        .then(r => r.json())
        .then((d: { programs: TrainerProgramBrief[] }) => setTrainerPrograms(d.programs ?? []))
        .catch(() => setTrainerPrograms([]))
    }
  }, [tab, trainerPrograms])

  const handleRemove = async () => {
    const r = await fetch(`/api/trainer/clients/${clientId}/remove`, { method: 'POST' })
    if (r.ok) router.push('/trainer')
  }

  const [ciError, setCiError] = useState('')
  const refreshCheckIns = async () => {
    const endpoint = `/api/trainer/clients/${clientId}/checkins`
    const [schedule, history] = await Promise.all([fetch(endpoint + '/schedule'), fetch(endpoint)])
    if (!schedule.ok || !history.ok) throw new Error('Could not refresh check-ins.')
    setCiSchedule((await schedule.json()).schedule)
    setCiCheckIns((await history.json()).checkIns)
  }
  const handleCiSetup = async (action: 'create' | 'move' | 'pause') => {
    setCiSaving(true)
    setCiError('')
    try {
      const body = action === 'create' ? { firstDueDate: ciFirstDate, cadence: ciCadence }
        : action === 'move' ? { nextDueDate: ciFirstDate }
        : { paused: typeof ciSchedule === 'object' && ciSchedule?.pausedAt === null }
      const response = await fetch(`/api/trainer/clients/${clientId}/checkins/schedule`, {
        method: action === 'create' ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) throw new Error((await response.json()).error ?? 'Could not save check-in schedule.')
      await refreshCheckIns()
      setCiSetupOpen(false)
    } catch (error) {
      setCiError(error instanceof Error ? error.message : 'Could not save check-in schedule.')
    } finally {
      setCiSaving(false)
    }
  }

  const handleCiMarkReviewed = async (checkInId: string) => {
    setCiMarkingId(checkInId)
    setCiError('')
    try {
      const response = await fetch(`/api/trainer/clients/${clientId}/checkins/${checkInId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewed: true }),
      })
      if (!response.ok) throw new Error('Could not mark check-in reviewed.')
      await refreshCheckIns()
    } catch (error) {
      setCiError(error instanceof Error ? error.message : 'Could not review check-in.')
    } finally {
      setCiMarkingId(null)
    }
  }

  const handleTrainerLogSubmit = async () => {
    const weightKg = tLogWeight ? (unit === 'lbs' ? Number(tLogWeight) / 2.20462 : Number(tLogWeight)) : undefined
    const chestCm  = tLogChest  ? (bUnit === 'in' ? Number(tLogChest) * 2.54  : Number(tLogChest))  : undefined
    const waistCm  = tLogWaist  ? (bUnit === 'in' ? Number(tLogWaist) * 2.54  : Number(tLogWaist))  : undefined
    const hipsCm   = tLogHips   ? (bUnit === 'in' ? Number(tLogHips)  * 2.54  : Number(tLogHips))   : undefined
    if (!weightKg && !chestCm && !waistCm && !hipsCm) { setTLogError('Enter at least one measurement.'); return }
    setTLogSaving(true); setTLogError(null)
    const r = await fetch(`/api/trainer/clients/${clientId}/measurements`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: tLogDate, weightKg, chestCm, waistCm, hipsCm }),
    })
    setTLogSaving(false)
    if (!r.ok) { setTLogError('Failed to save. Try again.'); return }
    const { entry } = await r.json() as { entry: TrainerMeasurementEntry }
    setMData(prev => prev && prev !== 'loading' ? { ...prev, entries: [entry, ...prev.entries] } : prev)
    setTLogWeight(''); setTLogChest(''); setTLogWaist(''); setTLogHips(''); setTrainerLogOpen(false)
  }

  const startEditTarget = (t: TrainerTarget) => {
    const displayVal = t.targetType === 'body_weight_kg' ? String(toDisplay(t.targetValue)) : String(t.targetValue)
    setEditingTargetId(t.id)
    setEditingTargetValue(displayVal)
  }

  const saveEditTarget = async (t: TrainerTarget) => {
    const parsed = parseFloat(editingTargetValue)
    if (isNaN(parsed)) return
    const storedValue = t.targetType === 'body_weight_kg' && unit === 'lbs'
      ? parsed / 2.20462
      : parsed
    setSavingTargetId(t.id)
    setTargetEditError(null)
    const r = await fetch(`/api/trainer/clients/${clientId}/targets/${t.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: storedValue }),
    })
    if (r.ok) {
      setEditingTargetId(null)
      await fetchDetail()
    } else {
      setTargetEditError('Failed to save. Try again.')
    }
    setSavingTargetId(null)
  }

  const removeTarget = async (t: TrainerTarget) => {
    if (!confirm('Remove this target? This cannot be undone.')) return
    setDeletingTargetId(t.id)
    setTargetDeleteErrors(prev => { const next = { ...prev }; delete next[t.id]; return next })
    const r = await fetch(`/api/trainer/clients/${clientId}/targets/${t.id}`, { method: 'DELETE' })
    if (r.ok) {
      setDetail(prev => prev ? { ...prev, trainerTargets: prev.trainerTargets.filter(x => x.id !== t.id) } : prev)
    } else {
      setTargetDeleteErrors(prev => ({ ...prev, [t.id]: 'Could not remove. Try again.' }))
    }
    setDeletingTargetId(null)
  }

  const deleteNote = async (noteId: string) => {
    setDeletingNote(noteId)
    await fetch(`/api/trainer/clients/${clientId}/notes`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: noteId }),
    })
    await fetchDetail()
    setDeletingNote(null)
  }

  if (loading) return (
    <div className="flex justify-center py-20">
      <Loader2 className="size-6 animate-spin text-zinc-400" />
    </div>
  )

  if (!detail) return (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center">
      <p className="text-sm text-zinc-500">Client not found or access denied.</p>
    </div>
  )

  const { profile, goals, recentWorkouts, personalRecords, assignedPrograms, trainerTargets, trainerNotes, pendingDrafts, compliance, unreadMessageCount } = detail

  const compliancePct = compliance.total > 0 ? Math.round((compliance.completed / compliance.total) * 100) : null

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 md:px-8">

      {/* Header */}
      <div className="mb-6 flex items-center gap-3 rounded-2xl border border-emerald-500 bg-zinc-900/80 backdrop-blur-sm px-5 py-4">
        <Link href="/trainer" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors">
          <ArrowLeft className="size-4 text-white" />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-black text-white truncate">
            {profile?.displayName ?? 'Client'}
          </h1>
          {profile?.fitnessLevel && (
            <p className="text-xs text-zinc-300 capitalize">{profile.fitnessLevel}</p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {pendingDrafts > 0 && (
            <Link href="/trainer/drafts" className="flex items-center gap-1.5 rounded-xl border border-amber-200 dark:border-amber-800/40 bg-amber-50 dark:bg-amber-900/10 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:opacity-90 transition-opacity">
              <FileText className="size-3.5" />
              {pendingDrafts} draft{pendingDrafts !== 1 ? 's' : ''}
            </Link>
          )}
          {confirmRemove ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-red-600 dark:text-red-400">Remove?</span>
              <button onClick={handleRemove} className="rounded-lg bg-red-600 text-white px-3 py-1.5 text-xs font-bold hover:bg-red-700">Confirm</button>
              <button onClick={() => setConfirmRemove(false)} className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-800">Cancel</button>
            </div>
          ) : (
            <button onClick={() => setConfirmRemove(true)} className="rounded-xl border border-zinc-200 dark:border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors">
              Remove
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex overflow-x-auto border-b border-zinc-100 dark:border-zinc-800 mb-5">
        {(['overview', 'workouts', 'nutrition', 'programs', 'notes', 'messages', 'schedule'] as const).map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              'px-3 py-2.5 text-sm font-medium capitalize border-b-2 -mb-px transition-colors',
              tab === t
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
            )}
          >
            {t}
            {t === 'notes' && trainerNotes.length > 0 && (
              <span className="ml-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-500">{trainerNotes.length}</span>
            )}
            {t === 'messages' && unreadMessageCount > 0 && (
              <span className="ml-1 inline-flex size-2 rounded-full bg-red-500" />
            )}
          </button>
        ))}
      </div>

      {/* Overview tab */}
      {tab === 'overview' && (
        <div className="space-y-4">

          {/* Progress & Goals — intake + existing goals combined */}
          <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
            <button
              onClick={() => setGoalsExpanded(e => !e)}
              className="flex w-full items-center justify-between px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wide">Progress &amp; Goals</span>
              {goalsExpanded ? <ChevronUp className="size-4 text-zinc-400" /> : <ChevronDown className="size-4 text-zinc-400" />}
            </button>

            {goalsExpanded && (
              <div className="border-t border-zinc-100 dark:border-zinc-800 divide-y divide-zinc-100 dark:divide-zinc-800">
                {intake === 'loading' ? (
                  <div className="px-4 py-3 flex items-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="size-3.5 animate-spin" /> Loading intake…
                  </div>
                ) : intake === null ? (
                  <div className="px-4 py-3">
                    <p className="text-xs text-zinc-400">No intake submitted yet.</p>
                  </div>
                ) : (
                  <div className="px-4 py-3 space-y-3">
                    {intake.submittedAt && (
                      <p className="text-[11px] text-zinc-400">Submitted {intake.submittedAt.slice(0, 10)}</p>
                    )}
                    {intake.intro && (
                      <div>
                        <p className="text-[11px] font-semibold text-zinc-400 uppercase mb-1">About</p>
                        <p className="text-sm text-zinc-700 dark:text-zinc-300">{intake.intro}</p>
                      </div>
                    )}
                    {intake.goals?.length > 0 && (
                      <div>
                        <p className="text-[11px] font-semibold text-zinc-400 uppercase mb-1">Goals</p>
                        <div className="flex flex-wrap gap-1.5">
                          {intake.goals.map(g => (
                            <span key={g} className="rounded-full bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 text-[11px] font-medium">{g}</span>
                          ))}
                        </div>
                      </div>
                    )}
                    {intake.trainingExperience && (
                      <div>
                        <p className="text-[11px] font-semibold text-zinc-400 uppercase mb-1">Experience</p>
                        <p className="text-sm text-zinc-700 dark:text-zinc-300 capitalize">{intake.trainingExperience}</p>
                      </div>
                    )}
                    {intake.equipment?.length > 0 && (
                      <div>
                        <p className="text-[11px] font-semibold text-zinc-400 uppercase mb-1">Equipment</p>
                        <p className="text-sm text-zinc-700 dark:text-zinc-300">{intake.equipment.join(', ')}</p>
                      </div>
                    )}
                    {intake.availableDays?.length > 0 && (
                      <div>
                        <p className="text-[11px] font-semibold text-zinc-400 uppercase mb-1">Training days</p>
                        <p className="text-sm text-zinc-700 dark:text-zinc-300">
                          {intake.availableDays.map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ')}
                        </p>
                      </div>
                    )}
                    {intake.movementsToAvoid && (
                      <div>
                        <p className="text-[11px] font-semibold text-zinc-400 uppercase mb-1">Avoid</p>
                        <p className="text-sm text-zinc-700 dark:text-zinc-300">{intake.movementsToAvoid}</p>
                      </div>
                    )}
                    {(intake.startingWeightKg || intake.measurements) && (
                      <div>
                        <p className="text-[11px] font-semibold text-zinc-400 uppercase mb-1">Starting measurements</p>
                        <div className="flex flex-wrap gap-3 text-sm text-zinc-700 dark:text-zinc-300">
                          {intake.startingWeightKg && <span>Weight: {weight(Number(intake.startingWeightKg))}</span>}
                          {intake.measurements?.['chest'] && <span>Chest: {bToDisplay(intake.measurements['chest'])} {bUnit}</span>}
                          {intake.measurements?.['waist'] && <span>Waist: {bToDisplay(intake.measurements['waist'])} {bUnit}</span>}
                          {intake.measurements?.['hips']  && <span>Hips: {bToDisplay(intake.measurements['hips'])} {bUnit}</span>}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {goals.length > 0 && (
                  <div className="px-4 py-3">
                    <p className="text-[11px] font-semibold text-zinc-400 uppercase mb-2">Training goals</p>
                    <div className="space-y-1.5">
                      {goals.map((g, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold text-zinc-500 capitalize">{g.type.replace('_', ' ')}</span>
                          <span className="text-sm text-zinc-700 dark:text-zinc-300 flex-1">{g.title}</span>
                          {g.targetDate && <span className="text-xs text-zinc-400">{g.targetDate.slice(0, 10)}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <section className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Check-ins</h2>
              {ciSchedule === null && (
                <button className="text-sm text-emerald-500" onClick={() => setCiSetupOpen(true)}>Schedule check-in</button>
              )}
            </div>
            {ciSchedule === 'loading' && <p role="status" className="text-sm">Loading check-ins…</p>}
            {ciSchedule && ciSchedule !== 'loading' && (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span>{ciSchedule.pausedAt ? 'Paused' : ciCheckIns.find(c => c.status === 'scheduled')?.dueDate.slice(0, 10) ?? 'No upcoming check-in'}</span>
                <button className="text-emerald-500" onClick={() => {
                  setCiFirstDate(ciSchedule.nextDueDate.slice(0, 10))
                  setCiSetupOpen(true)
                }}>Set next date</button>
                <button className="text-emerald-500" disabled={ciSaving} onClick={() => void handleCiSetup('pause')}>
                  {ciSchedule.pausedAt ? 'Resume' : 'Pause'}
                </button>
              </div>
            )}
            {ciSetupOpen && (
              <div className="flex flex-wrap items-end gap-2 text-sm">
                <label className="grid gap-1">
                  Due date
                  <input className="rounded border border-zinc-400 bg-transparent px-2 py-1"
                    type="date" value={ciFirstDate} onChange={e => setCiFirstDate(e.target.value)} />
                </label>
                {!ciSchedule && (
                  <label className="grid gap-1">
                    Frequency
                    <select className="rounded border border-zinc-400 bg-white px-2 py-1 dark:bg-zinc-900"
                      value={ciCadence} onChange={e => setCiCadence(e.target.value as typeof ciCadence)}>
                      <option value="weekly">Weekly</option>
                      <option value="biweekly">Every two weeks</option>
                      <option value="monthly">Monthly</option>
                      <option value="one_time">One time</option>
                    </select>
                  </label>
                )}
                <button className="rounded bg-emerald-700 px-3 py-1 text-white" disabled={ciSaving || !ciFirstDate}
                  onClick={() => void handleCiSetup(ciSchedule ? 'move' : 'create')}>Save date</button>
                <button onClick={() => setCiSetupOpen(false)}>Cancel</button>
              </div>
            )}
            {ciCheckIns.filter(c => c.status === 'submitted' || c.status === 'reviewed').map(checkIn => (
              <div key={checkIn.id} className="space-y-2 rounded-xl border border-zinc-200 p-3 text-sm dark:border-zinc-800">
                <p className="font-medium">{checkIn.dueDate.slice(0, 10)} · {checkIn.status === 'reviewed' ? 'Reviewed' : 'Submitted'}</p>
                {checkIn.wentWell && <p><strong>Went well:</strong> {checkIn.wentWell}</p>}
                {checkIn.gotInTheWay && <p><strong>Got in the way:</strong> {checkIn.gotInTheWay}</p>}
                {checkIn.wantsHelpWith && <p><strong>Wants help with:</strong> {checkIn.wantsHelpWith}</p>}
                {checkIn.status === 'submitted' && <button className="text-emerald-500" disabled={!!ciMarkingId}
                  onClick={() => void handleCiMarkReviewed(checkIn.id)}>Mark reviewed</button>}
              </div>
            ))}
            {ciError && <p role="alert" className="text-sm text-red-500">{ciError}</p>}
          </section>

          {/* Measurements */}
          <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
            <div className="px-4 py-3">
              <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide mb-2">Measurements</p>
              {mData === 'loading' ? (
                <div className="flex items-center gap-2 text-xs text-zinc-400"><Loader2 className="size-3.5 animate-spin" /> Loading…</div>
              ) : mData === null ? (
                <p className="text-xs text-zinc-400">Client hasn&apos;t shared measurements yet.</p>
              ) : (
                <div className="space-y-3">
                  {/* Baseline */}
                  {mData.baseline && (
                    <div>
                      <p className="text-[11px] font-semibold text-zinc-400 uppercase mb-1">Starting point (from intake)</p>
                      <div className="flex flex-wrap gap-3 text-xs text-zinc-600 dark:text-zinc-400">
                        {mData.baseline.weightKg != null && <span>Weight: {toDisplay(mData.baseline.weightKg)} {unit}</span>}
                        {mData.baseline.chestCm  != null && <span>Chest: {bToDisplay(mData.baseline.chestCm)} {bUnit}</span>}
                        {mData.baseline.waistCm  != null && <span>Waist: {bToDisplay(mData.baseline.waistCm)} {bUnit}</span>}
                        {mData.baseline.hipsCm   != null && <span>Hips: {bToDisplay(mData.baseline.hipsCm)} {bUnit}</span>}
                      </div>
                    </div>
                  )}

                  {/* Recent entries */}
                  {mData.entries.slice(0, 5).map(e => {
                    const weightChange = mData.baseline?.weightKg != null && e.weightKg != null
                      ? Number(e.weightKg) - mData.baseline.weightKg : null
                    const displayChange = weightChange != null ? (unit === 'lbs' ? weightChange * 2.20462 : weightChange) : null
                    const isMe = e.loggedByUser.id !== clientId
                    return (
                      <div key={e.id} className="rounded-xl border border-zinc-100 dark:border-zinc-800 px-3 py-2">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">{e.date.slice(0, 10)}</span>
                          <span className="text-[11px] text-zinc-400">{isMe ? 'by you' : `by ${e.loggedByUser.displayName ?? 'client'}`}</span>
                        </div>
                        <div className="flex flex-wrap gap-2 text-xs text-zinc-500">
                          {e.weightKg != null && (
                            <span>
                              {toDisplay(Number(e.weightKg))} {unit}
                              {displayChange != null && (
                                <span className={cn('ml-1 font-semibold', displayChange < 0 ? 'text-emerald-500' : displayChange > 0 ? 'text-amber-500' : '')}>
                                  ({displayChange > 0 ? '+' : ''}{Math.round(Math.abs(displayChange) * 10) / 10} {unit})
                                </span>
                              )}
                            </span>
                          )}
                          {e.chestCm != null && <span>Chest: {bToDisplay(Number(e.chestCm))} {bUnit}</span>}
                          {e.waistCm != null && <span>Waist: {bToDisplay(Number(e.waistCm))} {bUnit}</span>}
                          {e.hipsCm  != null && <span>Hips: {bToDisplay(Number(e.hipsCm))} {bUnit}</span>}
                        </div>
                      </div>
                    )
                  })}

                  {/* Trainer log form */}
                  {mData.trainerCanLog && (
                    !trainerLogOpen ? (
                      <button onClick={() => setTrainerLogOpen(true)} className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:opacity-80">
                        <Plus className="size-3.5" /> Log measurement
                      </button>
                    ) : (
                      <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 p-3 space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[11px] text-zinc-400 block mb-1">Date</label>
                            <input type="date" value={tLogDate} onChange={e => setTLogDate(e.target.value)}
                              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1.5 text-xs text-zinc-900 dark:text-white focus:outline-none" />
                          </div>
                          <div>
                            <label className="text-[11px] text-zinc-400 block mb-1">Weight ({unit})</label>
                            <input type="number" value={tLogWeight} onChange={e => setTLogWeight(e.target.value)} placeholder="—"
                              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1.5 text-xs text-zinc-900 dark:text-white focus:outline-none" />
                          </div>
                          <div>
                            <label className="text-[11px] text-zinc-400 block mb-1">Chest ({bUnit})</label>
                            <input type="number" value={tLogChest} onChange={e => setTLogChest(e.target.value)} placeholder="—"
                              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1.5 text-xs text-zinc-900 dark:text-white focus:outline-none" />
                          </div>
                          <div>
                            <label className="text-[11px] text-zinc-400 block mb-1">Waist ({bUnit})</label>
                            <input type="number" value={tLogWaist} onChange={e => setTLogWaist(e.target.value)} placeholder="—"
                              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1.5 text-xs text-zinc-900 dark:text-white focus:outline-none" />
                          </div>
                          <div>
                            <label className="text-[11px] text-zinc-400 block mb-1">Hips ({bUnit})</label>
                            <input type="number" value={tLogHips} onChange={e => setTLogHips(e.target.value)} placeholder="—"
                              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1.5 text-xs text-zinc-900 dark:text-white focus:outline-none" />
                          </div>
                        </div>
                        {tLogError && <p className="text-xs text-red-500">{tLogError}</p>}
                        <div className="flex gap-2">
                          <button onClick={() => { setTrainerLogOpen(false); setTLogError(null) }}
                            className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 py-1.5 text-xs font-semibold text-zinc-500">
                            Cancel
                          </button>
                          <button onClick={() => void handleTrainerLogSubmit()} disabled={tLogSaving}
                            className="flex-1 flex items-center justify-center gap-1 rounded-lg bg-emerald-600 text-white py-1.5 text-xs font-bold hover:bg-emerald-700 disabled:opacity-40">
                            {tLogSaving ? <Loader2 className="size-3 animate-spin" /> : null} Log
                          </button>
                        </div>
                      </div>
                    )
                  )}
                  {!mData.trainerCanLog && mData.entries.length === 0 && (
                    <p className="text-xs text-zinc-400">Client hasn&apos;t allowed trainer entries yet.</p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Trainer targets */}
          <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide flex items-center gap-1.5">
                <Target className="size-3.5" /> Targets you set
              </p>
              <TargetSetter clientId={clientId} onSaved={fetchDetail} />
            </div>
            {trainerTargets.length === 0 ? (
              <p className="text-sm text-zinc-400">No targets set yet.</p>
            ) : (
              <div className="space-y-1.5">
                {trainerTargets.map((t) => (
                  <div key={t.id}>
                    <div className="flex items-center gap-2 text-sm">
                      <span className="text-zinc-500 flex-1">
                        {TARGET_LABEL[t.targetType] ?? t.targetType.replace(/_/g, ' ')}
                      </span>
                      {editingTargetId === t.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            value={editingTargetValue}
                            onChange={e => { setEditingTargetValue(e.target.value); setTargetEditError(null) }}
                            className="w-20 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 px-2 py-1 text-sm text-zinc-900 dark:text-white focus:outline-none"
                            autoFocus
                          />
                          <span className="text-xs text-zinc-400">{t.targetType === 'body_weight_kg' ? unit : t.unit}</span>
                          <button
                            onClick={() => void saveEditTarget(t)}
                            disabled={savingTargetId === t.id}
                            className="flex size-6 items-center justify-center rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40"
                          >
                            {savingTargetId === t.id ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                          </button>
                          <button
                            onClick={() => { setEditingTargetId(null); setTargetEditError(null) }}
                            className="flex size-6 items-center justify-center rounded-md border border-zinc-200 dark:border-zinc-700 text-zinc-400 hover:text-zinc-700"
                          >
                            <X className="size-3" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <span className="font-semibold text-zinc-900 dark:text-white">
                            {t.targetType === 'body_weight_kg' ? weight(t.targetValue) : `${t.targetValue} ${t.unit}`}
                          </span>
                          <button
                            onClick={() => startEditTarget(t)}
                            className="flex size-6 items-center justify-center rounded-md text-zinc-300 hover:text-zinc-600 dark:hover:text-zinc-200 transition-colors"
                            aria-label="Edit target"
                          >
                            <Pencil className="size-3" />
                          </button>
                          <button
                            onClick={() => void removeTarget(t)}
                            disabled={deletingTargetId === t.id}
                            className="flex size-6 items-center justify-center rounded-md text-zinc-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-40"
                            aria-label="Remove target"
                          >
                            {deletingTargetId === t.id ? <Loader2 className="size-3 animate-spin" /> : <Trash2 className="size-3" />}
                          </button>
                        </>
                      )}
                    </div>
                    {editingTargetId === t.id && targetEditError && (
                      <p className="text-xs text-red-500 mt-0.5 pl-0">{targetEditError}</p>
                    )}
                    {targetDeleteErrors[t.id] && (
                      <p className="text-xs text-red-500 mt-0.5">{targetDeleteErrors[t.id]}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* PRs */}
          {personalRecords.length > 0 && (
            <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
              <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide mb-3 flex items-center gap-1.5">
                <Trophy className="size-3.5 text-amber-500" /> Recent PRs
              </p>
              <div className="space-y-1.5">
                {personalRecords.map((pr, i) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <span className="text-zinc-600 dark:text-zinc-400">{pr.name} · {metricLabels[pr.metric]}</span>
                    <span className="shrink-0 ml-2 font-semibold text-zinc-900 dark:text-white">{pr.unit === 'kg' ? weight(Number(pr.value)) : [pr.value, pr.unit].join(' ')}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Workouts tab */}
      {tab === 'nutrition' && <ClientNutrition clientId={clientId} />}

      {tab === 'workouts' && (
        <div className="space-y-2">
          {/* 30-day compliance for trainer-assigned workouts */}
          {compliance.total > 0 && (
            <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3 mb-1">
              <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide mb-2">30-day compliance</p>
              <div className="flex items-center gap-3">
                <div className="flex-1 h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      compliancePct != null && compliancePct >= 80 ? 'bg-emerald-500' :
                      compliancePct != null && compliancePct >= 50 ? 'bg-amber-400' : 'bg-red-400'
                    )}
                    style={{ width: `${compliancePct ?? 0}%` }}
                  />
                </div>
                <span className={cn(
                  'text-sm font-bold shrink-0',
                  compliancePct != null && compliancePct >= 80 ? 'text-emerald-600 dark:text-emerald-400' :
                  compliancePct != null && compliancePct >= 50 ? 'text-amber-600 dark:text-amber-400' : 'text-red-500'
                )}>
                  {compliance.completed}/{compliance.total}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-1">
                trainer-assigned workouts completed in the last 30 days
              </p>
            </div>
          )}

          {recentWorkouts.length === 0 ? (
            <p className="text-sm text-zinc-400 py-6 text-center">No workouts recorded yet.</p>
          ) : recentWorkouts.map(w => (
            <details key={w.id} className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3">
              <summary className="cursor-pointer text-sm font-medium">
                {w.assignedById && <Send className="inline size-3 text-emerald-500 mr-1" />}
                {w.programName && w.programName !== w.title ? w.programName + ' — ' : ''}{w.title}
                <div className="mt-1 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                  {(w.completedAt ?? w.scheduledDate ?? '').slice(0, 10)} · {w.totalSets} sets
                  <StatusBadge status={w.status} />
                </div>
              </summary>
              {w.exercises.map(ex => (
                <table key={ex.id} className="mt-4 w-full table-fixed text-left text-xs">
                  <caption className="text-left text-sm font-semibold mb-2">{ex.name}</caption>
                  <thead className="text-zinc-500 dark:text-zinc-400">
                    <tr><th className="w-8">Set</th><th>Prescribed</th><th>Actual</th></tr>
                  </thead>
                  <tbody>{ex.sets.map(row => (
                    <tr key={row.setNumber} className="border-t dark:border-zinc-800">
                      <td>{row.setNumber}</td>
                      <td className="py-2 pr-2">{describeResult(row, true, weight)}</td>
                      <td>{describeResult(row, false, weight)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              ))}
            </details>
          ))}
        </div>
      )}

      {/* Programs tab */}
      {tab === 'programs' && (
        <div className="space-y-3">
          {/* Assign full program */}
          <AssignProgramPanel clientId={clientId} onAssigned={fetchDetail} />

          {/* Send a single workout day */}
          {trainerPrograms === null ? (
            <div className="flex justify-center py-4">
              <Loader2 className="size-4 animate-spin text-zinc-400" />
            </div>
          ) : (
            <WorkoutSender clientId={clientId} programs={trainerPrograms} onSent={fetchDetail} />
          )}

          {/* Assigned programs */}
          {assignedPrograms.length > 0 && (
            <>
              <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide pt-1">Assigned plans</p>
              {assignedPrograms.map(p => (
                <Link
                  key={p.id}
                  href={`/trainer/clients/${clientId}/programs/${p.id}`}
                  className="flex items-center justify-between rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3 hover:border-emerald-300 dark:hover:border-emerald-700 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Dumbbell className="size-4 text-zinc-400" />
                    <p className="text-sm font-medium text-zinc-900 dark:text-white">{p.name}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {p.isActive && (
                      <span className="rounded-full bg-emerald-100 dark:bg-emerald-900/30 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Active</span>
                    )}
                    <ChevronRight className="size-4 text-zinc-300" />
                  </div>
                </Link>
              ))}
            </>
          )}
        </div>
      )}

      {/* Messages tab */}
      {tab === 'messages' && (
        <TrainerClientChat clientId={clientId} />
      )}

      {/* Notes tab */}
      {tab === 'notes' && (
        <div className="space-y-3">
          <NoteComposer clientId={clientId} onSaved={fetchDetail} />

          {trainerNotes.length === 0 ? (
            <p className="text-sm text-zinc-400 py-4 text-center">No notes yet.</p>
          ) : trainerNotes.map(n => (
            <div key={n.id} className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm text-zinc-700 dark:text-zinc-300 flex-1">{n.content}</p>
                <button
                  onClick={() => deleteNote(n.id)}
                  disabled={deletingNote === n.id}
                  className="flex size-6 shrink-0 items-center justify-center rounded-full text-zinc-300 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-400 transition-colors disabled:opacity-40"
                >
                  {deletingNote === n.id ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3" />}
                </button>
              </div>
              <div className="flex items-center gap-2 mt-2">
                <span className="text-xs text-zinc-400">{n.createdAt.slice(0, 10)}</span>
                {n.isPrivate
                  ? <span className="flex items-center gap-1 text-[10px] text-zinc-400"><Lock className="size-3" /> Private</span>
                  : <span className="flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400"><Unlock className="size-3" /> Visible to client</span>
                }
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Schedule tab */}
      {tab === 'schedule' && (
        <TrainerScheduleTab clientId={clientId} programs={trainerPrograms} />
      )}
    </div>
  )
}
