'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronRight, Shirt } from 'lucide-react'
import { getNativePlatform } from '@/lib/native/platform'

// The launch promotion is website-only. Do not surface it in either native
// app shell or modify the in-app subscription checkout.
export function ShirtPromoProfileLink() {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    if (getNativePlatform() !== 'web') return
    const controller = new AbortController()
    fetch('/api/shirt-promo', { cache: 'no-store', signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.available === true) setAvailable(true) })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  if (!available) return null

  return (
    <Link href="/shirt-promo" className="mb-6 flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-5 py-4 text-sm font-medium transition-colors hover:bg-emerald-500/15">
      <Shirt className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
      <span className="flex-1">Involved+ free T-shirt offer</span>
      <ChevronRight className="size-4 text-zinc-400" />
    </Link>
  )
}
