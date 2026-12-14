import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'
import { getUser } from '@/lib/supabase/server'
import { getSupabaseAdmin } from '@/lib/supabase/admin'
import { prisma } from '@/lib/prisma'
import { avatarKey, avatarUrl } from '@/lib/avatar'
import { assertTrainerClientAccess, getUserEntitlement } from '@/lib/subscription/entitlements'

const BUCKET = 'avatars'
const MAX_BYTES = 5 * 1024 * 1024

export async function GET(req: NextRequest) {
  const user = await getUser()
  if (!user) return new Response(null, { status: 401 })
  const owner = req.nextUrl.searchParams.get('owner') ?? user.id
  if (owner !== user.id) {
    try {
      if (!(await getUserEntitlement(user.id)).isTrainer) return new Response(null, { status: 403 })
      await assertTrainerClientAccess(user.id, owner)
    } catch {
      return new Response(null, { status: 403 })
    }
  }
  const profile = await prisma.profile.findUnique({ where: { id: owner }, select: { avatarUrl: true } })
  const key = avatarKey(owner, profile?.avatarUrl ?? null)
  if (!key) return new Response(null, { status: 404 })
  const { data, error } = await getSupabaseAdmin().storage.from(BUCKET).download(key)
  if (error || !data || !/^image\/(jpeg|png|gif|webp|avif|heic|heif)$/i.test(data.type)) {
    return new Response(null, { status: 404 })
  }
  return new Response(data, { headers: {
    'Content-Type': data.type,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
  } })
}

export async function POST(req: NextRequest) {
  const user = await getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const file = (await req.formData()).get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'No file' }, { status: 400 })
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'File too large (max 5 MB)' }, { status: 413 })

  let buffer: Buffer
  try {
    const image = sharp(await file.arrayBuffer(), { limitInputPixels: 64000000 })
    const { format } = await image.metadata()
    if (!['jpeg', 'png', 'webp', 'gif', 'heif'].includes(format)) throw new Error('Unsupported image')
    buffer = await image.rotate().resize(768, 768, { fit: 'inside', withoutEnlargement: true }).webp().toBuffer()
  } catch {
    return NextResponse.json({ error: 'Choose a valid JPEG, PNG or WebP photo.' }, { status: 400 })
  }

  const storage = getSupabaseAdmin().storage
  const { data: bucket } = await storage.getBucket(BUCKET)
  if (bucket?.public !== false) {
    return NextResponse.json({ error: 'Private photo storage unavailable. Please retry.' }, { status: 503 })
  }
  const key = user.id + '/avatar.webp'
  const { error } = await storage.from(BUCKET).upload(key, buffer, {
    contentType: 'image/webp', upsert: true, cacheControl: '0',
  })
  if (error) return NextResponse.json({ error: 'Upload failed' }, { status: 500 })
  await prisma.profile.update({ where: { id: user.id }, data: { avatarUrl: key } })
  return NextResponse.json({ url: avatarUrl(user.id, key) + '&v=' + Date.now() })
}
