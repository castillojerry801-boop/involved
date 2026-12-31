'use client'

import { useSyncExternalStore, useState, type FormEvent } from 'react'
import type { ToolSlug } from '@/lib/calculators/public-tools'
import { calcTDEE, calcBMR, type ActivityLevel } from '@/lib/calculators/tdee'
import {
  suggestMacros,
  MACRO_SPLITS, KCAL_PER_PROTEIN, KCAL_PER_CARB, KCAL_PER_FAT,
  type MacroGoal,
} from '@/lib/calculators/macros'
import { tdeeAllLevels, PUBLIC_ACTIVITY_LABELS as ACTIVITY_LABELS, adjustPublicMacros, macroCalorieContributions } from '@/lib/calculators/public-interactive'
import { calcOneRM, lbsToKg } from '@/lib/calculators/one-rm'
import { calcPace, formatPace, MI_PER_KM } from '@/lib/calculators/pace'
import { calcHRZonesFromAge } from '@/lib/calculators/heart-rate-zones'
import { calcWeightGoalTimeline } from '@/lib/calculators/weight-goal'

type Answer = { rows: [string, string][] } | { message: string }
const field = 'mt-2 block w-full min-w-0 rounded-xl border border-zinc-700 bg-zinc-950 p-3 text-base text-white focus:border-emerald-400 focus:outline-none'

function NumberField({ name, label, min = 1, max, step = 1, initial }: {
  name: string; label: string; min?: number; max: number; step?: number; initial?: number
}) {
  return <label className="min-w-0">{label}
    <input className={field} type="number" inputMode={step === 1 ? 'numeric' : 'decimal'}
      required name={name} min={min} max={max} step={step} defaultValue={initial} />
  </label>
}

function calculate(slug: ToolSlug, data: FormData, metric: boolean): Answer {
  const num = (key: string) => Number(data.get(key))
  const kg = (key: string) => metric ? num(key) : lbsToKg(num(key))
  switch (slug) {
    case 'bmr-calculator':
    case 'tdee-calculator': {
      const height = metric ? num('cm') : (num('feet') * 12 + num('inches')) * 2.54
      const sex = data.get('sex') === 'male' ? 'male' : 'female'
      if (slug === 'bmr-calculator') {
        const r = calcBMR(kg('weight'), height, num('age'), sex)
        return r.ok ? { rows: [['Resting energy', r.bmr + ' kcal/day']] } : r
      }
      const r = calcTDEE(kg('weight'), height, num('age'), sex, data.get('activity') as ActivityLevel)
      if (!r.ok) return r
      if (r.bmr <= 0 || !Number.isFinite(r.bmr) || !Number.isFinite(r.tdee)) return { message: 'These inputs are outside the usable range of this estimate.' }
      const selectedLevel = data.get('activity') as ActivityLevel
      const levels = tdeeAllLevels(r.bmr)
      return {
        rows: [
          ['BMR (resting)', r.bmr + ' kcal/day'],
          ...levels.map(l => [
            l.label.split(' (')[0] + (l.level === selectedLevel ? ' ✓' : ''),
            l.tdee + ' kcal/day',
          ] as [string, string]),
        ],
      }
    }
    case 'macro-calculator': {
      const calories = num('calories')
      const goal = data.get('goal') as MacroGoal
      if (!Number.isSafeInteger(calories) || calories < 1200 || calories > 10000 || !Object.hasOwn(MACRO_SPLITS, goal)) return { message: 'Enter a valid calorie amount and choose an example split.' }
      const r = suggestMacros(calories, goal)
      if (!r.ok) return r
      const { proteinG, carbohydrateG, fatG, proteinPct, carbPct, fatPct } = r.targets
      return {
        rows: [
          ['Protein', `${proteinG} g (${proteinPct}%)`],
          ['Carbohydrates', `${carbohydrateG} g (${carbPct}%)`],
          ['Fat', `${fatG} g (${fatPct}%)`],
        ],
      }
    }
    case 'one-rep-max-calculator': {
      const r = calcOneRM({ weight: num('weight'), unit: metric ? 'kg' : 'lbs', reps: num('reps') })
      return r.ok ? { rows: [['One rep max', metric ? r.oneRMKg.toFixed(1) + ' kg' : r.oneRMLbs.toFixed(1) + ' lb']] } : r
    }
    case 'heart-rate-zones': {
      const r = calcHRZonesFromAge(num('age'))
      if (!r.ok) return r
      return { rows: [['Maximum', r.maxHR + ' bpm'], ...r.zones.map((z): [string,string] =>
        [z.name, z.minBpm + '–' + z.maxBpm + ' bpm'])] }
    }
    case 'pace-calculator': {
      const r = calcPace(num('distance') * 1000 / (metric ? 1 : MI_PER_KM), num('hours'), num('minutes'), num('seconds'))
      return r.ok ? { rows: [['Per mile', formatPace(r.paceSecPerMi)], ['Per kilometer', formatPace(r.paceSecPerKm)]] } : r
    }
    case 'weight-goal-calculator': {
      const ageVal = num('age')
      if (!Number.isInteger(ageVal) || ageVal < 20 || ageVal > 100) {
        return { message: 'Enter a valid whole-number age between 20 and 100.' }
      }
      const rawHeight = num('height')
      const heightCm  = rawHeight > 0 ? (metric ? rawHeight : Math.round(rawHeight * 2.54 * 10) / 10) : undefined
      const r = calcWeightGoalTimeline(kg('weight'), kg('goal'), kg('rate'), new Date(), heightCm)
      if (!r.ok) return r
      // Avoid rounding an exact number of imperial weeks up after conversion.
      const weeks = r.direction === 'maintain' ? 0 : Math.ceil(Math.abs(num('goal') - num('weight')) / num('rate') - 1e-9)
      return { rows: [['Estimated time', weeks + (weeks === 1 ? ' week' : ' weeks')]] }
    }
  }
}

