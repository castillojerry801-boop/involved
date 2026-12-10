import { notFound } from 'next/navigation'
import { getStarterProgram } from '@/lib/training/starter-programs'
import NewProgramForm from './new-program-form'

export default async function NewProgramPage({
  searchParams,
}: {
  searchParams: Promise<{ starter?: string | string[] }>
}) {
  const { starter } = await searchParams
  if (starter === undefined) return <NewProgramForm />
  if (typeof starter !== 'string') notFound()

  const program = getStarterProgram(starter)
  if (!program) notFound()

  return <NewProgramForm key={starter} starter={program} />
}
