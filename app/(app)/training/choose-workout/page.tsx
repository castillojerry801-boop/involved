import Link from 'next/link'
import { redirect } from 'next/navigation'
import { PageHeader } from '@/components/layout/PageHeader'
import { getUser } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { getStarterProgram, starterPrograms } from '@/lib/training/starter-programs'
import { WorkoutPicker, type WorkoutGroup } from './workout-picker'

export default async function ChooseWorkoutPage({ searchParams }: {
  searchParams: Promise<{ mode?: string; program?: string }>
}) {
  const user = await getUser()
  if (!user) redirect('/login')
  const { mode, program } = await searchParams
  const plan = mode === 'plan'

  const [recent, templates, trainerPrograms] = await Promise.all([
    prisma.workout.findMany({
      where: { userId: user.id, status: 'completed', exercises: { some: {} } },
      orderBy: [{ completedAt: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, title: true },
      take: 12,
    }),
    prisma.workoutTemplate.findMany({
      where: { userId: user.id, exercises: { some: {} } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true },
    }),
    prisma.trainerProgram.findMany({
      where: { trainerId: user.id, isArchived: false, days: { some: { exercises: { some: {} } } } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        days: {
          where: { exercises: { some: {} } },
          orderBy: { sortOrder: 'asc' },
          select: { id: true, name: true },
        },
      },
    }),
  ])

  const groups: WorkoutGroup[] = [
    {
      key: 'recent',
      name: 'Recent workouts',
      options: recent.map(({ id, title }) => ({ key: id, name: title, source: { kind: 'recent', id } })),
    },
    {
      key: 'templates',
      name: 'Saved templates',
      options: templates.map(({ id, name }) => ({ key: id, name, source: { kind: 'template', id } })),
    },
    ...trainerPrograms.map(({ id, name, days }): WorkoutGroup => ({
      key: id,
      name: `My trainer program · ${name}`,
      options: days.map(day => ({ key: day.id, name: day.name, source: { kind: 'trainer', id, dayId: day.id } })),
    })),
    ...starterPrograms.map(({ slug, name }): WorkoutGroup => ({
      key: slug,
      name: `Involved · ${name}`,
      options: (getStarterProgram(slug)?.days ?? []).map(day => ({
        key: day.key,
        name: day.name,
        source: { kind: 'starter', id: slug, dayId: day.key },
      })),
    })),
  ]

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 md:px-8">
      <PageHeader title={plan ? 'Plan a workout' : 'Choose a workout'} backHref="/training" />
      <div className="mb-5 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
        <Link href={plan ? '/training/log?mode=plan' : '/training/log'} className="text-emerald-700 dark:text-emerald-400">
          Build a new workout
        </Link>
        <Link href="/training/programs" className="text-emerald-700 dark:text-emerald-400">
          My training programs
        </Link>
      </div>
      <WorkoutPicker groups={groups.filter(group => group.options.length > 0)} plan={plan} openGroup={program} />
    </div>
  )
}
