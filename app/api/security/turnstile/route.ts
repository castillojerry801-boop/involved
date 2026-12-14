import { NextRequest, NextResponse } from 'next/server'
import { verifyTurnstile } from '@/lib/auth/turnstile'

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  return (await verifyTurnstile(body?.token)) ?? NextResponse.json({ success: true })
}
