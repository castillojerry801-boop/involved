import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getUser } from '@/lib/supabase/server'
import { getHiddenWorkoutPage } from '@/lib/training/hidden-workouts'
import { PageHeader } from '@/components/layout/PageHeader'
import { HiddenWorkoutList } from '@/components/training/HiddenWorkoutList'

export const metadata: Metadata = { title: 'Hidden Workouts' }

export default async function HiddenWorkoutsPage() {
  const user = await getUser()
  if (!user) redirect('/login')

  const { workouts, nextCursor } = await getHiddenWorkoutPage(user.id)

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 md:px-8">
      <PageHeader
        title="Hidden workouts"
        backHref="/training"
        subtitle="These workouts are hidden from your Recent list but remain in history and statistics."
      />
      <HiddenWorkoutList initialWorkouts={workouts} initialNextCursor={nextCursor} />
    </div>
  )
}
