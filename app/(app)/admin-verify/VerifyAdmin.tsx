'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { authenticatorLabel, verifiedAuthenticators, type AuthenticatorFactor } from '@/lib/admin/authenticator'

export default function VerifyAdmin() {
  const [factor, setFactor] = useState<string>()
  const [factors, setFactors] = useState<AuthenticatorFactor[]>([])
  const [setup, setSetup] = useState<{ qr: string; secret: string }>()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [canEnroll, setCanEnroll] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const { data, error } = await createClient().auth.mfa.listFactors()
        if (!active) return
        if (error) throw error
        const verified = verifiedAuthenticators(data.all)
        setFactors(verified)
        setFactor(verified[0]?.id)
        setCanEnroll(data.all.every(f => f.status !== 'verified'))
        if (!verified.length && data.all.some(f => f.status === 'verified')) {
          setError('Contact your account administrator to recover your authenticator.')
        }
      } catch {
        if (active) setError('Unable to load verification. Refresh to retry.')
      } finally {
        if (active) setBusy(false)
      }
    }
    void load()
    return () => { active = false }
  }, [])

  async function enroll() {
    setBusy(true)
    setError('')
    try {
      const { data, error } = await createClient().auth.mfa.enroll({ factorType: 'totp', issuer: 'Involved Fit' })
      if (error) throw error
      setFactor(data.id)
      setSetup({ qr: data.totp.qr_code, secret: data.totp.secret })
    } catch {
      setError('Could not set up the authenticator. Refresh and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function verify() {
    if (!factor || busy || code.length !== 6) return
    setBusy(true)
    setError('')
    try {
      const { error } = await createClient().auth.mfa.challengeAndVerify({ factorId: factor, code })
      if (error) throw error
      window.location.replace('/admin')
    } catch {
      setCode('')
      setError('Verification failed. Try a fresh code from your authenticator.')
      setBusy(false)
    }
  }

  const button = 'w-full rounded-xl bg-emerald-400 p-3 font-semibold text-black disabled:opacity-50'
  return (
    <main className="mx-auto max-w-sm space-y-5 px-5 py-12">
      <h1 className="text-2xl font-bold">Admin verification</h1>
      {canEnroll && !factor && <button className={button} disabled={busy} onClick={enroll}>Set up authenticator</button>}
      {setup && <>
        <p>Scan this code in your authenticator app. Keep the setup key private.</p>
        <img className="mx-auto bg-white p-3" src={setup.qr} alt="Authenticator setup QR code" width={220} height={220} />
        <details><summary>Enter the key manually</summary><code className="break-all">{setup.secret}</code></details>
      </>}
      {factors.length > 1 && <label className="block text-sm font-medium">Authenticator
        <select className="mt-2 w-full rounded-xl border bg-transparent p-3" value={factor ?? ''} disabled={busy}
          onChange={e => { setFactor(e.target.value); setCode(''); setError('') }}>
          {factors.map(f => <option key={f.id} value={f.id}>{authenticatorLabel(f)}</option>)}
        </select>
      </label>}
      {factor && <form className="space-y-4" onSubmit={e => { e.preventDefault(); void verify() }}>
        <label>Six-digit authenticator code
          <input className="mt-2 w-full rounded-xl border bg-transparent p-3 text-center text-xl tracking-widest" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </label>
        <button className={button} disabled={busy || code.length !== 6}>Verify</button>
      </form>}
      {busy && <p role="status">Checking…</p>}
      {error && <p role="alert">{error}</p>}
    </main>
  )
}
