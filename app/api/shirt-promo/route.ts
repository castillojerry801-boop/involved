import 'server-only'
import { prisma } from '@/lib/prisma'
import { PROMOTION_ID } from '@/lib/shirt-promo/server'

export const dynamic = 'force-dynamic'

// Intentionally public; never return stock counts, claims, or shipping data.
export async function GET() {
  let available = false
  try {
    const promo = await prisma.shirtPromotion.findUnique({ where: { id: PROMOTION_ID } })
    available = !!promo?.enabled && !!promo.openedAt && promo.claimedCount < promo.capacity
  } catch {
    // Fail closed before migration or during a database outage.
  }
  return Response.json({ available }, { headers: { 'Cache-Control': 'no-store' } })
}
