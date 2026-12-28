import 'server-only'
import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import sharp from 'sharp'
import { prisma } from '@/lib/prisma'
import {
  artworkPattern, MAX_ARTWORK_BYTES, safePartnerUrl,
  type AdminPartner, type PartnerCard, type PartnerEvent, type PartnerPlacement, type PromotionInput,
} from './shared'

const cardColumns = Prisma.sql`id::text AS id, name, headline, description, url,
  button_text AS "buttonText", discount_code AS "discountCode", artwork`
const adminColumns = Prisma.sql`${cardColumns}, active, today, nutrition, perks, impressions, clicks`

export function partnerJson(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export function isPartnerJsonRequest(request: Request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return false
  const origin = request.headers.get('origin')
  const fetchSite = request.headers.get('sec-fetch-site')
  return (!origin || origin === new URL(request.url).origin) &&
    (!fetchSite || fetchSite === 'same-origin' || fetchSite === 'none')
}

export async function normalizeArtwork(value: string): Promise<string> {
  const match = artworkPattern.exec(value)
  if (!match) throw new Error('Use a PNG, JPEG or WebP image.')
  const bytes = Buffer.from(match[2], 'base64')
  if (!bytes.length || bytes.length > MAX_ARTWORK_BYTES) throw new Error('Choose an image under 2 MB.')
  try {
    const image = sharp(bytes, { limitInputPixels: 20_000_000, failOn: 'error' })
    const metadata = await image.metadata()
    if (!metadata.format || metadata.format !== match[1] || (metadata.pages ?? 1) > 1) throw new Error('Invalid image')
    // Re-encode raster input, stripping EXIF and other metadata. No remote images or SVG.
    const output = await image.rotate().resize(1200, 500, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer()
    if (output.length > 350_000) throw new Error('Image too large')
    return 'data:image/webp;base64,' + output.toString('base64')
  } catch { throw new Error('Unable to process the image. Try a smaller PNG, JPEG or WebP.') }
}

export async function listAdminPartners(): Promise<AdminPartner[]> {
  return prisma.$queryRaw<AdminPartner[]>`
    SELECT ${adminColumns} FROM public.partner_promotions ORDER BY created_at DESC, id
  `
}

export async function listActivePartners(placement: PartnerPlacement): Promise<PartnerCard[]> {
  const filter = placement === 'today' ? Prisma.sql`today` :
    placement === 'nutrition' ? Prisma.sql`nutrition` : Prisma.sql`perks`
  const limit = placement === 'perks' ? 50 : 1
  const rows = await prisma.$queryRaw<PartnerCard[]>`
    SELECT ${cardColumns} FROM public.partner_promotions
    WHERE active AND ${filter}
    ORDER BY created_at DESC, id LIMIT ${limit}
  `
  return rows.filter(row => safePartnerUrl(row.url) !== null)
}

export async function savePartner(input: PromotionInput, artwork: string | null | undefined): Promise<AdminPartner | null> {
  const url = safePartnerUrl(input.url)
  if (!url) throw new Error('Invalid website.')
  if (input.id) {
    const rows = await prisma.$queryRaw<AdminPartner[]>`
      UPDATE public.partner_promotions SET
        name = ${input.name}, headline = ${input.headline}, description = ${input.description},
        url = ${url}, button_text = ${input.buttonText}, discount_code = ${input.discountCode},
        artwork = CASE WHEN ${artwork !== undefined} THEN ${artwork ?? null} ELSE artwork END,
        active = ${input.active}, today = ${input.today}, nutrition = ${input.nutrition}, perks = ${input.perks},
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ${input.id}::uuid RETURNING ${adminColumns}
    `
    return rows[0] ?? null
  }
  const rows = await prisma.$queryRaw<AdminPartner[]>`
    INSERT INTO public.partner_promotions
      (id, name, headline, description, url, button_text, discount_code, artwork, active, today, nutrition, perks)
    VALUES (${randomUUID()}::uuid, ${input.name}, ${input.headline}, ${input.description}, ${url},
      ${input.buttonText}, ${input.discountCode}, ${artwork ?? null}, ${input.active}, ${input.today}, ${input.nutrition}, ${input.perks})
    RETURNING ${adminColumns}
  `
  return rows[0] ?? null
}

export async function pausePartner(id: string): Promise<AdminPartner | null> {
  const rows = await prisma.$queryRaw<AdminPartner[]>`
    UPDATE public.partner_promotions SET active = false, updated_at = CURRENT_TIMESTAMP
    WHERE id = ${id}::uuid RETURNING ${adminColumns}
  `
  return rows[0] ?? null
}

export function isPlacementConflict(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.meta?.code === '23505'
}

export async function recordPartnerEvent(event: PartnerEvent): Promise<void> {
  const field = event.placement === 'today' ? Prisma.sql`today` :
    event.placement === 'nutrition' ? Prisma.sql`nutrition` : Prisma.sql`perks`
  const counter = event.event === 'impression' ? Prisma.sql`impressions` : Prisma.sql`clicks`
  // Atomic, aggregate-only count; no identifiers or health/log data written.
  // Inactive or mismatched placements cannot accumulate counts.
  await prisma.$executeRaw`
    UPDATE public.partner_promotions SET ${counter} = ${counter} + 1
    WHERE id = ${event.id}::uuid AND active AND ${field} AND ${counter} < 2147483647
  `
}
