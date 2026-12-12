'use client'
import { useState, useEffect, useCallback } from 'react'
import { cmToIn, inToCm } from '@/lib/units'

export type BodyUnit = 'in' | 'cm'

const STORAGE_KEY = 'body_unit'

function writeUnitCookie(u: BodyUnit) {
  document.cookie = `body_unit=${u}; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`
}

export function useBodyUnit() {
  const [unit, setUnitState] = useState<BodyUnit>('in')

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY) as BodyUnit | null
    if (stored === 'in' || stored === 'cm') {
      setUnitState(stored)
      writeUnitCookie(stored)
    }
  }, [])

  const setUnit = useCallback((u: BodyUnit) => {
    setUnitState(u)
    localStorage.setItem(STORAGE_KEY, u)
    writeUnitCookie(u)
  }, [])

  // Convert stored cm value to display string in selected unit
  const toDisplay = useCallback((cm: number | null | undefined): string => {
    if (cm == null) return ''
    if (unit === 'in') return String(cmToIn(cm))
    return String(cm)
  }, [unit])

  // Convert typed input (in selected unit) back to cm for storage
  const fromInput = useCallback((val: string): number | undefined => {
    if (!val) return undefined
    const n = Number(val)
    if (isNaN(n) || n <= 0) return undefined
    return unit === 'in' ? inToCm(n) : n
  }, [unit])

  return { unit, setUnit, toDisplay, fromInput }
}
