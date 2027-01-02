/**
 * DELETE /api/training/import/batch/[batchId]
 *
 * Rolls back an import batch by deleting all workouts created in the batch,
 * then marks the batch as rolled_back ONLY when all deletions succeed.
 * If any deletion fails, returns 500 with the count of remaining workouts
 * and the batch is left in its current status (not falsely marked rolled_back).
 *
 * Uses deleteWorkoutWithReconciliation to maintain PR integrity.
 * Each workout is deleted sequentially to avoid contention.
 *
 * PATCH /api/training/import/batch/[batchId]
 *
 * Finalizes a batch. Only the transition processing → completed is allowed.
 * Attempts to resurrect a finalized batch are rejected with 409.
 *
 * Security: batch ownership is verified via userId.
 */

import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { deleteWorkoutWithReconciliation } from '@/lib/training/delete-workout'

type Params = { params: Promise<{ batchId: string }> }

// Statuses from which a batch can never be re-finalized via PATCH.
const PATCH_TERMINAL_STATUSES = new Set(['completed', 'failed', 'rolled_back', 'rollback_partial', 'rolling_back'])

// Statuses from which an owner-initiated DELETE rollback is accepted.
const ROLLBACK_ALLOWED_STATUSES = ['processing', 'completed', 'failed']

export async function DELETE(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { batchId } = await params

  // Verify ownership before attempting the claim.
  const batch = await prisma.importBatch.findFirst({
    where: { id: batchId, userId: user.id },
    select: { id: true, status: true },
  })
  if (!batch) return Response.json({ error: 'Batch not found.' }, { status: 404 })

  if (batch.status === 'rolled_back') {
    return Response.json({ error: 'Batch is already rolled back.' }, { status: 409 })
  }
  if (batch.status === 'rollback_partial') {
    return Response.json({ error: 'Batch rollback is partial — some workouts remain. Contact support.' }, { status: 409 })
  }
  if (batch.status === 'rolling_back') {
    return Response.json({ error: 'Rollback is already in progress.' }, { status: 409 })
  }

  // Atomically claim the batch by transitioning to rolling_back.
  // updateMany with a status guard prevents concurrent rollback requests from
  // both proceeding: only one will see count > 0.
  const claimed = await prisma.importBatch.updateMany({
    where: {
      id: batchId,
      userId: user.id,
      status: { in: ROLLBACK_ALLOWED_STATUSES },
    },
    data: { status: 'rolling_back' },
  })
  if (claimed.count === 0) {
    return Response.json({ error: 'Batch cannot be rolled back in its current state.' }, { status: 409 })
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

  // If any deletions failed, leave the batch in rollback_partial so the user
  // knows manual cleanup is needed. Do not falsely mark as rolled_back.
  if (deleteErrors.length > 0) {
    const remaining = workouts.length - deleted
    await prisma.importBatch.update({
      where: { id: batchId },
      data: { status: 'rollback_partial', errors: deleteErrors },
    })
    return Response.json(
      { batchId, deleted, remaining, errors: deleteErrors },
      { status: 500 },
    )
  }

  await prisma.importBatch.update({
    where: { id: batchId },
    data: { status: 'rolled_back', completedAt: new Date() },
  })

  return Response.json({ batchId, deleted, errors: [] })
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

  // Reject attempts to re-finalize or modify a batch that is already terminal.
  if (PATCH_TERMINAL_STATUSES.has(batch.status)) {
    return Response.json({ error: 'Batch is already finalized and cannot be modified.' }, { status: 409 })
  }

  let body: { status?: unknown; totalWorkouts?: unknown }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Invalid JSON.' }, { status: 400 })
  }

  const updates: Record<string, unknown> = {}

  // Only processing → completed is an allowed transition.
  if (body.status !== undefined) {
    if (body.status !== 'completed') {
      return Response.json({ error: 'Only status "completed" is accepted via PATCH.' }, { status: 400 })
    }
    if (batch.status !== 'processing') {
      return Response.json(
        { error: `Batch is in status "${batch.status}" — only a processing batch can be completed.` },
        { status: 409 },
      )
    }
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
