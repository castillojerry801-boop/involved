'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import {
  authenticatorLabel, readAuthenticatorState, enrollAdditionalAuthenticator,
  verifyAdditionalAuthenticator, discardPendingAuthenticator,
  type AuthenticatorFactor,
} from '@/lib/admin/authenticator'

const primary = 'w-full rounded-xl bg-emerald-400 p-3 font-semibold text-black disabled:opacity-50'
const secondary = 'rounded-xl border border-zinc-500/40 px-3 py-2 text-sm font-medium disabled:opacity-50'
const field = 'mt-1 w-full rounded-xl border border-zinc-500/40 bg-transparent p-3'
type Setup = Awaited<ReturnType<typeof enrollAdditionalAuthenticator>>

export default function AuthenticatorManager({email}:{email:string}) {
  const [verified, setVerified] = useState<AuthenticatorFactor[]>([])
  const [pending, setPending] = useState<AuthenticatorFactor[]>([])
  const [name, setName] = useState('Apple Passwords')
  const [setup, setSetup] = useState<Setup>()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)

  async function refresh() {
    const state = await readAuthenticatorState(createClient().auth.mfa)
    setVerified(state.verified)
    setPending(state.pending)
  }
  useEffect(() => {
    let active = true
    void readAuthenticatorState(createClient().auth.mfa).then(state => {
      if (!active) return
      setVerified(state.verified)
      setPending(state.pending)
    }).catch(() => {
      if (active) setError('Unable to load authenticators. Verify your admin session and refresh.')
    }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [])

  async function start() {
    if (busy || setup || !verified.length) return
    setBusy(true)
    setError('')
    setSuccess(false)
    try {
      const next = await enrollAdditionalAuthenticator(createClient().auth.mfa, name)
      setSetup(next)
      setCode('')
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to set up an authenticator.') }
    finally { setBusy(false) }
  }

  async function verify() {
    if (busy || !setup || code.length !== 6) return
    setBusy(true)
    setError('')
    try {
      await verifyAdditionalAuthenticator(createClient().auth.mfa, setup.id, code)
      setSetup(undefined)
      setCode('')
      setSuccess(true)
      try { await refresh() } catch { setError('Your new code was verified. Reload to see the updated list.') }
    } catch(e) { setCode(''); setError(e instanceof Error ? e.message : 'Verification failed.') }
    finally { setBusy(false) }
  }

  async function discard(id:string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await discardPendingAuthenticator(createClient().auth.mfa,id)
      if (setup?.id === id) { setSetup(undefined); setCode('') }
      await refresh()
    } catch(e) { setError(e instanceof Error ? e.message : 'Unable to discard setup.') }
    finally { setBusy(false) }
  }

  return <main className="mx-auto max-w-lg space-y-6 px-5 py-8">
    <Link href="/admin" className="text-sm font-medium underline">Back to admin</Link>
    <div className="space-y-1">
      <h1 className="text-2xl font-bold">Admin authenticators</h1>
      <p className="break-all text-sm">Signed in as <strong>{email}</strong></p>
    </div>
    {success && <p role="status" className="rounded-xl border border-emerald-500 p-3 text-sm">
      New authenticator verified. It will be available at your next admin sign-in. Your existing authenticators remain active.
    </p>}
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
    {verified.length > 0 && <section className="space-y-3">
      <h2 className="font-semibold">Verified authenticators</h2>
      {verified.map(f => <div key={f.id} className="rounded-xl border border-zinc-500/30 p-3 text-sm">
        <p className="font-medium">{authenticatorLabel(f)}</p>
        <p className="text-xs opacity-70">Active</p>
      </div>)}
    </section>}
    {pending.filter(f => f.id !== setup?.id).length > 0 && <section className="space-y-2">
      <h2 className="font-semibold">Unfinished setup</h2>
      {pending.filter(f => f.id !== setup?.id).map(f => <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-500/30 p-3 text-sm">
        <span>{authenticatorLabel(f)}</span>
        <button type="button" className={secondary} disabled={busy || !!setup} onClick={() => discard(f.id)}>Discard unfinished setup</button>
      </div>)}
    </section>}
    {!setup ? <section className="space-y-3">
      <h2 className="font-semibold">Add an authenticator</h2>
      <p className="text-sm">Add a separate code generator for this account. Existing verified authenticators stay active. Completing setup may sign out your other devices.</p>
      <label className="block text-sm font-medium">Authenticator name
        <input className={field} maxLength={60} value={name} disabled={busy} onChange={e=> setName(e.target.value)} placeholder="Apple Passwords" />
      </label>
      <button type="button" className={primary} disabled={busy || !name.trim() || !verified.length} onClick={start}>Set up another authenticator</button>
    </section> : <section className="space-y-4 rounded-xl border border-zinc-500/30 p-4">
      <h2 className="font-semibold">Scan your new code</h2>
      <p className="text-sm">In Apple Passwords, select the Involved entry for <strong>{email}</strong> and start verification code setup. Scan the QR code or enter the setup key privately.</p>
      <img src={setup.qr} alt="New authenticator setup QR code" width={220} height={220} className="mx-auto bg-white p-3" />
      <details className="text-sm"><summary className="cursor-pointer">Enter the setup key manually</summary><code className="mt-2 block select-all break-all">{setup.secret}</code></details>
      <form className="space-y-3" onSubmit={e=>{e.preventDefault(); void verify()}}>
        <label className="block text-sm font-medium">Six-digit code from your new entry
          <input className={field+' text-center text-xl tracking-widest'} inputMode="numeric" autoComplete="one-time-code" value={code} disabled={busy} onChange={e=>setCode(e.target.value.replace(/\D/g,'').slice(0,6))}/>
        </label>
        <button className={primary} disabled={busy || code.length!==6}>Verify new authenticator</button>
        <button type="button" className={secondary+' w-full'} disabled={busy} onClick={()=>discard(setup.id)}>Cancel unfinished setup</button>
      </form>
    </section>}
    {busy && <p role="status" className="text-sm opacity-70">Working…</p>}
  </main>
}
