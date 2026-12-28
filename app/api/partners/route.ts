import 'server-only'
import { getUser } from '@/lib/supabase/server'
import { eventInput, PLACEMENTS, type PartnerPlacement } from '@/lib/partners/shared'
import { isPartnerJsonRequest, listActivePartners, partnerJson, recordPartnerEvent } from '@/lib/partners/server'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  if (!(await getUser())) return partnerJson({ error: 'Unauthorized' }, 401)
  const placement = new URL(request.url).searchParams.get('placement') as PartnerPlacement
  if (!PLACEMENTS.includes(placement)) return partnerJson({ error: 'Invalid placement' }, 400)
  try { return partnerJson({ partners: await listActivePartners(placement) }) }
  catch { return partnerJson({ partners: [] }, 503) }
}

export async function POST(request: Request) {
  if (!(await getUser())) return partnerJson({ error: 'Unauthorized' }, 401)
  if (!isPartnerJsonRequest(request)) return partnerJson({ error: 'Invalid request' }, 400)
  if (Number(request.headers.get('content-length') || 0) > 1024) return partnerJson({ error: 'Request too large' }, 413)
  const text = await request.text().catch(() => '')
  if (text.length > 1024) return partnerJson({ error: 'Request too large' }, 413)
  let body: unknown
  try { body = JSON.parse(text) } catch { return partnerJson({ error: 'Invalid JSON' }, 400) }
  const parsed = eventInput.safeParse(body)
  if (!parsed.success) return partnerJson({ error: 'Invalid event' }, 400)
  try { await recordPartnerEvent(parsed.data); return partnerJson({ ok: true }) }
  catch { return partnerJson({ error: 'Unavailable' }, 503) }
}
