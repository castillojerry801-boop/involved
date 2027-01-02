/**
 * GET /api/training/import/batches
 *
 * Returns the authenticated user's import batch history, most recent first.
 * Does not return individual workout contents — only batch-level summaries.
 */

import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

export async function GET(_req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const batches = await prisma.importBatch.findMany({
    where: { userId: user.id },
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
    orderBy: { createdAt: 'desc' },
    take: 20,
  })

  return Response.json({ batches })
}
