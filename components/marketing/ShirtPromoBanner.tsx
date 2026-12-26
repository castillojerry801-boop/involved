'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Shirt } from 'lucide-react'

export function ShirtPromoBanner() {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/shirt-promo', { cache: 'no-store', signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.available === true) setAvailable(true) })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  if (!available) return null

  return (
    <section className="relative px-6 pb-10" aria-label="Limited-time shirt offer">
      <div className="mx-auto flex max-w-5xl flex-col items-center gap-6 rounded-3xl border border-emerald-500/40 bg-zinc-950 px-6 py-8 text-center shadow-xl shadow-emerald-950/20 sm:flex-row sm:px-9 sm:text-left">
        <div className="flex size-20 shrink-0 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400" aria-hidden>
          <Shirt className="size-11" strokeWidth={1.6} />
        </div>
        <div className="flex-1">
          <p className="mb-2 text-xs font-bold uppercase tracking-widest text-emerald-400">Limited-time offer</p>
          <h2 className="text-2xl font-black tracking-tight text-white md:text-3xl">Claim Your FREE Involved T-Shirt!</h2>
          <p className="mt-2 text-sm text-zinc-300 md:text-base">All new qualifying Involved+ subscriptions receive a free Involved T-shirt.</p>
          <p className="mt-2 text-xs text-zinc-500">Monthly or annual paid plans. While supplies last. U.S. shipping only.</p>
        </div>
        <Link href="/shirt-promo" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-center text-sm font-bold text-zinc-950 transition-colors hover:bg-emerald-400">
          Subscribe &amp; Claim Your Free Shirt <ArrowRight className="size-4" />
        </Link>
      </div>
    </section>
  )
}
