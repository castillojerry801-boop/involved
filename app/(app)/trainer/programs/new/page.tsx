'use client'

import { useRouter } from 'next/navigation'
import { ProgramBuilderForm, type SaveProgramBody } from '@/components/trainer/ProgramBuilderForm'

export default function NewTrainerProgramPage() {
  const router = useRouter()

  async function onSave(body: SaveProgramBody) {
    const r = await fetch('/api/trainer/programs', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    })
    const d = await r.json() as { program?: { id: string }; error?: string }
    if (r.ok && d.program) {
      router.push(`/trainer/programs/${d.program.id}`)
    }
    return d
  }

  return (
    <ProgramBuilderForm
      title="New Program"
      cancelHref="/trainer/programs"
      onSave={onSave}
    />
  )
}
