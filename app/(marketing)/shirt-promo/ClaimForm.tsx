'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { FULFILLMENT_LABELS, SHIRT_SIZES, SHIPPING_STATES } from '@/lib/shirt-promo/shared'

type ClaimState = 'signed_out' | 'eligible' | 'not_eligible' | 'closed' | 'claimed'
type Status = { state: ClaimState; claim?: { status: keyof typeof FULFILLMENT_LABELS } }
const fieldClass = 'w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-400'
const buttonClass = 'inline-flex justify-center rounded-xl bg-emerald-500 px-4 py-3 font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50'

export default function ClaimForm() {
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const check = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await fetch('/api/shirt-promo/claim', { cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Unable to check eligibility.')
      setStatus(data as Status)
    } catch {
      setError('Unable to check eligibility. Please try again.')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { void check() }, [check])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const fields = Object.fromEntries(form.entries())
    setSaving(true)
    setError('')
    try {
      const response = await fetch('/api/shirt-promo/claim', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields),
      })
      const data = await response.json()
      if (!response.ok) { setError(data.error || 'Unable to save your claim.'); return }
      setStatus(data as Status)
    } catch { setError('Unable to save your claim. Please try again.') }
    finally { setSaving(false) }
  }

  return (
    <div className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 md:p-5">
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-950 p-3 text-sm text-red-200">{error}</p>}
      {loading ? <p role="status" className="text-sm text-zinc-400">Checking your eligibility…</p>
        : !status ? <button onClick={check} className={buttonClass}>Try again</button>
        : status.state === 'signed_out' ? (
          <Link href="/login?next=%2Fshirt-promo" className={buttonClass}>Sign in to claim</Link>
        ) : status.state === 'closed' ? (
          <p className="text-sm text-zinc-300">The shirt offer is currently unavailable.</p>
        ) : status.state === 'not_eligible' ? (
          <div className="space-y-3">
            <p className="text-sm text-zinc-300">We haven&apos;t verified a qualifying new paid subscription for this account yet. If you just subscribed, wait a few minutes, then check again.</p>
            <button onClick={check} className={buttonClass}>Check again</button>
            <p className="text-xs text-zinc-400">Already paid and still having trouble? <Link href="/support" className="text-emerald-400 underline">Contact support.</Link></p>
          </div>
        ) : status.state === 'claimed' ? (
          <div className="space-y-2" role="status">
            <h2 className="font-bold text-emerald-400">Your shirt is claimed!</h2>
            <p className="text-sm text-zinc-300">Fulfillment status: {status.claim ? FULFILLMENT_LABELS[status.claim.status] : 'Claimed'}.</p>
            <p className="text-xs text-zinc-400">Need to correct your shipping details? <Link href="/support" className="text-emerald-400 underline">Contact support.</Link></p>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <h2 className="font-bold text-emerald-400">You qualify! Where should we send your shirt?</h2>
            <label className="block text-sm">Full name<input name="fullName" autoComplete="name" required maxLength={100} className={fieldClass} /></label>
            <label className="block text-sm">Shirt size
              <select name="shirtSize" required defaultValue="" className={fieldClass}>
                <option value="" disabled>Select size</option>
                {SHIRT_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
              </select>
            </label>
            <label className="block text-sm">Street address<input name="addressLine1" autoComplete="address-line1" required maxLength={150} className={fieldClass} /></label>
            <label className="block text-sm">Apartment or unit (optional)<input name="addressLine2" autoComplete="address-line2" maxLength={150} className={fieldClass} /></label>
            <label className="block text-sm">City<input name="city" autoComplete="address-level2" required maxLength={100} className={fieldClass} /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm">State
                <select name="state" autoComplete="address-level1" required defaultValue="" className={fieldClass}>
                  <option value="" disabled>Select state</option>
                  {SHIPPING_STATES.map(state => <option key={state} value={state}>{state}</option>)}
                </select>
              </label>
              <label className="block text-sm">ZIP code<input name="zip" autoComplete="postal-code" required maxLength={10} inputMode="numeric" className={fieldClass} /></label>
            </div>
            <p className="text-xs leading-relaxed text-zinc-400">Free U.S. shipping. Your name, size, account email and shipping address are used to verify and fulfill this promotion. We only share shipping details as needed to deliver your shirt. <Link href="/privacy" className="text-emerald-400 underline">Privacy Policy</Link>.</p>
            <button type="submit" disabled={saving} className={buttonClass + ' w-full'}>{saving ? 'Submitting…' : 'Claim my free shirt'}</button>
          </form>
        )}
    </div>
  )
}
