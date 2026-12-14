import { NextResponse } from 'next/server'

export async function verifyTurnstile(token: unknown): Promise<NextResponse | null> {
  const failure = (status: number, error = 'Security check failed. Please try again.') =>
    NextResponse.json({ success: false, error }, { status })

  if (typeof token !== 'string' || !token.trim() || token.length > 2048) return failure(400)
  if (process.env.NODE_ENV === 'development' && process.env.VERCEL_ENV !== 'production') return null

  const secret = process.env.TURNSTILE_SECRET_KEY?.trim()
  if (!secret || (process.env.VERCEL_ENV === 'production' && /^[123]x0+AA$/.test(secret))) {
    return failure(500, 'Security check unavailable. Please try again later.')
  }

  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, response: token }),
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return failure(503)
    const result = await response.json()
    return result?.success === true ? null : failure(403)
  } catch {
    return failure(503)
  }
}
