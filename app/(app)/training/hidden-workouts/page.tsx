import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getUser } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { PageHeader } from '@/components/layout/PageHeader'
import { HiddenWorkoutList } from '@/components/training/HiddenWorkoutList'

export const metadata: Metadata = { title: 'Hidden Workouts' }

async function getHiddenWorkouts(userId: string) {
  try {
    return prisma.workout.findMany({
      where: { userId, status: 'completed', hiddenFromRecent: true },
      orderBy: [{ completedAt: 'desc' }, { createdAt: 'desc' }],
      take: 100,
      select: {
        id: true,
        title: true,
        completedAt: true,
        startedAt: true,
        durationSeconds: true,
        _count: { select: { exercises: true } },
      },
    })
  } catch {
    return []
  }
}

export default async function HiddenWorkoutsPage() {
  const user = await getUser()
  if (!user) redirect('/login')

  const hidden = await getHiddenWorkouts(user.id)

  const workouts = hidden.map(w => ({
    id: w.id,
    title: w.title,
    completedAt: w.completedAt?.toISOString() ?? null,
    startedAt: w.startedAt?.toISOString() ?? null,
    durationSeconds: w.durationSeconds,
    exerciseCount: w._count.exercises,
  }))

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 md:px-8">
      <PageHeader
        title="Hidden workouts"
        backHref="/training"
        subtitle="These workouts are hidden from your Recent list but remain in history and statistics."
      />
      <HiddenWorkoutList initialWorkouts={workouts} />
    </div>
  )
}
