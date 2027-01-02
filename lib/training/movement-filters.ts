/** A common order for library and workout/trainer pickers. Keep the underlying
 * IDs stable; the old sports-performance taxonomy is still valid for clients. */
export const MOVEMENT_FILTERS = [
  { id: 'fam_arms', label: 'Arms' },
  { id: 'fam_shoulders', label: 'Shoulders' },
  { id: 'fam_chest_press', label: 'Chest Press' },
  { id: 'fam_row', label: 'Row' },
  { id: 'fam_pulldown_pullup', label: 'Pull-up / Pulldown' },
  { id: 'fam_overhead_press', label: 'Overhead Press' },
  { id: 'fam_legs', label: 'Legs' },
  { id: 'fam_squat', label: 'Squat' },
  { id: 'fam_hip_hinge', label: 'Hip Hinge' },
  { id: 'fam_lunge', label: 'Lunge' },
  { id: 'fam_core', label: 'Core' },
  { id: 'fam_cardio', label: 'Cardio' },
  { id: 'fam_running', label: 'Running & Walking' },
  { id: 'fam_plyometrics', label: 'Plyometrics' },
  { id: 'fam_agility', label: 'Agility' },
] as const

export const EXTRA_PICKER_MOVEMENT_FILTERS = [
  { id: 'fam_chest', label: 'Chest' },
  { id: 'fam_back', label: 'Back' },
  { id: 'fam_leg_accessories', label: 'Leg Accessories' },
  { id: 'fam_mobility', label: 'Mobility' },
  { id: 'fam_power', label: 'Power' },
  { id: 'fam_carries', label: 'Carries' },
  { id: 'fam_neck', label: 'Neck' },
] as const