const subscribe = () => () => {}
const client = () => true
const server = () => false

type MacroAdj = { calories: number; proteinG: number; carbG: number; fatG: number }

export function Calculator({ slug }: { slug: ToolSlug }) {
  // Prevent a native form post before the client-side handler is ready.
  const ready = useSyncExternalStore(subscribe, client, server)
  const [metric, setMetric] = useState(false)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [macroAdj, setMacroAdj] = useState<MacroAdj | null>(null)
  const energy = slug === 'tdee-calculator' || slug === 'bmr-calculator'
  const weight = slug === 'weight-goal-calculator'
  const pace = slug === 'pace-calculator'
  const unit = metric ? 'kg' : 'lb'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fd = new FormData(event.currentTarget)
    const result = calculate(slug, fd, metric)
    setAnswer(result)
    if (slug === 'macro-calculator' && 'rows' in result) {
      const cal = Number(fd.get('calories'))
      const goal = fd.get('goal') as MacroGoal
      const r = suggestMacros(cal, goal)
      setMacroAdj(r.ok ? { calories: cal, proteinG: r.targets.proteinG, carbG: r.targets.carbohydrateG, fatG: r.targets.fatG } : null)
    } else {
      setMacroAdj(null)
    }
  }

  return <form method="post" onSubmit={submit} onChange={() => { setAnswer(null); setMacroAdj(null) }}
    className="my-8 space-y-5 rounded-3xl border border-white/15 bg-zinc-900 p-5 text-sm text-zinc-200 sm:p-7">
    <noscript>Enable JavaScript to calculate on this device.</noscript>
    <fieldset disabled={!ready} className="min-w-0 space-y-5">
    {slug !== 'heart-rate-zones' && slug !== 'macro-calculator' &&
      <div className="flex rounded-xl bg-black/60 p-1" role="group" aria-label="Units">
        {['US', 'Metric'].map((name, i) => <button key={name} type="button" aria-pressed={metric === !!i}
          className="flex-1 rounded-lg py-2.5 font-semibold aria-pressed:bg-zinc-700 aria-pressed:text-white"
          onClick={() => { setMetric(!!i); setAnswer(null) }}>{name}</button>)}
      </div>}
    {(energy || slug === 'heart-rate-zones' || weight) &&
      <NumberField name="age" label={weight ? 'Age in years (20+)' : 'Age in years (18+)'} min={weight ? 20 : 18} max={100} />}
    {energy && <label className="block">Sex used in the formula
      <select className={field} name="sex" required defaultValue="">
        <option value="" disabled>Select one</option><option value="female">Female</option><option value="male">Male</option>
      </select>
    </label>}
    <div key={String(metric)} className="grid grid-cols-2 gap-4">
      {(energy || weight || slug === 'one-rep-max-calculator') &&
        <NumberField name="weight" label={(weight ? 'Current weight' : 'Weight') + ' (' + unit + ')'} max={metric ? 500 : 1102} step={0.1} />}
      {energy && (metric ? <NumberField name="cm" label="Height (cm)" max={300} step={0.1} /> :
        <div className="grid grid-cols-2 gap-2"><NumberField name="feet" label="Feet" max={9} />
          <NumberField name="inches" label="Inches" initial={0} min={0} max={11.9} step={0.1} /></div>)}
      {slug === 'one-rep-max-calculator' && <NumberField name="reps" label="Reps (1–12)" max={12} />}
      {weight && <>
        <NumberField name="goal" label={'Goal (' + unit + ')'} max={metric ? 500 : 1102} step={0.1} />
        <div className="col-span-2"><NumberField name="rate" label={'Weekly change (' + unit + ')'} min={0.05} max={metric ? 0.5 : 1} step={0.05} /></div>
        <div className="col-span-2">
          <NumberField name="height" label={metric ? 'Height (cm)' : 'Height (in)'} min={metric ? 50 : 20} max={metric ? 300 : 118} step={0.5} />
        </div>
      </>}
      {pace && <>
        <div className="col-span-2"><NumberField name="distance" label={metric ? 'Distance (km)' : 'Distance (miles)'} min={0.001} max={metric ? 1000 : 621} step={0.001} /></div>
        <div className="col-span-2 grid grid-cols-3 gap-3">{['Hours','Minutes','Seconds'].map(label =>
          <NumberField key={label} name={label.toLowerCase()} label={label} min={0} initial={0} max={label === 'Hours' ? 999 : 59} />)}</div>
      </>}
      {slug === 'macro-calculator' && <>
        <div className="col-span-2"><NumberField name="calories" label="Daily calories (kcal)" min={1200} max={10000} /></div>
        <label className="col-span-2">Example split (protein / carbs / fat)
          <select className={field} name="goal" defaultValue="maintenance">
            {Object.entries(MACRO_SPLITS).map(([key, s]) => <option key={key} value={key}>
              {key === 'maintenance' ? 'Balanced split' : key === 'weight_loss' ? 'Higher protein' : key === 'muscle_gain' ? 'Protein and carbs' : 'Higher carbs'} · {s.proteinPct}% / {s.carbPct}% / {s.fatPct}%
            </option>)}
          </select>
        </label>
      </>}
    </div>
    {slug === 'tdee-calculator' && <label className="block">Activity level
      <select name="activity" className={field} defaultValue="" required><option value="" disabled>Select your typical activity</option>
        {Object.entries(ACTIVITY_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>}
    {weight && (
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" required name="not_pregnant" className="mt-0.5 size-4 accent-emerald-500 shrink-0" />
        <span className="text-xs text-zinc-400 leading-relaxed">
          I confirm I am not currently pregnant or breastfeeding, and I am not under medical supervision for a weight-related condition.
        </span>
      </label>
    )}
    <button className="w-full rounded-xl bg-emerald-400 py-3 text-base font-bold text-black hover:bg-emerald-300" type="submit">Calculate</button>
    </fieldset>
    <div aria-live="polite">
      {answer && ('message' in answer ? <p className="text-amber-200">{answer.message}</p> :
        <dl className="space-y-3">{(!macroAdj ? answer.rows : (['proteinG', 'carbG', 'fatG'] as const).map((key, i): [string, string] => {
          const kcal = macroAdj[key] * (key === 'fatG' ? KCAL_PER_FAT : KCAL_PER_PROTEIN)
          const total = macroCalorieContributions(macroAdj.proteinG, macroAdj.carbG, macroAdj.fatG).totalKcal
          return [['Protein', 'Carbohydrates', 'Fat'][i], `${macroAdj[key]} g (${Math.round(kcal / total * 100)}%)`]
        })).map(([name, value]) => <div key={name} className="flex flex-wrap items-baseline justify-between gap-2">
          <dt>{name}</dt><dd className="text-xl font-bold tabular-nums text-emerald-400">{value}</dd>
        </div>)}</dl>)}
      {macroAdj && (() => {
        const contr = macroCalorieContributions(macroAdj.proteinG, macroAdj.carbG, macroAdj.fatG)
        const rows: { field: 'protein' | 'carb' | 'fat'; label: string; kcalPerG: number; color: string }[] = [
          { field: 'protein', label: 'Protein',       kcalPerG: KCAL_PER_PROTEIN, color: '#3b82f6' },
          { field: 'carb',    label: 'Carbohydrates', kcalPerG: KCAL_PER_CARB,    color: '#10b981' },
          { field: 'fat',     label: 'Fat',           kcalPerG: KCAL_PER_FAT,     color: '#f59e0b' },
        ]
        return (
          <div className="mt-4 border-t border-white/15 pt-4 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Adjust macros</p>
            {rows.map(({ field, label, kcalPerG, color }) => {
              const grams = field === 'protein' ? macroAdj.proteinG : field === 'carb' ? macroAdj.carbG : macroAdj.fatG
              const kcal  = Math.round(grams * kcalPerG)
              const pct   = contr.totalKcal > 0 ? Math.round(kcal / contr.totalKcal * 100) : 0
              const maxG  = Math.max(grams, Math.floor(macroAdj.calories / kcalPerG))
              return (
                <div key={field} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span>{label}</span>
                    <span className="tabular-nums font-bold text-emerald-400">
                      {grams}g <span className="font-normal text-zinc-400 text-xs">({pct}% · {kcal} kcal)</span>
                    </span>
                  </div>
                  <input type="range" min={1} max={maxG} value={grams}
                    onChange={e => {
                      e.stopPropagation()
                      const grams = Number(e.target.value)
                      setMacroAdj(prev => prev && { ...prev, ...adjustPublicMacros(prev.calories, prev, field, grams) })
                    }}
                    style={{ accentColor: color }}
                    className="w-full h-1.5 cursor-pointer"
                  />
                </div>
              )
            })}
            <div className="flex items-center justify-between pt-1 text-sm">
              <span className="text-zinc-400">Total</span>
              <span className="font-black tabular-nums text-emerald-400">{contr.totalKcal.toLocaleString()} kcal</span>
            </div>
          </div>
        )
      })()}
    </div>
    <p className="text-center text-xs text-zinc-400">
      {slug === 'macro-calculator'
        ? 'Mathematical breakdown of a calorie amount you supply, not a personalized diet or recommended intake.'
        : slug === 'weight-goal-calculator'
          ? 'Illustrative projection for adults. Not appropriate during pregnancy or breastfeeding. Not medical advice.'
          : 'Estimates for adults. No account required.'}
    </p>
  </form>
}
