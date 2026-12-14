import { expect, it } from 'vitest'
import { privateTrainerText, restoreClientLabels } from '@/lib/v/trainer-privacy'

it('keeps roster identifiers and email out of model input and restores labels locally', () => {
  const ctx = { trainerId: 'trainer-id', clients: [{
    clientId: 'customer-id', displayName: 'A. Sample', joinedAt: new Date(),
    recentPRs: [], workoutsThisWeek: 1, missedScheduled: 2,
  }] }
  const text = privateTrainerText('A. Sample customer-id trainer-id me@example.com leg day', ctx)
  expect(text).toBe('[Client 1] [Client 1] [Trainer] [email] leg day')
  expect(restoreClientLabels('[Client 1] missed two sessions', ctx)).toBe('A. Sample missed two sessions')
})
