import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { assertTrainerClientAccess } from '@/lib/subscription/entitlements'

type Params = { params: Promise<{ clientId: string }> }

function isValidDate(str: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false
  const [y, m, d] = str.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  return utc.getUTCFullYear() === y && utc.getUTCMonth() === m - 1 && utc.getUTCDate() === d
}

async function getRelWithSharing(trainerId: string, clientId: string) {
  return prisma.trainerClientRelationship.findUnique({
    where: { trainerId_clientId: { trainerId, clientId } },
    select: { id: true, measurementConsent: { select: { measurementSharing: true, trainerCanLog: true } } },
  })
}

export async function GET(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId } = await params

  try { await assertTrainerClientAccess(user.id, clientId) }
  catch { return Response.json({ error: 'Forbidden' }, { status: 403 }) }

  const rel = await getRelWithSharing(user.id, clientId)
  if (!rel?.measurementConsent?.measurementSharing) {
    return Response.json({ error: 'Sharing disabled', sharingDisabled: true }, { status: 403 })
  }

  const [entries, intake] = await Promise.all([
    prisma.bodyMeasurementEntry.findMany({
      where: { userId: clientId },
      orderBy: { date: 'desc' },
      take: 50,
      include: { loggedByUser: { select: { id: true, displayName: true } } },
    }),
    prisma.trainerClientIntake.findUnique({
      where: { relationshipId: rel.id },
      select: { startingWeightKg: true, measurements: true, submittedAt: true },
    }),
  ])

  const baseline = intake?.submittedAt ? {
    weightKg: intake.startingWeightKg ? Number(intake.startingWeightKg) : null,
    chestCm:  (intake.measurements as Record<string, number> | null)?.['chest'] ?? null,
    waistCm:  (intake.measurements as Record<string, number> | null)?.['waist'] ?? null,
    hipsCm:   (intake.measurements as Record<string, number> | null)?.['hips']  ?? null,
    source:   'intake' as const,
  } : null

  return Response.json({ entries, baseline, trainerCanLog: rel.measurementConsent?.trainerCanLog ?? false })
}

export async function POST(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId } = await params

  try { await assertTrainerClientAccess(user.id, clientId) }
  catch { return Response.json({ error: 'Forbidden' }, { status: 403 }) }

  const rel = await getRelWithSharing(user.id, clientId)
  if (!rel?.measurementConsent?.measurementSharing) return Response.json({ error: 'Sharing disabled' }, { status: 403 })
  if (!rel.measurementConsent?.trainerCanLog) return Response.json({ error: 'Trainer logging not permitted' }, { status: 403 })

  const body = await req.json() as {
    date?: string; weightKg?: number; chestCm?: number; waistCm?: number; hipsCm?: number
  }

  if (!body.date || !isValidDate(body.date)) return Response.json({ error: 'Invalid date' }, { status: 400 })

  const fields = { weightKg: body.weightKg, chestCm: body.chestCm, waistCm: body.waistCm, hipsCm: body.hipsCm }
  const values = Object.values(fields).filter(v => v != null)
  if (values.length === 0) return Response.json({ error: 'At least one measurement required' }, { status: 400 })
  if (values.some(v => !isFinite(v as number) || (v as number) <= 0)) {
    return Response.json({ error: 'Values must be positive numbers' }, { status: 400 })
  }

  const [y, m, d] = body.date.split('-').map(Number)
  const entry = await prisma.bodyMeasurementEntry.create({
    data: {
      userId:         clientId,
      loggedByUserId: user.id,
      relationshipId: rel.id,
      date:           new Date(Date.UTC(y, m - 1, d)),
      weightKg:       body.weightKg ?? undefined,
      chestCm:        body.chestCm  ?? undefined,
      waistCm:        body.waistCm  ?? undefined,
      hipsCm:         body.hipsCm   ?? undefined,
    },
    include: { loggedByUser: { select: { id: true, displayName: true } } },
  })

  return Response.json({ entry }, { status: 201 })
}
