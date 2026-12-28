'use client'

import { useCallback, useEffect, useState, type ChangeEvent } from 'react'
import { Plus, ImagePlus, Loader2 } from 'lucide-react'
import { PartnerBanner } from '@/components/partners/PartnerBanner'
import { MAX_ARTWORK_BYTES, PLACEMENTS, PLACEMENT_LABELS, safePartnerUrl, type AdminPartner } from '@/lib/partners/shared'

const emptyPartner: AdminPartner = {
  id: '', name: '', headline: '', description: '', url: '', buttonText: 'Visit website',
  discountCode: '', artwork: null, active: false, today: false, nutrition: false, perks: true,
  impressions: 0, clicks: 0,
}
const fieldClass = 'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white'
const button = 'rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-50'
const secondary = button + ' border border-zinc-300 text-zinc-800 dark:border-zinc-700 dark:text-zinc-100'

export default function PartnersAdminPage() {
  const [partners, setPartners] = useState<AdminPartner[]>([])
  const [form, setForm] = useState<AdminPartner>(emptyPartner)
  const [artworkChanged, setArtworkChanged] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const selectPartner = useCallback((partner: AdminPartner) => {
    setForm({ ...partner })
    setArtworkChanged(false)
    setError('')
    setNotice('')
  }, [])

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/partners', { cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Unable to load partners.')
      setPartners(data.partners)
      selectPartner(data.partners[0] ?? emptyPartner)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load partners.')
    } finally { setLoading(false) }
  }, [selectPartner])
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer) }, [load])

  function change<K extends keyof AdminPartner>(key: K, value: AdminPartner[K]) {
    setForm(old => ({ ...old, [key]: value }))
    setNotice('')
  }

  async function uploadImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > MAX_ARTWORK_BYTES) {
      setError('Choose a PNG, JPEG or WebP image under 2 MB.')
      return
    }
    setReading(true)
    setError('')
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
      change('artwork', data)
      setArtworkChanged(true)
    } catch { setError('Unable to read this image.') }
    finally { setReading(false) }
  }

  async function save(active: boolean) {
    if (!safePartnerUrl(form.url)) { setError('Enter a valid HTTPS website.'); return }
    if (active && !PLACEMENTS.some(p => form[p])) { setError('Select at least one placement before publishing.'); return }
    setBusy(true)
    setError('')
    setNotice('')
    const payload = {
      ...(form.id ? { id: form.id } : {}),
      name: form.name, headline: form.headline, description: form.description, url: form.url,
      buttonText: form.buttonText, discountCode: form.discountCode,
      ...(artworkChanged ? { artwork: form.artwork } : {}),
      active, today: form.today, nutrition: form.nutrition, perks: form.perks,
    }
    try {
      const response = await fetch('/api/admin/partners', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Unable to save partner.')
      const saved = data.partner as AdminPartner
      setPartners(old => old.some(p => p.id === saved.id)
        ? old.map(p => p.id === saved.id ? saved : p) : [saved, ...old])
      setForm(saved)
      setArtworkChanged(false)
      setNotice(saved.active ? 'Promotion published.' : 'Draft saved. Not visible to users.')
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save partner.') }
    finally { setBusy(false) }
  }

  async function pause() {
    if (!form.id || !form.active) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/admin/partners', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: form.id }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Unable to pause partner.')
      const saved = data.partner as AdminPartner
      setPartners(old => old.map(p => p.id === saved.id ? saved : p))
      setForm(old => ({ ...old, active: false }))
      setNotice('Promotion paused. No new banner views. Unsaved edits remain in the form.')
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to pause partner.') }
    finally { setBusy(false) }
  }

  const locked = busy || reading || loading
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 md:px-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-white">Partners</h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Manage partner promotions and aggregate views and clicks.</p>
        </div>
        <button type="button" disabled={locked} onClick={() => selectPartner(emptyPartner)} className={secondary + ' inline-flex items-center gap-2'}>
          <Plus className="size-4" /> New partner
        </button>
      </div>
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">{notice}</p>}
      {loading && <Loader2 className="size-5 animate-spin text-zinc-500" />}
      {!loading && (
        <div className="grid gap-4 lg:grid-cols-[minmax(200px,1fr)_minmax(0,2fr)]">
          <aside className="space-y-2">
            {partners.map(p => (
              <button type="button" key={p.id} disabled={locked} onClick={() => selectPartner(p)}
                className={`w-full rounded-xl border p-4 text-left transition ${p.id === form.id ? 'border-emerald-500' : 'border-zinc-200 dark:border-zinc-800'} bg-white dark:bg-zinc-900`}>
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="break-words font-semibold text-zinc-900 dark:text-white">{p.name}</p>
                  <span className={p.active ? 'text-xs font-semibold text-emerald-600 dark:text-emerald-400' : 'text-xs text-zinc-500'}>{p.active ? 'Live' : 'Draft'}</span>
                </div>
                <p className="mt-2 text-xs text-zinc-500">{p.impressions.toLocaleString()} views · {p.clicks.toLocaleString()} clicks</p>
              </button>
            ))}
            {!partners.length && <p className="text-sm text-zinc-500">No saved partners.</p>}
            <button type="button" disabled={locked} onClick={() => { setLoading(true); setError(''); void load() }} className={secondary + ' w-full'}>Refresh counts</button>
          </aside>
          <div className="space-y-4">
            <form onSubmit={event => { event.preventDefault(); void save(form.active) }} className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900 md:p-6">
              <fieldset disabled={locked} className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-sm font-medium">Partner name
                    <input className={fieldClass} maxLength={80} required value={form.name} onChange={e => change('name', e.target.value)} />
                  </label>
                  <label className="space-y-1 text-sm font-medium">Button text
                    <input className={fieldClass} maxLength={40} required value={form.buttonText} onChange={e => change('buttonText', e.target.value)} />
                  </label>
                </div>
                <label className="block space-y-1 text-sm font-medium">Headline
                  <input className={fieldClass} maxLength={100} required value={form.headline} onChange={e => change('headline', e.target.value)} />
                </label>
                <label className="block space-y-1 text-sm font-medium">Description (optional)
                  <textarea className={fieldClass} rows={2} maxLength={180} value={form.description} onChange={e => change('description', e.target.value)} />
                </label>
                <label className="block space-y-1 text-sm font-medium">Website URL
                  <input className={fieldClass} type="url" required maxLength={2048} value={form.url} onChange={e => change('url', e.target.value)} placeholder="https://…" />
                </label>
                <label className="block space-y-1 text-sm font-medium">Discount code (optional)
                  <input className={fieldClass} maxLength={40} value={form.discountCode} onChange={e => change('discountCode', e.target.value)} />
                </label>
                <div>
                  <p className="mb-2 text-sm font-medium">Banner artwork (optional)</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className={secondary + ' inline-flex cursor-pointer items-center gap-2'}>
                      <ImagePlus className="size-4" /> {form.artwork ? 'Replace image' : 'Upload image'}
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={uploadImage} />
                    </label>
                    {form.artwork && <button type="button" className={secondary} onClick={() => { change('artwork', null); setArtworkChanged(true) }}>Remove image</button>}
                  </div>
                  <p className="mt-1 text-xs text-zinc-500">PNG, JPEG or WebP · under 2 MB · wide landscape artwork works best.</p>
                </div>
                <div>
                  <p className="mb-2 text-sm font-medium">Placements</p>
                  <div className="flex flex-wrap gap-3">
                    {PLACEMENTS.map(p => (
                      <label key={p} className="flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-700">
                        <input type="checkbox" className="size-4 accent-emerald-500" checked={form[p]} onChange={e => change(p, e.target.checked)} />
                        {PLACEMENT_LABELS[p]}
                      </label>
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-zinc-500">One live promotion per Today or Nutrition page; multiple in Partner Perks.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                  <button type="submit" className={secondary}>{busy ? 'Saving…' : form.active ? 'Save changes' : 'Save draft'}</button>
                  <button type="button" className={button + (form.active ? ' bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900' : ' bg-emerald-500 text-zinc-950')}
                    onClick={e => { if (form.active) void pause(); else if (e.currentTarget.form?.reportValidity()) void save(true) }}>
                    {form.active ? 'Pause promotion' : 'Publish promotion'}
                  </button>
                  <span className="text-xs text-zinc-500">{form.active ? 'Live on selected pages' : 'Not shown to users'}</span>
                </div>
              </fieldset>
            </form>
            <section>
              <h2 className="mb-2 text-sm font-semibold text-zinc-600 dark:text-zinc-300">Banner preview</h2>
              <PartnerBanner key={form.id || 'new'} partner={form} placement="today" preview />
              <p className="mt-2 text-xs text-zinc-500">Views are counted once per browser session and placement when the banner is visible. Clicks are aggregate, approximate counts. No user-specific data is sent to partners.</p>
            </section>
          </div>
        </div>
      )}
    </div>
  )
}
