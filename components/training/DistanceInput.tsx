'use client'

import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { DISTANCE_UNITS, distanceInputText, parseDistanceInput, validDistanceM, type AthleticDistanceUnit } from '@/lib/training/distance'

/** Decimal-safe controlled input: keep the user’s exact text while typing.
 * Invalid drafts propagate NaN so callers can block Save rather than losing
 * or silently rounding away the value. Unit changes only format stored metres. */
export function DistanceInput({ valueM, unit, onChange, label, className, disabled, placeholder = '—' }: {
  valueM: number | null | undefined
  unit: AthleticDistanceUnit
  onChange: (value: number | null) => void
  label: string
  className?: string
  disabled?: boolean
  placeholder?: string
}) {
  const [draft, setDraft] = useState(() => distanceInputText(valueM, unit))
  const last = useRef({ valueM, unit })
  useEffect(() => {
    if (Object.is(last.current.valueM, valueM) && last.current.unit === unit) return
    last.current = { valueM, unit }
    // Do not discard invalid text if the unit is changed. It stays invalid
    // until the user edits or clears it, protecting against silent data loss.
    if (valueM != null && !validDistanceM(Number(valueM))) return
    setDraft(distanceInputText(valueM, unit))
  }, [valueM, unit])
  const invalid = valueM != null && !validDistanceM(Number(valueM))
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={`${label} (${unit})`}
      aria-invalid={invalid || undefined}
      title={invalid ? 'Enter a positive distance within the supported range, or clear the field.' : undefined}
      disabled={disabled}
      placeholder={placeholder}
      value={draft}
      onFocus={e => e.currentTarget.select()}
      onChange={e => {
        const text = e.target.value
        const metres = parseDistanceInput(text, unit)
        last.current = { valueM: metres, unit }
        setDraft(text)
        onChange(metres)
      }}
      className={cn(className, invalid && 'border-red-500 dark:border-red-500')}
    />
  )
}

const UNIT_LABELS: Record<AthleticDistanceUnit,string> = {m:'m',yd:'yd',ft:'ft',km:'km',mi:'mi'}
export function DistanceUnitSelect({ unit, onChange, label = 'Distance unit', disabled }: {
  unit: AthleticDistanceUnit
  onChange: (unit: AthleticDistanceUnit) => void
  label?: string
  disabled?: boolean
}) {
  return (
    <select aria-label={label} value={unit} onChange={e => onChange(e.target.value as AthleticDistanceUnit)} disabled={disabled}
      className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-1.5 py-1 text-xs text-zinc-700 dark:text-zinc-300">
      {DISTANCE_UNITS.map(value => <option key={value} value={value}>{UNIT_LABELS[value]}</option>)}
    </select>
  )
}
