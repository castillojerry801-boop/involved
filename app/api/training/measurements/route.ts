import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

function isValidDate(str: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false
  const [y, m, d] = str.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  return utc.getUTCFullYear() === y && utc.getUTCMonth() === m - 1 && utc.getUTCDate() === d
}

async function getActiveRel(clientId: string) {
  return prisma.trainerClientRelationship.findFirst({
    where: { clientId, status: 'active', revokedAt: null },
    select: { id: true, trainerId: true },
  })
}

export async function GET(_req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const [entries, rel] = await Promise.all([
    prisma.bodyMeasurementEntry.findMany({
      where: { userId: user.id },
      orderBy: { date: 'desc' },
      include: {
        loggedByUser: { select: { id: true, displayName: true } },
      },
    }),
    getActiveRel(user.id),
  ])

  let baseline = null
  let trainerName: string | null = null
  let sharingState = { measurementSharing: false, trainerCanLog: false }

  if (rel) {
    const [intake, relDetails, trainerProfile] = await Promise.all([
      prisma.trainerClientIntake.findUnique({
        where: { relationshipId: rel.id },
        select: { startingWeightKg: true, measurements: true, submittedAt: true },
      }),
      prisma.trainerClientRelationship.findUnique({
        where: { id: rel.id },
        select: { measurementConsent: { select: { measurementSharing: true, trainerCanLog: true } } },
      }),
      prisma.trainerProfile.findUnique({
        where: { userId: rel.trainerId },
        include: { profile: { select: { displayName: true } } },
      }),
    ])
    if (intake?.submittedAt) {
      baseline = {
        weightKg:  intake.startingWeightKg ? Number(intake.startingWeightKg) : null,
        chestCm:   (intake.measurements as Record<string, number> | null)?.['chest'] ?? null,
        waistCm:   (intake.measurements as Record<string, number> | null)?.['waist'] ?? null,
        hipsCm:    (intake.measurements as Record<string, number> | null)?.['hips']  ?? null,
        source:    'intake' as const,
      }
    }
    const consent = relDetails?.measurementConsent
    if (consent) sharingState = { measurementSharing: consent.measurementSharing, trainerCanLog: consent.trainerCanLog }
    trainerName = trainerProfile?.profile?.displayName ?? null
  }

  return Response.json({ entries, baseline, trainerName, sharingState })
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json() as {
    date?: string
    weightKg?: number
    chestCm?: number
    waistCm?: number
    hipsCm?: number
  }

  if (!body.date || !isValidDate(body.date)) {
    return Response.json({ error: 'Invalid date' }, { status: 400 })
  }

  const fields = { weightKg: body.weightKg, chestCm: body.chestCm, waistCm: body.waistCm, hipsCm: body.hipsCm }
  const values = Object.values(fields).filter(v => v != null)
  if (values.length === 0) return Response.json({ error: 'At least one measurement is required' }, { status: 400 })
  if (values.some(v => !isFinite(v as number) || (v as number) <= 0)) {
    return Response.json({ error: 'Values must be positive numbers' }, { status: 400 })
  }

  const [y, m, d] = body.date.split('-').map(Number)
  const entry = await prisma.bodyMeasurementEntry.create({
    data: {
      userId:         user.id,
      loggedByUserId: user.id,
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
