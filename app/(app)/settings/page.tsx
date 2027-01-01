'use client'

import { useEffect, useState } from 'react'
import { PageHeader } from '@/components/layout/PageHeader'
import { cn } from '@/lib/utils'
import { useWeightUnit } from '@/lib/hooks/use-weight-unit'
import { useBodyUnit } from '@/lib/hooks/use-body-unit'
import { useDistanceUnit } from '@/lib/hooks/use-distance-unit'
import { AppleHealthCard } from '@/components/settings/AppleHealthCard'
import { ChangePasswordCard } from '@/components/settings/ChangePasswordCard'
import { DietaryPreferencesCard } from '@/components/settings/DietaryPreferencesCard'
import { ProgressionSettingsCard } from '@/components/settings/ProgressionSettingsCard'

export default function SettingsPage() {
  const { unit, setUnit } = useWeightUnit()
  const { setUnit: setBUnit } = useBodyUnit()
  const { unit: distUnit, setUnit: setDistUnit } = useDistanceUnit()
  const isUS = unit === 'lbs'
  const [mounted, setMounted] = useState(false)

  useEffect(() => { setMounted(true) }, [])

  return (
    <div className="mx-auto max-w-lg px-4 py-8 md:px-8">
      <PageHeader title="Settings" backHref="/profile" />

      <div className="space-y-4">

        {/* Units */}
        <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
          <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide mb-4">Units</p>

          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-zinc-900 dark:text-white">Units</p>
              <p className="text-xs text-zinc-400 mt-0.5">Weight in lb/kg and body measurements in in/cm</p>
            </div>
            {mounted && (
              <div className="flex shrink-0 rounded-xl border border-zinc-200 dark:border-zinc-700 overflow-hidden text-sm font-semibold">
                {([['U.S.', true], ['Metric', false]] as [string, boolean][]).map(([label, us]) => (
                  <button
                    key={label}
                    onClick={() => { setUnit(us ? 'lbs' : 'kg'); setBUnit(us ? 'in' : 'cm') }}
                    className={cn(
                      'w-16 py-2 text-center transition-colors',
                      isUS === us
                        ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                        : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-zinc-100 dark:border-zinc-800 mt-4">
            <div>
              <p className="text-sm font-semibold text-zinc-900 dark:text-white">Distance unit</p>
              <p className="text-xs text-zinc-400 mt-0.5">Used for walking, running, and activity history</p>
            </div>
            {mounted && (
              <div className="flex shrink-0 rounded-xl border border-zinc-200 dark:border-zinc-700 overflow-hidden text-sm font-semibold">
                {(['mi', 'km'] as const).map(u => (
                  <button
                    key={u}
                    onClick={() => setDistUnit(u)}
                    className={cn(
                      'w-14 py-2 text-center uppercase transition-colors',
                      distUnit === u
                        ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                        : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300'
                    )}
                  >
                    {u}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <AppleHealthCard />

        <DietaryPreferencesCard />

        <ProgressionSettingsCard />

        <ChangePasswordCard />

      </div>
    </div>
  )
}
