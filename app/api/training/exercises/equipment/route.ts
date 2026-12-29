import { getDistinctEquipment } from '@/lib/exercises'
import { EXTRA_GYM_EQUIPMENT } from '@/lib/training/gym-equipment'

export const dynamic = 'force-static'

export async function GET() {
  const legacy = getDistinctEquipment()
  const existing = new Set(legacy.map(option => option.value))
  const equipment = [...legacy, ...EXTRA_GYM_EQUIPMENT.filter(value => !existing.has(value)).map(value => ({ value, count: 0 }))]
  return Response.json({ equipment })
}
