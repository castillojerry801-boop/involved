'use client'

import { useEffect, useState } from 'react'
import type { PartnerCard, PartnerPlacement as Placement } from '@/lib/partners/shared'
import { PartnerBanner } from './PartnerBanner'

export function PartnerPlacement({ placement }: { placement: Placement }) {
  const [partners, setPartners] = useState<PartnerCard[] | null>(null)

  useEffect(() => {
    let controller: AbortController | undefined
    async function load() {
      controller?.abort()
      const current = new AbortController()
      controller = current
      try {
        const response = await fetch(`/api/partners?placement=${placement}`, { cache: 'no-store', signal: current.signal })
        if (!response.ok) throw new Error('Unavailable')
        const data = await response.json() as { partners: PartnerCard[] }
        if (!current.signal.aborted) setPartners(data.partners)
      } catch {
        if (!current.signal.aborted) setPartners([])
      }
    }
    void load()
    function onVisible() {
      if (document.visibilityState === 'visible') void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      controller?.abort()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [placement])

  if (!partners?.length) {
    return placement === 'perks' ?
      <p className="rounded-xl bg-white p-4 text-sm text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
        {partners === null ? 'Loading partner offers…' : 'No partner offers available right now.'}
      </p> : null
  }

  return (
    <div className="mt-4 space-y-3">
      {partners.map(partner => <PartnerBanner key={partner.id} partner={partner} placement={placement} />)}
    </div>
  )
}
