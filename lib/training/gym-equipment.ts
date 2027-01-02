// Shared, conservative aliases for equipment stored by our legacy library and
// YMove. Keep specific cardio machines, bars and accessories separate.
export function gymEquipmentKey(value: string): string {
  const key = value.trim().toLowerCase().replace(/[-_]/g, ' ').replace(/\s+/g, ' ')
  const aliases: Record<string, string> = {
    bodyweight: 'body weight', machine: 'leverage machine',
    'resistance band': 'band', 'mini band': 'band',
    'weighted vest': 'weighted', bosu: 'bosu ball',
    'foam roller': 'roller', 'ab wheel': 'wheel roller',
    'olympic barbell': 'barbell',
    ladder: 'agility ladder', 'speed ladder': 'agility ladder',
    cone: 'cones', 'agility cones': 'cones',
  }
  return aliases[key] ?? key
}

export function gymAllowsEquipment(equipment: string, selected: readonly string[] | null): boolean {
  const key = gymEquipmentKey(equipment)
  if (!key || key === 'unknown') return false
  if (selected === null) return true
  return key === 'body weight' || selected.some(item => gymEquipmentKey(item) === key)
}

// SQL values for a catalog search. Profile strings are never concatenated into SQL.
export function ymoveEquipmentForGym(selected: readonly string[]): string[] {
  const keys = new Set(['body weight', ...selected.map(gymEquipmentKey)])
  const known = ['bodyweight', 'body weight', 'machine', 'band', 'mini band',
    'resistance band', 'weighted vest', 'bosu', 'foam roller', 'ab wheel',
    'olympic barbell', 'push-up handles', ...selected]
  return [...new Set([...keys, ...known.filter(value => keys.has(gymEquipmentKey(value)))])]
}

// Additional types present in the existing YMove catalog. Legacy equipment
// remains valid, so existing saved profiles do not need a migration.
export const EXTRA_GYM_EQUIPMENT = [
  'mat', 'plate', 'chair', 'wall', 'box', 'rings', 'bench', 'treadmill',
  'landmine', 'dip bar', 'pull up bar', 'rowing machine', 'suspension trainer',
  'air bike', 'push up handles', 'battle rope', 'block', 'towel', 'ab wheel',
  'agility ladder', 'cones', 'jump rope',
] as const
