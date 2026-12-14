'use client'

import Link from 'next/link'
import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Turnstile } from '@/components/turnstile'
import { SocialAuthButtons } from '@/components/auth/social-auth-buttons'
import { createClient } from '@/lib/supabase/client'

function safeRedirect(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return '/today'
  return next
}

function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const next = safeRedirect(searchParams.get('next'))
  const urlError = searchParams.get('error')
  const urlMessage = searchParams.get('message')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [honeypot, setHoneypot] = useState('')
  const [challenge, setChallenge] = useState(0)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileError, setTurnstileError] = useState(false)
  const [error, setError] = useState<string | null>(
    urlError === 'oauth_canceled' ? 'Sign-in was canceled.' :
    urlError === 'oauth_failed'   ? 'Sign-in failed. Please try again.' :
    urlError === 'auth_failed'    ? 'Authentication failed. Please try again.' :
    urlError ? 'Sign-in failed. Please try again.' : null
  )
  const [successMessage, setSuccessMessage] = useState<string | null>(
    urlMessage === 'password_reset' ? 'Your password has been updated. Please sign in.' : null
  )
  const [loading, setLoading] = useState(false)

  // useState initializes once at mount — if already on /login and router.push('/login?error=...')
  // is called (e.g. from OAuthDeepLinkHandler), the component doesn't remount so the initial
  // value never re-runs. This effect syncs URL error params to state on soft navigations.
  useEffect(() => {
    if (!urlError) return
    setSuccessMessage(null)
    const msg =
      urlError === 'oauth_canceled' ? 'Sign-in was canceled.' :
      urlError === 'oauth_failed'   ? 'Sign-in failed. Please try again.' :
      urlError === 'auth_failed'    ? 'Authentication failed. Please try again.' :
      'Sign-in failed. Please try again.'
    setError(msg)
  }, [urlError])

  useEffect(() => {
    if (urlMessage === 'password_reset') {
      setSuccessMessage('Your password has been updated. Please sign in.')
    }
  }, [urlMessage])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    // Honeypot — bot filled the hidden field, silently drop
    if (honeypot) return

    if (!turnstileToken) {
      setError('Please wait for the security check to complete.')
      return
    }

    setLoading(true)

    try {
      // Verify Turnstile token server-side
      const verify = await fetch('/api/security/turnstile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: turnstileToken }),
      })
      if (!verify.ok) {
        setError('Security check failed. Please try again.')
        setTurnstileToken(null)
        return
      }

      const supabase = createClient()
      const { error } = await supabase.auth.signInWithPassword({ email, password })

      if (error) {
        setError(error.message)
        return
      }

      router.push(next)
      router.refresh()
    } finally {
      setTurnstileToken(null)
      setChallenge(value => value + 1)
      setLoading(false)
    }
  }

  return (
    <div className="w-full max-w-sm">
      <div className="mb-8 text-center">
        <h1 className="text-2xl font-black tracking-tight text-zinc-900 dark:text-white">
          Welcome back
        </h1>
        <p className="mt-1 text-sm text-zinc-500">Sign in to continue your training</p>
      </div>

      <SocialAuthButtons next={next !== '/today' ? next : undefined} />

      <div className="relative my-2">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-zinc-200 dark:border-zinc-800" />
        </div>
        <div className="relative flex justify-center text-xs">
          <span className="bg-zinc-50 dark:bg-zinc-950 px-2 text-zinc-400">or continue with email</span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {/* Honeypot — hidden from real users, bots fill it */}
        <input
          type="text"
          name="website"
          value={honeypot}
          onChange={e => setHoneypot(e.target.value)}
          style={{ display: 'none' }}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
        />

        <Input
          label="Email"
          type="email"
          placeholder="you@example.com"
          value={email}
          onChange={e => setEmail(e.target.value)}
          autoComplete="email"
          required
        />
        <Input
          label="Password"
          type="password"
          placeholder="••••••••"
          value={password}
          onChange={e => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />

        <div className="flex justify-end -mt-2">
          <Link
            href="/forgot-password"
            className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
          >
            Forgot password?
          </Link>
        </div>

        <Turnstile
          key={challenge}
          onVerify={token => { setTurnstileToken(token); setTurnstileError(false) }}
          onError={() => setTurnstileError(true)}
          onExpire={() => setTurnstileToken(null)}
        />

        {turnstileError && (
          <p className="text-xs text-red-500">Security check failed. Please refresh and try again.</p>
        )}
        {successMessage && <p className="text-xs text-emerald-600 dark:text-emerald-400">{successMessage}</p>}
        {error && <p className="text-xs text-red-500">{error}</p>}

        <Button
          type="submit"
          loading={loading}
          size="lg"
          className="w-full mt-1"
          disabled={loading || !turnstileToken}
        >
          Sign in
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-zinc-500">
        Don&apos;t have an account?{' '}
        <Link
          href={next !== '/today' ? `/signup?next=${encodeURIComponent(next)}` : '/signup'}
          className="font-medium text-zinc-900 hover:underline dark:text-white"
        >
          Create one
        </Link>
      </p>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  )
}
