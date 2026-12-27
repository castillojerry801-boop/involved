import type { createClient } from '@/lib/supabase/client'

type MfaApi = ReturnType<typeof createClient>['auth']['mfa']
export type AuthenticatorFactor = {
  id: string
  friendly_name?: string
  factor_type: string
  status: string
  created_at: string
}

export function verifiedAuthenticators(factors: readonly AuthenticatorFactor[]) {
  return factors.filter(f => f.factor_type === 'totp' && f.status === 'verified')
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
}

export function authenticatorLabel(factor: AuthenticatorFactor) {
  return factor.friendly_name?.trim() || 'Authenticator added ' + factor.created_at.slice(0, 10)
}

/** A verified session and a working existing authenticator are required for
 * secondary enrollment. Supabase Auth also enforces factor ownership. */
export async function readAuthenticatorState(mfa: MfaApi) {
  const assurance = await mfa.getAuthenticatorAssuranceLevel()
  if (assurance.error || assurance.data?.currentLevel !== 'aal2') throw new Error('Admin verification required.')
  const result = await mfa.listFactors()
  if (result.error || !result.data) throw new Error('Could not load authenticators.')
  const verified = verifiedAuthenticators(result.data.all)
  if (!verified.length) throw new Error('An existing verified authenticator is required.')
  const pending = result.data.all.filter(f => f.factor_type === 'totp' && f.status === 'unverified')
  return { verified, pending }
}

export async function enrollAdditionalAuthenticator(mfa: MfaApi, name: string) {
  const label = name.trim()
  if (!label || label.length > 60) throw new Error('Choose a name up to 60 characters.')
  const { verified, pending } = await readAuthenticatorState(mfa)
  if ([...verified, ...pending].some(f => f.friendly_name?.trim().toLowerCase() === label.toLowerCase())) {
    throw new Error('Choose a different authenticator name, or discard the unfinished setup.')
  }
  const result = await mfa.enroll({ factorType: 'totp', issuer: 'Involved Fit', friendlyName: label })
  if (result.error || !result.data) throw new Error('Could not start setup. Try refreshing or choose a different name.')
  return { id: result.data.id, qr: result.data.totp.qr_code, secret: result.data.totp.secret }
}

export async function verifyAdditionalAuthenticator(mfa: MfaApi, id: string, code: string) {
  if (!/^\d{6}$/.test(code)) throw new Error('Enter the six-digit code.')
  const { pending } = await readAuthenticatorState(mfa)
  if (!pending.some(f => f.id === id)) throw new Error('This setup is no longer pending. Refresh to check your authenticators.')
  const result = await mfa.challengeAndVerify({ factorId: id, code })
  if (result.error) throw new Error('Verification failed. Enter a fresh code from the new authenticator.')
}

/** Discard only unfinished setup. Existing verified factors stay active. */
export async function discardPendingAuthenticator(mfa: MfaApi, id: string) {
  const { pending } = await readAuthenticatorState(mfa)
  if (!pending.some(f => f.id === id)) throw new Error('Only an unfinished setup can be discarded.')
  const result = await mfa.unenroll({ factorId: id })
  if (result.error) throw new Error('Could not discard setup. Try refreshing.')
}
