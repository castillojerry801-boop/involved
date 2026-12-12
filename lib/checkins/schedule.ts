import 'server-only'
import { CheckInCadence } from '@prisma/client'

export function nextDueDateAfter(from: Date, cadence: CheckInCadence): Date | null {
  if (cadence === 'one_time') return null
  const d = new Date(from)
  if (cadence === 'weekly')   d.setUTCDate(d.getUTCDate() + 7)
  if (cadence === 'biweekly') d.setUTCDate(d.getUTCDate() + 14)
  if (cadence === 'monthly') {
    const day = d.getUTCDate()
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() + 1)
    const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
    d.setUTCDate(Math.min(day, lastDay))
  }
  return d
}

export function parseCalendarDate(s: string): Date | null {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return null
  const [, y, mo, d] = m.map(Number)
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null
  return dt
}

export const VALID_CADENCES: CheckInCadence[] = ['weekly', 'biweekly', 'monthly', 'one_time']
