'use client'

import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'
import { ExternalLink } from 'lucide-react'
import { safePartnerUrl, type PartnerCard, type PartnerPlacement, type PartnerEvent } from '@/lib/partners/shared'

function sendEvent(event: PartnerEvent) {
  // First-party aggregate counters only. A failed count must never block a link.
  void fetch('/api/partners', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
    keepalive: true,
  }).catch(() => {})
}

export function PartnerBanner({ partner, placement, preview = false }: {
  partner: PartnerCard
  placement: PartnerPlacement
  preview?: boolean
}) {
  const card = useRef<HTMLElement>(null)
  const counted = useRef(false)
  const opening = useRef(false)
  const [linkError, setLinkError] = useState(false)
  const url = safePartnerUrl(partner.url)

  useEffect(() => {
    const node = card.current
    if (preview || !node || !url || !('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting && e.intersectionRatio >= 0.5) ||
          document.visibilityState !== 'visible' || counted.current) return
      counted.current = true
      observer.disconnect()
      const key = `involved:partner-view:${partner.id}:${placement}`
      try {
        if (sessionStorage.getItem(key)) return
        sessionStorage.setItem(key, '1')
      } catch { /* Storage may be disabled; count once per mount. */ }
      sendEvent({ id: partner.id, placement, event: 'impression' })
    }, { threshold: 0.5 })
    observer.observe(node)
    return () => observer.disconnect()
  }, [partner.id, placement, preview, url])

  async function openLink(event: MouseEvent<HTMLAnchorElement>) {
    if (preview || !url) { event.preventDefault(); return }
    setLinkError(false)
    if (!Capacitor.isNativePlatform()) {
      sendEvent({ id: partner.id, placement, event: 'click' })
      return
    }
    event.preventDefault()
    if (opening.current) return
    opening.current = true
    try {
      await Browser.open({ url })
      sendEvent({ id: partner.id, placement, event: 'click' })
    } catch {
      setLinkError(true)
    } finally { opening.current = false }
  }

  if (!url && !preview) return null
  const linkStyle = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-zinc-950 transition hover:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400'
  return (
    <article ref={card} className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      {partner.artwork && (
        // Validated and re-encoded first-party artwork; no remote requests.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={partner.artwork} alt="" className="max-h-44 w-full bg-zinc-950 object-contain" />
      )}
      <div className="p-4">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">Partner promotion</p>
        <p className="mt-1.5 break-words text-sm font-semibold text-zinc-600 dark:text-zinc-300">{partner.name || 'Partner name'}</p>
        <p className="mt-0.5 break-words text-lg font-bold text-zinc-900 dark:text-white">{partner.headline || 'Promotion headline'}</p>
        {partner.description && <p className="mt-1 break-words text-sm text-zinc-600 dark:text-zinc-400">{partner.description}</p>}
        {partner.discountCode && (
          <p className="mt-2 text-xs font-medium text-zinc-600 dark:text-zinc-300">
            Code: <span className="break-all rounded bg-zinc-100 px-2 py-1 font-mono font-bold dark:bg-zinc-800">{partner.discountCode}</span>
          </p>
        )}
        <div className="mt-3">
          {preview ? (
            <span className={linkStyle}>{partner.buttonText || 'Visit website'} <ExternalLink className="size-4 shrink-0" /></span>
          ) : (
            <a href={url ?? undefined} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={openLink} className={linkStyle}>
              {partner.buttonText} <ExternalLink className="size-4 shrink-0" />
            </a>
          )}
        </div>
        {linkError && <p role="status" className="mt-2 text-xs text-red-600 dark:text-red-400">Unable to open the website. Please try again.</p>}
      </div>
    </article>
  )
}
