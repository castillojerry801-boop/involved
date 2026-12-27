import type { ExternalFoodResult } from './providers/types'
import { normBarcodeForDedup, normDedup, scoreResult } from './search-utils'
import { hasKnownMeasure, isBulkPortion, isHouseholdPortion, needsPreparationLabel, preparationOf, wantsBulkPortion } from './diary-portions'

type DiaryResult = ExternalFoodResult & { source: 'library' | 'external'; secondaryPortion?: boolean }

/** Diary search only: prefer everyday servings before deduplication, including
 * when a previously logged package-sized result is in the community cache. */
export function rankDiaryResults(cached: DiaryResult[], external: DiaryResult[], query: string): DiaryResult[] {
  const bulkRequested = wantsBulkPortion(query) || /^\d{8,14}$/.test(query)
  const requestedPrep = preparationOf(query)
  const prepSensitive = needsPreparationLabel(query)
  const estimatedFatSecret = new Map(external.filter(r => r.provider === 'fatsecret' && r.servingSizeIsEstimated)
    .map(r => [r.externalId, r.householdServingText?.trim().toLowerCase()]))
  const scored = [...cached, ...external].map(record => {
    // Older library rows may contain a non-branded USDA household label that
    // actually refers to something other than the stored 100g nutrient basis.
    const unbrandedUsda = record.provider === 'usda_fooddata'
      && (record.fdcDataType ? record.fdcDataType !== 'Branded' : !record.brand)
      && !record.householdUnit && !record.unitsPerServing
      && record.servingSize === 100 && record.servingUnit.toLowerCase() === 'g'
    // Legacy cached FatSecret rows did not store the estimated-weight flag.
    // If the live search identifies the same serving as weight-unknown, don't
    // trust a cached placeholder of 100g; resolve the portion again on tap.
    const stalePlaceholder = record.source === 'library' && record.provider === 'fatsecret'
      && record.servingSize === 100 && record.servingUnit.toLowerCase() === 'g'
      && estimatedFatSecret.has(record.externalId)
      && estimatedFatSecret.get(record.externalId) === record.householdServingText?.trim().toLowerCase()
    const r = unbrandedUsda ? { ...record, householdServingText: undefined }
      : stalePlaceholder ? { ...record, servingSizeIsEstimated: true } : record
    const prep = preparationOf(r.name, r.householdServingText)
    const bulk = isBulkPortion(r)
    // Search stubs with placeholder weights should never be presented as
    // verified typical portions. They remain available to open and resolve.
    const unverified = r.provider !== 'nih_dsld' && (r.servingSizeIsEstimated || (r.provider === 'fatsecret' && !hasKnownMeasure(r)))
    const secondaryPortion = !bulkRequested && (bulk || !!unverified)
    const prepBonus = requestedPrep
      ? prep === requestedPrep ? 45 : prep ? -45 : 0
      : prepSensitive ? prep === 'cooked' ? 40 : prep === 'uncooked' ? -8 : 0 : 0
    const score = scoreResult(r, query) + prepBonus
      + (isHouseholdPortion(r) && !bulk && !unverified ? 20 : 0)
      + (r.source === 'library' ? 12 : 0)
      + (r.servingSizeIsEstimated ? -12 : 0)
      + (bulkRequested && bulk ? 35 : 0)
    return { r: { ...r, secondaryPortion }, score }
  }).sort((a, b) => Number(a.r.secondaryPortion) - Number(b.r.secondaryPortion) || b.score - a.score)

  // IDs and equivalent barcodes identify the same food. Retain separately named
  // cooked and dry foods (and explicit prep variants without an exact ID match).
  const ids = new Set<string>()
  const barcodes = new Set<string>()
  const names = new Set<string>()
  return scored.flatMap(({ r }) => {
    const id = `${r.provider}:${r.externalId}`
    const barcode = r.barcode ? normBarcodeForDedup(r.barcode) : undefined
    const prep = preparationOf(r.name, r.householdServingText) ?? ''
    const name = `${normDedup(r.name)}|${normDedup(r.brand ?? '')}|${prep}`
    if (ids.has(id) || (barcode && barcodes.has(barcode)) || names.has(name)) return []
    ids.add(id)
    if (barcode) barcodes.add(barcode)
    names.add(name)
    return [r]
  })
}
