import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { CookieMethodsServer } from '@supabase/ssr'
import { proxy } from '../../proxy'

const { createServerClient } = vi.hoisted(() => ({
  createServerClient: vi.fn(),
}))
vi.mock('@supabase/ssr', () => ({ createServerClient }))

const cacheHeaders = {
  'Cache-Control': 'private, no-cache, no-store, must-revalidate, max-age=0',
  Expires: '0',
  Pragma: 'no-cache',
}
const oldCookie = 'sb-test-auth-token.0'
const refreshed = {
  name: oldCookie,
  value: 'refreshed-test-cookie',
  options: { path: '/', maxAge: 34560000, sameSite: 'lax' as const },
}
function mockAuth(user: object | null, writes: Parameters<NonNullable<CookieMethodsServer['setAll']>>[] = []) {
  createServerClient.mockImplementation((_url, _key, { cookies }: { cookies: CookieMethodsServer }) => ({
    auth: {
      async getUser() {
        for (const [values, headers] of writes) await cookies.setAll?.(values, headers)
        return { data: { user } }
      },
    },
  }))
}

function request(path: string) {
  return new NextRequest('https://www.involvedfit.com' + path, {
    headers: { cookie: oldCookie + '=old-test-cookie' },
  })
}

describe('auth session cookie persistence in proxy', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-key')
    createServerClient.mockReset()
  })
  afterEach(() => vi.unstubAllEnvs())

  it.each(['/', '/login', '/signup'])('keeps refreshed cookies on redirect from %s', async path => {
    mockAuth({ id: 'user' }, [[[refreshed], cacheHeaders]])
    const response = await proxy(request(path))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('https://www.involvedfit.com/today')
    expect(response.cookies.get(oldCookie)).toMatchObject(refreshed.options)
    expect(response.cookies.get(oldCookie)?.value).toBe(refreshed.value)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(response.headers.get('expires')).toBe('0')
    expect(response.headers.get('pragma')).toBe('no-cache')
    expect(response.headers.get('x-middleware-override-headers')).toBeNull()
  })

  it('forwards refreshed cookies to the next server component and the browser', async () => {
    mockAuth({ id: 'user' }, [[[refreshed], cacheHeaders]])
    const response = await proxy(request('/today'))
    expect(response.status).toBe(200)
    expect(response.headers.get('x-middleware-request-cookie')).toContain(refreshed.value)
    expect(response.cookies.get(oldCookie)?.value).toBe(refreshed.value)
    expect(response.headers.get('cache-control')).toContain('no-store')
  })

  it('retains cookie deletion and cache protection across multiple writes', async () => {
    const deleted = { name: 'sb-test-auth-token.1', value: '', options: { path: '/', maxAge: 0 } }
    mockAuth({ id: 'user' }, [[[deleted], cacheHeaders], [[refreshed], {}]])
    const response = await proxy(request('/'))
    expect(response.cookies.get(deleted.name)?.maxAge).toBe(0)
    expect(response.cookies.get(oldCookie)?.value).toBe(refreshed.value)
    expect(response.headers.get('cache-control')).toContain('no-store')
  })

  it('keeps invalid sessions signed out and returns cookie deletion', async () => {
    mockAuth(null, [[[{ name: oldCookie, value: '', options: { path: '/', maxAge: 0 } }], cacheHeaders]])
    const response = await proxy(request('/today'))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('https://www.involvedfit.com/login')
    expect(response.cookies.get(oldCookie)?.maxAge).toBe(0)
    expect(response.headers.get('cache-control')).toContain('no-store')
  })

  it('does not grant access to a protected page without a verified user', async () => {
    mockAuth(null)
    expect((await proxy(request('/nutrition'))).headers.get('location')).toBe('https://www.involvedfit.com/login')
  })
})
