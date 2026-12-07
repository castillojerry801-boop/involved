'use client'

import { useState, useEffect } from 'react'
import { X, Timer } from 'lucide-react'
import { cn } from '@/lib/utils'
import { remainingRestSeconds, type RestCountdown } from '@/lib/training/rest-countdown'

interface Props {
  countdown: RestCountdown
  onRestart: (seconds: number) => void
  onDismiss: () => void
}

function playRestChime() {
    try {
      const ctx = new AudioContext()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.frequency.value = 880
      gain.gain.setValueAtTime(0.3, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4)
      osc.start()
      osc.stop(ctx.currentTime + 0.4)
      osc.onended = () => { void ctx.close() }
    } catch {}
}

export default function RestTimer({ countdown, onRestart, onDismiss }: Props) {
  const [remaining, setRemaining] = useState(() => remainingRestSeconds(countdown))
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>
    let finished = remainingRestSeconds(countdown) === 0
    const tick = () => {
      clearTimeout(timeout)
      const now = Date.now()
      const seconds = remainingRestSeconds(countdown, now)
      setRemaining(seconds)
      if (seconds === 0) {
        if (!finished && document.visibilityState === 'visible' && now - countdown.endsAt < 1500) {
          playRestChime()
        }
        finished = true
        return
      }
      timeout = setTimeout(tick, Math.max(1, countdown.endsAt - now - (seconds - 1) * 1000))
    }
    timeout = setTimeout(tick, 0)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('pageshow', tick)
    return () => {
      clearTimeout(timeout)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('pageshow', tick)
    }
  }, [countdown])

  const pct = remaining / countdown.seconds
  const mins = Math.floor(remaining / 60)
  const secs = remaining % 60

  return (
    <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-xs">
      <div className="rounded-2xl bg-zinc-900 dark:bg-zinc-800 text-white shadow-2xl p-3">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <Timer className="size-3.5 text-zinc-400" />
            <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-widest">Rest</span>
          </div>
          <button
            onClick={onDismiss}
            aria-label="Dismiss rest timer"
            className="flex size-6 items-center justify-center rounded-full bg-zinc-700 hover:bg-zinc-600 transition-colors"
          >
            <X className="size-3" />
          </button>
        </div>
        {remaining === 0 ? (
          <p role="status" className="text-xl font-bold">Ready for next set</p>
        ) : (
        <div className="flex items-center gap-3">
          <span className="text-3xl font-black tabular-nums w-16 shrink-0">
            {mins > 0 ? `${mins}:${secs.toString().padStart(2, '0')}` : secs}
          </span>
          <div className="flex-1">
            <div className="h-1.5 w-full rounded-full bg-zinc-700 overflow-hidden">
              <div
                className={cn('h-full rounded-full transition-all duration-1000', remaining <= 5 ? 'bg-red-400' : 'bg-emerald-400')}
                style={{ width: `${pct * 100}%` }}
              />
            </div>
          </div>
        </div>
        )}
        <div className="flex gap-1.5 mt-2">
          {[30, 60, 90].map(s => (
            <button
              key={s}
              onClick={() => onRestart(s)}
              className="flex-1 py-1 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-xs font-semibold transition-colors"
            >
              {s}s
            </button>
          ))}
          <button
            onClick={onDismiss}
            className="flex-1 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold transition-colors"
          >
            {remaining === 0 ? 'Done' : 'Skip'}
          </button>
        </div>
      </div>
    </div>
  )
}
