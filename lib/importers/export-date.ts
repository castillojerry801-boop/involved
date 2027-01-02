/**
 * Parse supported CSV timestamps without relying on host timezone or locale.
 * Ambiguous fall-back wall times choose the earlier instant; nonexistent
 * spring-forward wall times and invalid calendar dates are rejected.
 */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
export function parseExportDate(raw: string, timezone: string): Date | null {
  const s = raw.trim()
  const isoOffset = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i
  if (isoOffset.test(s)) {
    const d = new Date(s)
    return Number.isFinite(d.getTime()) ? d : null
  }
  let year: number, month: number, day: number, time: string | undefined
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?))?$/i.exec(s)
  const mdy = /^([A-Za-z]{3})\s+(\d{1,2}),?\s+(\d{4})(?:,?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?))?$/i.exec(s)
  const dmy = /^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})(?:,?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?))?$/i.exec(s)
  if (iso) { year = +iso[1]; month = +iso[2]; day = +iso[3]; time = iso[4] }
  else if (mdy) { year = +mdy[3]; month = MONTHS.indexOf(mdy[1].toLowerCase()) + 1; day = +mdy[2]; time = mdy[4] }
  else if (dmy) { year = +dmy[3]; month = MONTHS.indexOf(dmy[2].toLowerCase()) + 1; day = +dmy[1]; time = dmy[4] }
  else return null
  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null
  let hour = 0, minute = 0, second = 0
  if (time) {
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?$/i.exec(time)!
    hour = +m[1]; minute = +m[2]; second = +(m[3] ?? 0)
    if (m[4]) {
      if (hour < 1 || hour > 12) return null
      hour = hour % 12 + (m[4].toUpperCase() === 'PM' ? 12 : 0)
    }
    if (hour > 23 || minute > 59 || second > 59) return null
  }
  const wall = Date.UTC(year, month - 1, day, hour, minute, second)
  const ref = new Date(wall)
  if (ref.getUTCDate() !== day || ref.getUTCMonth() !== month - 1) return null
  // A date-only export has no known time. Use local midnight as a placeholder.
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    const localAt = (ms: number) => {
      const p = Object.fromEntries(formatter.formatToParts(new Date(ms)).map(x => [x.type, x.value]))
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
    }
    const offsets = new Set([-86400000, 0, 86400000].map(delta => localAt(wall + delta) - (wall + delta)))
    const valid = [...offsets].map(offset => wall - offset).filter(ms => localAt(ms) === wall).sort((a, b) => a - b)
    return valid.length ? new Date(valid[0]) : null
  } catch { return null }
}

/** For scheduledDate (date-only), retain the export's source-local calendar day. */
export function sourceCalendarDate(raw: string, fallback: Date): Date {
  const parsed = parseExportDate(raw, 'UTC')
  if (!parsed) return fallback
  const explicit = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim())
  return explicit ? new Date(explicit[1] + 'T00:00:00Z') : new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()))
}
