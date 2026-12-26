'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { FULFILLMENT_LABELS, FULFILLMENT_STATUSES } from '@/lib/shirt-promo/shared'

type Fulfillment = keyof typeof FULFILLMENT_LABELS
type Promotion = { enabled: boolean; capacity: number; claimedCount: number; openedAt: string | null; closedAt: string | null }
type Claim = {
  id: string; test: boolean; email: string | null; fullName: string; shirtSize: string;
  addressLine1: string; addressLine2: string | null; city: string; state: string;
  zip: string; country: string; status: Fulfillment; createdAt: string;
}
type Data = { promotion: Promotion; claims: Claim[] }

const control = 'rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900'
const action = 'rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50'

export default function ShirtPromoAdminPage() {
  const [data, setData] = useState<Data | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [capacity, setCapacity] = useState('15')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState<'all' | Fulfillment>('all')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await fetch('/api/admin/shirt-promo', { cache: 'no-store' })
      const json = await response.json()
      if (!response.ok) { setError(json.error || 'Unable to load shirt claims.'); return }
      setData(json)
      setEnabled(json.promotion.enabled)
      setCapacity(String(json.promotion.capacity))
    } catch { setError('Unable to load shirt claims.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  async function update(body: Record<string, unknown>) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/admin/shirt-promo', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = await response.json()
      if (!response.ok) { setError(json.error || 'Unable to save.'); return }
      await load()
      setNotice('Saved.')
    } catch { setError('Unable to save.') }
    finally { setBusy(false) }
  }

  function savePromotion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (capacity.trim() === '') return
    void update({ action: 'promotion', enabled, capacity: Number(capacity) })
  }

  const promo = data?.promotion
  const remaining = promo ? promo.capacity - promo.claimedCount : 0
  const live = !!promo?.enabled && remaining > 0
  const claims = data?.claims ?? []
  const visible = claims.filter(c => filter === 'all' || c.status === filter)

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-7 md:px-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight">Shirt Promo</h1>
          <p className="mt-1 text-sm text-zinc-500">Manage the limited-time offer and fulfill verified Involved+ claims.</p>
        </div>
        <button className={control} disabled={loading || busy} onClick={load}>Refresh</button>
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-300">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">{notice}</p>}
      {loading && !data ? <p className="text-sm text-zinc-500">Loading promotion…</p> : !promo ? null : <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['Homepage offer', live ? 'Live' : 'Hidden'],
            ['Shirts allocated', promo.capacity],
            ['Shirts claimed', promo.claimedCount],
            ['Shirts available', remaining],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <p className="text-xs text-zinc-500">{label}</p><p className="mt-2 text-xl font-black">{value}</p>
            </div>
          ))}
        </div>
        <form onSubmit={savePromotion} className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="font-bold">Promotion controls</h2>
          <label className="flex items-center gap-3 text-sm font-medium">
            <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} disabled={busy} className="size-5 accent-emerald-500" />
            Show the homepage offer and allow new qualifying purchases
          </label>
          <label className="flex max-w-xs flex-col gap-1 text-sm">Total shirt allocation
            <input type="number" min={promo.claimedCount} max={10000} required step={1} value={capacity} onChange={e => setCapacity(e.target.value)} className={control} disabled={busy} />
          </label>
          <p className="text-xs leading-relaxed text-zinc-500">The offer hides automatically when stock runs out. When you turn it off, customers who paid during the offer can still claim while supplies last. Reopening extends the original promotional window (including the time it was paused). Claims remain allocated if an account is deleted.</p>
          <p className="text-xs text-zinc-500">{promo.openedAt ? 'Started: ' + new Date(promo.openedAt).toLocaleString() : 'Not yet started'}{promo.closedAt ? ' · Closed: ' + new Date(promo.closedAt).toLocaleString() : ''}</p>
          <button type="submit" className={action} disabled={busy || loading}>Save promotion settings</button>
        </form>

        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">Shirt claims</h2>
              <p className="text-xs text-zinc-500">Shipping information is private. Use only for fulfillment.</p>
            </div>
            <label className="flex items-center gap-2 text-sm">Status
              <select className={control} value={filter} onChange={e => setFilter(e.target.value as 'all' | Fulfillment)}>
                <option value="all">All</option>
                {FULFILLMENT_STATUSES.map(s => <option key={s} value={s}>{FULFILLMENT_LABELS[s]}</option>)}
              </select>
            </label>
          </div>
          {visible.length === 0 ? <div className="rounded-xl border border-zinc-200 p-6 text-center text-sm text-zinc-500 dark:border-zinc-800">No matching shirt claims.</div> : (
            <div className="grid gap-3 lg:grid-cols-2">
              {visible.map(claim => (
                <article key={claim.id} className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      {claim.test && <p className="text-sm font-bold text-amber-600">Test claim · Do not ship</p>}
                      <h3 className="font-bold">{claim.fullName}</h3>
                      <p className="break-all text-xs text-zinc-500">{claim.email || 'No account email'}</p>
                      <p className="mt-1 text-xs text-zinc-500">Claimed {new Date(claim.createdAt).toLocaleDateString()}</p>
                    </div>
                    <span className="rounded-lg bg-emerald-500/15 px-3 py-1 text-sm font-bold text-emerald-700 dark:text-emerald-400">Size {claim.shirtSize}</span>
                  </div>
                  <div className="rounded-lg bg-zinc-100 p-3 text-sm dark:bg-zinc-800">
                    <p>{claim.addressLine1}</p>{claim.addressLine2 && <p>{claim.addressLine2}</p>}
                    <p>{claim.city}, {claim.state} {claim.zip}</p><p>{claim.country}</p>
                  </div>
                  <label className="flex items-center justify-between gap-2 text-sm">Fulfillment
                    <select className={control} disabled={busy} value={claim.status} onChange={e => void update({ action: 'fulfillment', claimId: claim.id, status: e.target.value })}>
                      {FULFILLMENT_STATUSES.map(s => <option key={s} value={s}>{FULFILLMENT_LABELS[s]}</option>)}
                    </select>
                  </label>
                </article>
              ))}
            </div>
          )}
        </section>
      </>}
    </main>
  )
}
