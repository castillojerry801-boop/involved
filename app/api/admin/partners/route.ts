import 'server-only'
import { z } from 'zod'
import { getUser } from '@/lib/supabase/server'
import { isVerifiedAdmin } from '@/lib/admin/auth'
import { MAX_ARTWORK_DATA_LENGTH, promotionInput } from '@/lib/partners/shared'
import { isPartnerJsonRequest, isPlacementConflict, listAdminPartners, normalizeArtwork, partnerJson, pausePartner, savePartner } from '@/lib/partners/server'

export const dynamic = 'force-dynamic'

export async function GET() {
  const user = await getUser()
  if (!user || !(await isVerifiedAdmin(user.id))) return partnerJson({ error: 'Forbidden' }, 403)
  try { return partnerJson({ partners: await listAdminPartners() }) }
  catch { return partnerJson({ error: 'Unable to load partners.' }, 503) }
}

export async function POST(request: Request) {
  const user = await getUser()
  if (!user || !(await isVerifiedAdmin(user.id))) return partnerJson({ error: 'Forbidden' }, 403)
  if (!isPartnerJsonRequest(request)) return partnerJson({ error: 'Invalid request.' }, 400)
  const size = Number(request.headers.get('content-length') || 0)
  if (size > MAX_ARTWORK_DATA_LENGTH + 10_000) return partnerJson({ error: 'Image or request is too large.' }, 413)
  const text = await request.text().catch(() => '')
  if (text.length > MAX_ARTWORK_DATA_LENGTH + 10_000) return partnerJson({ error: 'Image or request is too large.' }, 413)
  let body: unknown
  try { body = JSON.parse(text) } catch { return partnerJson({ error: 'Invalid JSON.' }, 400) }
  const parsed = promotionInput.safeParse(body)
  if (!parsed.success) return partnerJson({ error: parsed.error.issues[0]?.message || 'Invalid promotion.' }, 400)
  let artwork: string | null | undefined = parsed.data.artwork
  if (typeof artwork === 'string') {
    try { artwork = await normalizeArtwork(artwork) }
    catch (e) { return partnerJson({ error: e instanceof Error ? e.message : 'Invalid image.' }, 400) }
  }
  try {
    const partner = await savePartner(parsed.data, artwork)
    return partner ? partnerJson({ partner }) : partnerJson({ error: 'Partner not found.' }, 404)
  } catch (error) {
    if (isPlacementConflict(error)) return partnerJson({ error: 'Another promotion is active in Today or Nutrition. Pause it or choose another placement.' }, 409)
    return partnerJson({ error: 'Unable to save partner.' }, 503)
  }
}

export async function PATCH(request: Request) {
  const user = await getUser()
  if (!user || !(await isVerifiedAdmin(user.id))) return partnerJson({ error: 'Forbidden' }, 403)
  if (!isPartnerJsonRequest(request)) return partnerJson({ error: 'Invalid request.' }, 400)
  if (Number(request.headers.get('content-length') || 0) > 1024) return partnerJson({ error: 'Request too large.' }, 413)
  const text = await request.text().catch(() => '')
  if (text.length > 1024) return partnerJson({ error: 'Request too large.' }, 413)
  let body: unknown
  try { body = JSON.parse(text) } catch { return partnerJson({ error: 'Invalid JSON.' }, 400) }
  const parsed = z.object({ id: z.string().uuid() }).strict().safeParse(body)
  if (!parsed.success) return partnerJson({ error: 'Invalid promotion.' }, 400)
  try {
    const partner = await pausePartner(parsed.data.id)
    return partner ? partnerJson({ partner }) : partnerJson({ error: 'Partner not found.' }, 404)
  } catch { return partnerJson({ error: 'Unable to pause partner.' }, 503) }
}
