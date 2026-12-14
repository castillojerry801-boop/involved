import { avatarUrl } from '@/lib/avatar'
import 'server-only'
import { bestRecords } from '@/lib/trainer/results'
import { getExerciseById, isCustomExerciseId } from '@/lib/exercises'
import { prefetchYmvMeta } from '@/lib/ymove/resolver'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { assertTrainerClientAccess } from '@/lib/subscription/entitlements'

type Params = { params: Promise<{ clientId: string }> }

/**
 * GET /api/trainer/clients/[clientId]
 * Full client detail view for an authorized trainer.
 */
export async function GET(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId } = await params

  try {
    await assertTrainerClientAccess(user.id, clientId)
  } catch {
    return Response.json({ error: 'Unauthorized' }, { status: 403 })
  }

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)

  try {
    const [
      profile,
      goals,
      recentWorkouts,
      personalRecords,
      assignedPrograms,
      trainerTargets,
      trainerNotes,
      pendingDrafts,
      complianceWorkouts,
      unreadMessageCount,
    ] = await Promise.all([
      prisma.profile.findUnique({
        where:  { id: clientId },
        select: {
          id: true, displayName: true, avatarUrl: true,
          fitnessLevel: true, heightCm: true, weightKg: true,
          subscriptionTier: true, createdAt: true,
        },
      }),

      prisma.goal.findMany({
        where:   { userId: clientId, status: 'active' },
        orderBy: { createdAt: 'desc' },
        take:    10,
      }),

      prisma.workout.findMany({
        where:   { userId: clientId },
        orderBy: { scheduledDate: 'desc' },
        take:    20,
        include: {
          programDay: { select: { program: { select: { name: true, userId: true } } } },
          exercises: {
            orderBy: { order: 'asc' },
            select: {
              id: true, exerciseId: true,
              sets: {
                orderBy: { setNumber: 'asc' },
                select: {
                  setNumber: true, completed: true,
                  targetReps: true, targetRepsMin: true, targetRepsMax: true, targetWeightKg: true,
                  targetDurationSeconds: true, targetDistanceM: true,
                  actualReps: true, actualWeightKg: true, actualDurationSeconds: true, actualDistanceM: true,
                },
              },
            },
          },
        },
      }),

      prisma.personalRecord.findMany({
        where:   { userId: clientId },
        orderBy: { achievedAt: 'desc' },
        take:    100,
      }),

      prisma.program.findMany({
        where:   { userId: clientId, trainerCreatedById: user.id },
        include: { days: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { createdAt: 'desc' },
      }),

      prisma.trainerClientTarget.findMany({
        where:   { trainerId: user.id, clientId },
        orderBy: { effectiveDate: 'desc' },
      }),

      prisma.trainerNote.findMany({
        where:   { trainerId: user.id, clientId },
        orderBy: { createdAt: 'desc' },
        take:    20,
      }),

      prisma.vTrainerDraft.count({
        where: { trainerId: user.id, clientId, status: 'pending' },
      }),

      // Workouts assigned by this trainer in the last 30 days that are due (scheduled in the past)
      prisma.workout.findMany({
        where: {
          userId: clientId,
          assignedById: user.id,
          scheduledDate: { gte: thirtyDaysAgo, lte: new Date() },
        },
        select: { id: true, status: true, completedAt: true },
      }),

      // Unread messages from client
      prisma.trainerClientThread.findUnique({
        where:  { trainerId_clientId: { trainerId: user.id, clientId } },
        select: { id: true },
      }).then(thread => thread
        ? prisma.trainerClientMessage.count({
            where: { threadId: thread.id, senderId: clientId, readAt: null },
          })
        : 0
      ),
    ])

    const records = bestRecords(personalRecords).slice(0, 10)
    const ids = [...new Set([...records.map(r => r.exerciseId),
      ...recentWorkouts.flatMap(w => w.exercises.map(e => e.exerciseId))])]
    const customIds = ids.filter(isCustomExerciseId)
    const [catalog, custom] = await Promise.all([
      prefetchYmvMeta(ids, prisma),
      customIds.length ? prisma.customExercise.findMany({
        where: { userId: clientId, id: { in: customIds } }, select: { id: true, name: true },
      }) : [],
    ])
    const names = new Map(custom.map(e => [e.id, e.name]))
    const exerciseName = (id: string) => names.get(id) ?? catalog.get(id)?.name
      ?? getExerciseById(id)?.name ?? 'Unknown exercise'

    const completedCount = complianceWorkouts.filter(
      w => w.status === 'completed' || w.completedAt != null
    ).length

    return Response.json({
      profile: profile && { ...profile, avatarUrl: avatarUrl(clientId, profile.avatarUrl) },
      goals,
      recentWorkouts: recentWorkouts.map(({ programDay, exercises, ...w }) => ({
        ...w,
        programName: programDay?.program.userId === clientId ? programDay.program.name : null,
        exercises: exercises.map(ex => ({ ...ex, name: exerciseName(ex.exerciseId) })),
        totalSets: exercises.reduce((n, ex) => n + ex.sets.filter(s => s.completed).length, 0),
      })),
      personalRecords: records.map(pr => ({ ...pr, name: exerciseName(pr.exerciseId) })),
      assignedPrograms,
      trainerTargets,
      trainerNotes,
      pendingDrafts,
      compliance: { total: complianceWorkouts.length, completed: completedCount },
      unreadMessageCount,
    })
  } catch {
    return Response.json({ error: 'Failed to load client detail' }, { status: 500 })
  }
}
