import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

// Mirrors WorkoutActivityAttributes.ContentState.
// Key invariant: ALL action fields (workoutExerciseId, currentSetId, actualReps…)
// ALWAYS describe the PENDING next set, regardless of isResting.
export interface LiveActivityState {
  workoutId: string
  workoutTitle: string

  // Display (always refers to the pending/next set)
  exerciseName: string
  setNumber: number
  totalSets: number
  /** Target prescription shown as context: "8–12 reps · 60 kg" */
  prescribedDisplay: string
  /** Explicit log line: "10 × 60 kg", "30 s", "8 reps". Empty when hasSpecificTarget = false. */
  logDescription: string

  // Intent parameters (pending/next set)
  workoutExerciseId: string
  currentSetId: string        // empty → show "Open App" button
  hasSpecificTarget: boolean  // false for rep ranges or missing values → show "Open App"
  actualReps: number
  actualWeightKg: number
  actualDurationSeconds: number
  restSeconds: number

  // Rest timer
  restEndsAt?: number         // ms since epoch
  isResting: boolean
  isFinished: boolean
}

interface WorkoutLiveActivityPlugin {
  addListener(eventName: 'workoutSetCompleted', listener: (event: { workoutId: string }) => void): Promise<PluginListenerHandle>
  isSupported(): Promise<{ supported: boolean }>
  storeToken(opts: { token: string; weightUnit: 'kg' | 'lbs' }): Promise<void>
  getRestState(): Promise<{ workoutId?: string; restEndsAt?: number }>
  startActivity(opts: LiveActivityState): Promise<{ activityId: string }>
  updateActivity(opts: LiveActivityState): Promise<void>
  updateRest(opts: { workoutId: string; restEndsAt?: number }): Promise<void>
  endActivity(opts: Partial<LiveActivityState> & { workoutId: string }): Promise<void>
}

const WorkoutLiveActivity = registerPlugin<WorkoutLiveActivityPlugin>('WorkoutLiveActivity', {
  web: () => ({
    addListener:   async () => ({ remove: async () => {} }),
    isSupported:   async () => ({ supported: false }),
    storeToken:    async () => {},
    getRestState:  async () => ({}),
    startActivity: async () => ({ activityId: '' }),
    updateActivity: async () => {},
    updateRest:    async () => {},
    endActivity:   async () => {},
  }),
})

export function isLiveActivityCapable(): boolean {
  return Capacitor.getPlatform() === 'ios'
}

export async function isLiveActivityEnabled(): Promise<boolean> {
  if (!isLiveActivityCapable()) return false
  try {
    const { supported } = await WorkoutLiveActivity.isSupported()
    return supported
  } catch {
    return false
  }
}

export async function storeLiveActivityToken(token: string): Promise<void> {
  if (!isLiveActivityCapable()) return
  try {
    const weightUnit = localStorage.getItem('weight_unit') === 'kg' ? 'kg' : 'lbs'
    await WorkoutLiveActivity.storeToken({ token, weightUnit })
  } catch {}
}

export async function getLiveActivityRestState(): Promise<{ workoutId?: string; restEndsAt?: number }> {
  if (!isLiveActivityCapable()) return {}
  try {
    return await WorkoutLiveActivity.getRestState()
  } catch {
    return {}
  }
}

export async function onLiveActivitySetCompleted(workoutId: string, refresh: () => void): Promise<() => void> {
  try {
    const listener = await WorkoutLiveActivity.addListener('workoutSetCompleted', event => {
      if (event.workoutId === workoutId) refresh()
    })
    return () => { void listener.remove().catch(() => {}) }
  } catch {
    return () => {}
  }
}

export async function startLiveActivity(state: LiveActivityState): Promise<string> {
  try {
    const { activityId } = await WorkoutLiveActivity.startActivity(state)
    return activityId
  } catch {
    return ''
  }
}

export async function updateLiveActivity(state: LiveActivityState): Promise<void> {
  try {
    await WorkoutLiveActivity.updateActivity(state)
  } catch {}
}

export async function updateLiveActivityRest(workoutId: string, restEndsAt?: number): Promise<void> {
  if (!isLiveActivityCapable()) return
  try {
    await WorkoutLiveActivity.updateRest({ workoutId, restEndsAt })
  } catch {}
}

export async function endLiveActivity(workoutId: string, finalState?: Partial<LiveActivityState>): Promise<void> {
  try {
    await WorkoutLiveActivity.endActivity({ workoutId, ...finalState })
  } catch {}
}
