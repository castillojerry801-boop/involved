import 'server-only'
import { z } from 'zod'
import { getUser } from '@/lib/supabase/server'
import { isVerifiedAdmin } from '@/lib/admin/auth'
import { prisma } from '@/lib/prisma'
import { PROMOTION_ID, privateJson } from '@/lib/shirt-promo/server'
import { FULFILLMENT_STATUSES } from '@/lib/shirt-promo/shared'

export const dynamic = 'force-dynamic'

const updateSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('promotion'), enabled: z.boolean(), capacity: z.number().int().min(0).max(10000) }).strict(),
  z.object({ action: z.literal('fulfillment'), claimId: z.string().uuid(), status: z.enum(FULFILLMENT_STATUSES) }).strict(),
])

export async function GET() {
  const user = await getUser()
  if (!user || !(await isVerifiedAdmin(user.id))) return privateJson({ error: 'Forbidden' }, 403)
  try {
    const [promotion, claims] = await Promise.all([
      prisma.shirtPromotion.findUnique({ where: { id: PROMOTION_ID } }),
      prisma.shirtClaim.findMany({
        select: {
          id: true, purchaseKey: true, email: true, fullName: true, shirtSize: true, addressLine1: true, addressLine2: true,
          city: true, state: true, zip: true, country: true, status: true, createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
    ])
    if (!promotion) return privateJson({ error: 'Promotion database setup is incomplete.' }, 503)
    return privateJson({ promotion, claims: claims.map(({ purchaseKey, ...claim }) => ({
      ...claim, test: purchaseKey.startsWith('TEST:'),
    })) })
  } catch {
    return privateJson({ error: 'Unable to load the promotion.' }, 503)
  }
}

export async function PATCH(request: Request) {
  const user = await getUser()
  if (!user || !(await isVerifiedAdmin(user.id))) return privateJson({ error: 'Forbidden' }, 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return privateJson({ error: 'Invalid request.' }, 400)
  const parsed = updateSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return privateJson({ error: 'Invalid update.' }, 400)
  const body = parsed.data
  try {
    if (body.action === 'fulfillment') {
      const updated = await prisma.shirtClaim.updateMany({
        where: { id: body.claimId }, data: { status: body.status },
      })
      return updated.count === 1 ? privateJson({ ok: true }) : privateJson({ error: 'Claim not found.' }, 404)
    }

    const changed = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "shirt_promotions" WHERE "id" = ${PROMOTION_ID} FOR UPDATE`
      const current = await tx.shirtPromotion.findUnique({ where: { id: PROMOTION_ID } })
      if (!current || body.capacity < current.claimedCount) return false
      const now = new Date()
      await tx.shirtPromotion.update({
        where: { id: PROMOTION_ID },
        data: {
          capacity: body.capacity,
          enabled: body.enabled,
          openedAt: body.enabled ? current.openedAt ?? now : current.openedAt,
          closedAt: body.enabled ? null : current.enabled ? now : current.closedAt,
        },
      })
      return true
    })
    return changed ? privateJson({ ok: true }) : privateJson({ error: 'Stock cannot be lower than the number already claimed, or the promotion is not configured.' }, 409)
  } catch {
    return privateJson({ error: 'Unable to save the update.' }, 503)
  }
}
