export interface RestCountdown {
  seconds: number
  endsAt: number
}

export function startRestCountdown(seconds: number, now = Date.now()): RestCountdown {
  return { seconds, endsAt: now + seconds * 1000 }
}

export function remainingRestSeconds(countdown: RestCountdown, now = Date.now()): number {
  return Math.min(countdown.seconds, Math.max(0, Math.ceil((countdown.endsAt - now) / 1000)))
}

export function readRestCountdown(workoutId: string): RestCountdown | null {
  try {
    const stored = localStorage.getItem(`involved:rest:${workoutId}`)
    const countdown = stored ? JSON.parse(stored) as Partial<RestCountdown> | null : null
    if (typeof countdown?.seconds !== 'number' || !Number.isInteger(countdown.seconds) || countdown.seconds <= 0 ||
        typeof countdown.endsAt !== 'number' || !Number.isFinite(countdown.endsAt)) return null
    return { seconds: countdown.seconds, endsAt: countdown.endsAt }
  } catch {
    return null
  }
}

export function saveRestCountdown(workoutId: string, countdown: RestCountdown | null) {
  try {
    const key = `involved:rest:${workoutId}`
    if (countdown) localStorage.setItem(key, JSON.stringify(countdown))
    else localStorage.removeItem(key)
  } catch {
    // The in-memory countdown also works when browser storage is unavailable.
  }
}
