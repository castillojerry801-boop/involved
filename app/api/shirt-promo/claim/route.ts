import 'server-only'
import { z } from 'zod'
import { getUser } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { PROMOTION_ID, privateJson, verifyPurchase } from '@/lib/shirt-promo/server'
import { withinPurchaseWindow } from '@/lib/shirt-promo/eligibility'
import { SHIRT_SIZES, SHIPPING_STATES } from '@/lib/shirt-promo/shared'

export const dynamic = 'force-dynamic'

function testGrant(id: string, enabled: boolean) {
  const [account, expiry, extra] = (process.env.SHIRT_TEST_GRANT ?? '').split('|')
  return enabled && !!id && account === id && extra === undefined &&
    Number.isSafeInteger(Number(expiry)) && Date.now() < Number(expiry)
}

const claimSchema = z.object({
  fullName: z.string().trim().min(1).max(100),
  shirtSize: z.enum(SHIRT_SIZES),
  addressLine1: z.string().trim().min(1).max(150),
  addressLine2: z.string().trim().max(150).optional(),
  city: z.string().trim().min(1).max(100),
  state: z.enum(SHIPPING_STATES),
  zip: z.string().trim().regex(/^\d{5}(-\d{4})?$/),
}).strict()

export async function GET() {
  try {
    const user = await getUser()
    if (!user) return privateJson({ state: 'signed_out' })
    const existing = await prisma.shirtClaim.findUnique({
      where: { userId: user.id }, select: { status: true, createdAt: true },
    })
    if (existing) return privateJson({ state: 'claimed', claim: existing })
    const promo = await prisma.shirtPromotion.findUnique({ where: { id: PROMOTION_ID } })
    if (!promo?.openedAt || promo.claimedCount >= promo.capacity) return privateJson({ state: 'closed' })
    if (testGrant(user.id, promo.enabled)) return privateJson({ state: 'eligible' })
    const paid = await verifyPurchase(user.id, promo)
    return privateJson({ state: paid ? 'eligible' : 'not_eligible' })
  } catch {
    return privateJson({ error: 'Unable to check shirt eligibility right now. Please try again.' }, 503)
  }
}

export async function POST(request: Request) {
  try {
    const user = await getUser()
    if (!user) return privateJson({ error: 'Please sign in to claim your shirt.' }, 401)
    if (!request.headers.get('content-type')?.startsWith('application/json')) {
      return privateJson({ error: 'Invalid request.' }, 400)
    }
    const parsed = claimSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return privateJson({ error: 'Check the shirt size and shipping address.' }, 400)

    const previous = await prisma.shirtClaim.findUnique({
      where: { userId: user.id }, select: { status: true, createdAt: true },
    })
    if (previous) return privateJson({ state: 'claimed', claim: previous })
    const promo = await prisma.shirtPromotion.findUnique({ where: { id: PROMOTION_ID } })
    if (!promo?.openedAt || promo.claimedCount >= promo.capacity) {
      return privateJson({ error: 'The shirt promotion is currently unavailable.' }, 409)
    }
    const test = testGrant(user.id, promo.enabled)
    const paid = test ? null : await verifyPurchase(user.id, promo)
    if (!paid && !test) return privateJson({ error: 'A qualifying new paid Involved+ subscription has not been verified yet.' }, 403)
    const purchaseKey = paid ? paid.store + ':' + paid.transactionId : 'TEST:' + user.id

    // Serialize changes with the admin stock/activation update using the same
    // row lock; no two claims can reserve the final available shirt.
    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "shirt_promotions" WHERE "id" = ${PROMOTION_ID} FOR UPDATE`
      const current = await tx.shirtPromotion.findUnique({ where: { id: PROMOTION_ID } })
      const duplicate = await tx.shirtClaim.findUnique({
        where: { userId: user.id }, select: { status: true, createdAt: true },
      })
      if (duplicate) return { state: 'claimed' as const, claim: duplicate }
      if (!current?.openedAt || (paid ? !withinPurchaseWindow(paid.purchasedAt, current) : !testGrant(user.id, current.enabled)) ||
          current.claimedCount >= current.capacity) return { state: 'closed' as const }
      if (await tx.shirtClaim.findUnique({ where: { purchaseKey }, select: { id: true } })) return { state: 'duplicate_purchase' as const }
      const fields = parsed.data
      const claim = await tx.shirtClaim.create({
        data: {
          ...fields,
          addressLine2: fields.addressLine2 || null,
          userId: user.id,
          purchaseKey,
          email: user.email?.slice(0, 254) ?? null,
        },
        select: { status: true, createdAt: true },
      })
      await tx.shirtPromotion.update({
        where: { id: PROMOTION_ID }, data: { claimedCount: { increment: 1 } },
      })
      return { state: 'claimed' as const, claim }
    })
    if (result.state === 'claimed') return privateJson(result)
    if (result.state === 'duplicate_purchase') return privateJson({ error: 'This subscription has already been used to claim a shirt.' }, 409)
    return privateJson({ error: 'The offer is no longer available.' }, 409)
  } catch {
    // Do not log request payloads or addresses.
    return privateJson({ error: 'Unable to save your claim right now. Please try again.' }, 503)
  }
}
