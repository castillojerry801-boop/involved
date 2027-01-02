'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Expand, Minus, Plus, X } from 'lucide-react'
import { cn } from '@/lib/utils'

interface PosterProps {
  src: string
  exerciseName: string
  className?: string
  imgClassName?: string
}

/** An actual modal dialog uses the browser's top layer: it sits above the
 * exercise sheet, traps focus, and restores focus on close. No native bridge. */
function PosterDialog({ src, exerciseName, onClose }: PosterProps & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const el = dialog.current
    if (!el) return
    if (!el.open) el.showModal()
    return () => { if (el.open) el.close() }
  }, [])

  function changeZoom(next: number) {
    setZoom(Math.min(3, Math.max(1, next)))
    if (next === 1) scroll.current?.scrollTo({ top: 0, left: 0 })
  }

  return createPortal(
    <dialog
      ref={dialog}
      aria-label={`${exerciseName} instructional poster`}
      onCancel={e => { e.preventDefault(); onClose() }}
      onClick={e => e.stopPropagation()}
      className="fixed inset-0 m-0 h-[100dvh] w-screen max-h-none max-w-none overflow-hidden border-0 bg-black p-0 text-white open:flex open:flex-col backdrop:bg-black/95"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <h2 className="min-w-0 truncate text-sm font-semibold">{exerciseName}</h2>
        <button type="button" onClick={onClose} aria-label="Close poster" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-zinc-800 hover:bg-zinc-700">
          <X className="size-5" />
        </button>
      </header>
      <div ref={scroll} className="min-h-0 flex-1 overflow-auto overscroll-contain bg-black">
        {failed ? (
          <p role="status" className="p-6 text-center text-zinc-300">Poster couldn't load. Close and try again.</p>
        ) : (
          <div className={cn('flex min-h-full justify-center', zoom === 1 && 'h-full items-center')} style={{ width: `${zoom * 100}%` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={`${exerciseName} instructional poster`}
              onError={() => setFailed(true)}
              className={cn('block object-contain', zoom === 1 ? 'max-h-full max-w-full' : 'h-auto w-full')}
              draggable={false}
            />
          </div>
        )}
      </div>
      <footer className="flex shrink-0 items-center justify-center gap-4 border-t border-zinc-800 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <button type="button" onClick={() => changeZoom(zoom - 0.5)} disabled={zoom === 1 || failed} aria-label="Zoom out" className="flex size-11 items-center justify-center rounded-full bg-zinc-800 disabled:opacity-40"><Minus className="size-5" /></button>
        <button type="button" onClick={() => changeZoom(1)} disabled={failed} className="min-w-20 rounded-lg px-3 py-2 text-sm font-semibold">Fit screen</button>
        <button type="button" onClick={() => changeZoom(zoom + 0.5)} disabled={zoom === 3 || failed} aria-label="Zoom in" className="flex size-11 items-center justify-center rounded-full bg-zinc-800 disabled:opacity-40"><Plus className="size-5" /></button>
      </footer>
    </dialog>,
    document.body,
  )
}

/** Never nest this interactive thumbnail inside another button. List cards
 * continue opening exercise details; detail and workout views can expand. */
export function ExercisePoster({ src, exerciseName, className, imgClassName }: PosterProps) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const failed = failedSrc === src
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={`Enlarge ${exerciseName} poster`}
        disabled={failed}
        onClick={e => { e.stopPropagation(); setOpen(true) }}
        className={cn('relative flex max-w-full items-center justify-center overflow-hidden rounded-lg focus-visible:outline-2 focus-visible:outline-emerald-500', className)}
      >
        {failed ? <span className="p-3 text-xs text-zinc-400">Poster unavailable</span> : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={`${exerciseName} instructional poster`} className={cn('h-full max-w-full object-contain', imgClassName)} onError={() => setFailedSrc(src)} />
            <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-black/80 px-2 py-1.5 text-[11px] font-semibold text-white"><Expand className="size-3.5" aria-hidden="true" /><span className="hidden sm:inline">Enlarge</span></span>
          </>
        )}
      </button>
      {open && <PosterDialog src={src} exerciseName={exerciseName} onClose={() => { setOpen(false); requestAnimationFrame(() => trigger.current?.focus()) }} />}
    </>
  )
}
