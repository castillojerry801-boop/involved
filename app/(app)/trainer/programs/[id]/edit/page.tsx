'use client'

import { use, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import {
  ProgramBuilderForm,
  type DayDraft,
  type SaveProgramBody,
  uid,
} from '@/components/trainer/ProgramBuilderForm'

// ─── Types (matches GET /api/trainer/programs/[id] response) ─────────────────

interface LoadedSet {
  setNumber:      number
  targetRepsMin?: number | null
  targetRepsMax?: number | null
  targetWeightKg?: number | string | null
  targetDistanceM?: number | string | null
  targetDurationSeconds?: number | null
  setType?: import('@/components/trainer/ProgramBuilderForm').SetDraft['setType']
  targetWeightPercent?: number | null
  targetRir?: number | null
  notes?: string | null
  restSeconds?:   number | null
}

interface LoadedExercise {
  id:            string
  exerciseId:    string
  exerciseName?: string | null
  sortOrder:     number
  trackingType:  string
  notes?:        string | null
  restSeconds?:  number | null
  sets:          LoadedSet[]
}

interface LoadedDay {
  id:        string
  name:      string
  sortOrder: number
  exercises: LoadedExercise[]
}

interface LoadedProgram {
  id:              string
  name:            string
  description?:    string | null
  level?:          string | null
  durationWeeks?:  number | null
  sessionsPerWeek?: number | null
  days:            LoadedDay[]
}

// ─── Conversion: API response → builder draft state ───────────────────────────

function programToDayDrafts(program: LoadedProgram): DayDraft[] {
  return program.days.map(day => ({
    id:       uid(),
    name:     day.name,
    expanded: true,
    exercises: day.exercises.map((ex, ei) => ({
      id:           uid(),
      exerciseId:   ex.exerciseId,
      exerciseName: ex.exerciseName ?? ex.exerciseId,
      sortOrder:    ei,
      trackingType: ex.trackingType,
      notes:        ex.notes ?? undefined,
      restSeconds:  ex.restSeconds ?? undefined,
      expanded:     true,
      sets: ex.sets.map(s => ({
        setNumber:      s.setNumber,
        targetRepsMin:  s.targetRepsMin ?? undefined,
        targetRepsMax:  s.targetRepsMax ?? undefined,
        targetWeightKg: s.targetWeightKg != null ? Number(s.targetWeightKg) : undefined,
        targetDistanceM: s.targetDistanceM != null ? Number(s.targetDistanceM) : undefined,
        targetDurationSeconds: s.targetDurationSeconds ?? undefined,
        setType: s.setType,
        targetWeightPercent: s.targetWeightPercent ?? undefined,
        targetRir: s.targetRir ?? undefined,
        notes: s.notes ?? undefined,
        restSeconds:    s.restSeconds ?? undefined,
      })),
    })),
  }))
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function EditTrainerProgramPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id }   = use(params)
  const router   = useRouter()
  const [program, setProgram] = useState<LoadedProgram | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    fetch(`/api/trainer/programs/${id}`)
      .then(async r => {
        if (!r.ok) { setNotFound(true); return }
        const d = await r.json() as { program: LoadedProgram }
        setProgram(d.program)
      })
      .finally(() => setLoading(false))
  }, [id])

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[40vh]">
        <Loader2 className="size-6 animate-spin text-zinc-400" />
      </div>
    )
  }

  if (notFound || !program) {
    return <div className="p-6 text-sm text-red-500">Program not found.</div>
  }

  const initialDays = programToDayDrafts(program)

  async function onSave(body: SaveProgramBody) {
    const r = await fetch(`/api/trainer/programs/${id}`, {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    })
    const d = await r.json() as { program?: { id: string }; error?: string }
    if (r.ok) {
      router.push(`/trainer/programs/${id}`)
    }
    return d
  }

  return (
    <ProgramBuilderForm
      title={program.name}
      cancelHref={`/trainer/programs/${id}`}
      initialName={program.name}
      initialDesc={program.description ?? ''}
      initialLevel={program.level ?? ''}
      initialDurationWeeks={program.durationWeeks ? String(program.durationWeeks) : ''}
      initialSessionsPerWeek={program.sessionsPerWeek ? String(program.sessionsPerWeek) : ''}
      initialDays={initialDays}
      onSave={onSave}
    />
  )
}
