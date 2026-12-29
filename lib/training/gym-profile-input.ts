import { z } from 'zod'
import { getDistinctEquipment } from '@/lib/exercises'
import { EXTRA_GYM_EQUIPMENT } from './gym-equipment'

const weight = z.number().finite().min(0).max(100000)
const item = z.object({
  equipment: z.string().min(1).max(100),
  availableWeights: z.object({
    unit: z.enum(['lbs', 'kg']), type: z.enum(['fixed', 'range']),
    values: z.array(weight).max(200).optional(),
    min: weight.optional(), max: weight.optional(), increment: weight.optional(),
  }).nullable().optional(),
})
const options = z.object({
  name: z.string().trim().min(1).max(100),
  equipment: z.array(z.string().min(1).max(100)).max(100).optional(),
  equipmentItems: z.array(item).max(100).optional(),
  isActive: z.boolean().optional(),
})
export type EquipmentItemInput = z.infer<typeof item>
export const createGymSchema = options
export const patchGymSchema = options.partial()
export function parseGymItems(body: z.infer<typeof patchGymSchema>): EquipmentItemInput[] | undefined | null {
  const items = body.equipmentItems ?? body.equipment?.map(equipment => ({ equipment }))
  if (!items) return undefined
  const validEquipment = new Set<string>([...getDistinctEquipment().map(e => e.value), ...EXTRA_GYM_EQUIPMENT])
  if (items.some(i => !validEquipment.has(i.equipment)) || new Set(items.map(i => i.equipment)).size !== items.length) return null
  return items
}
