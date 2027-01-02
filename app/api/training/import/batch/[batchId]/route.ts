/**
 * DELETE /api/training/import/batch/[batchId]
 *
 * Rolls back an import batch by deleting all workouts created in the batch,
 * then marks the batch as rolled_back.
 *
 * Uses deleteWorkoutWithReconciliation to maintain PR integrity.
 * Each workout is deleted sequentially to avoid contention; partial rollback
 * results are recorded in the batch error log.
 *
 * Security: batch ownership is verified via userId.
 */

import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { deleteWorkoutWithReconciliation } from '@/lib/training/delete-workout'

type Params = { params: Promise<{ batchId: string }> }

export async function DELETE(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { batchId } = await params

  const batch = await prisma.importBatch.findFirst({
    where: { id: batchId, userId: user.id },
    select: { id: true, status: true },
  })
  if (!batch) return Response.json({ error: 'Batch not found.' }, { status: 404 })
  if (batch.status === 'rolled_back') {
    return Response.json({ error: 'Batch is already rolled back.' }, { status: 409 })
  }

  const workouts = await prisma.workout.findMany({
    where: { importBatchId: batchId, userId: user.id },
    select: { id: true },
  })

  let deleted = 0
  const deleteErrors: string[] = []

  for (const { id: workoutId } of workouts) {
    const result = await deleteWorkoutWithReconciliation(workoutId, user.id, prisma)
    if (result.ok) {
      deleted++
    } else {
      deleteErrors.push(`Workout ${workoutId}: ${result.error ?? 'unknown error'}`)
    }
  }

  await prisma.importBatch.update({
    where: { id: batchId },
    data: {
      status: 'rolled_back',
      completedAt: new Date(),
      errors: deleteErrors.length ? deleteErrors : undefined,
    },
  })

  return Response.json({ batchId, deleted, errors: deleteErrors })
}

export async function GET(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { batchId } = await params

  const batch = await prisma.importBatch.findFirst({
    where: { id: batchId, userId: user.id },
    select: {
      id: true,
      source: true,
      status: true,
      totalWorkouts: true,
      importedCount: true,
      skippedCount: true,
      errorCount: true,
      createdAt: true,
      completedAt: true,
    },
  })
  if (!batch) return Response.json({ error: 'Batch not found.' }, { status: 404 })

  return Response.json({ batch })
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { batchId } = await params

  const batch = await prisma.importBatch.findFirst({
    where: { id: batchId, userId: user.id },
    select: { id: true, status: true },
  })
  if (!batch) return Response.json({ error: 'Batch not found.' }, { status: 404 })

  let body: { status?: unknown; totalWorkouts?: unknown }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Invalid JSON.' }, { status: 400 })
  }

  const updates: Record<string, unknown> = {}
  if (body.status === 'completed') {
    updates.status = 'completed'
    updates.completedAt = new Date()
  }
  if (typeof body.totalWorkouts === 'number' && body.totalWorkouts >= 0) {
    updates.totalWorkouts = Math.round(body.totalWorkouts)
  }

  if (!Object.keys(updates).length) {
    return Response.json({ error: 'Nothing to update.' }, { status: 400 })
  }

  const updated = await prisma.importBatch.update({
    where: { id: batchId },
    data: updates as Parameters<typeof prisma.importBatch.update>[0]['data'],
    select: { id: true, status: true, importedCount: true, skippedCount: true, totalWorkouts: true },
  })

  return Response.json({ batch: updated })
}
