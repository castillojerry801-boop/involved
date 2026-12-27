import { describe, expect, it, vi } from 'vitest'
import {
  authenticatorLabel, verifiedAuthenticators, enrollAdditionalAuthenticator,
  verifyAdditionalAuthenticator, discardPendingAuthenticator,
} from '@/lib/admin/authenticator'

const existing = { id:'old', factor_type:'totp', status:'verified', created_at:'2026-12-01T00:00:00Z' }
const replacement = { id:'new', factor_type:'totp', status:'verified', friendly_name:'Apple Passwords', created_at:'2026-12-27T00:00:00Z' }
const pending = { id:'pending', factor_type:'totp', status:'unverified', friendly_name:'Unfinished', created_at:'2026-12-28T00:00:00Z' }
function mockMfa(factors: unknown[] = [existing,pending], level = 'aal2') {
  const mfa = {
    getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({ data:{currentLevel:level},error:null }),
    listFactors: vi.fn().mockResolvedValue({data:{all:factors},error:null}),
    enroll: vi.fn().mockResolvedValue({data:{id:'new',totp:{qr_code:'test-qr',secret:'test-key'}},error:null}),
    challengeAndVerify: vi.fn().mockResolvedValue({data:{},error:null}),
    unenroll: vi.fn().mockResolvedValue({data:{},error:null}),
  }
  return mfa
}
describe('additional admin authenticator',()=>{
  it('defaults to newest verified TOTP while retaining older choices, excluding pending and non-TOTP',()=>{
    expect(verifiedAuthenticators([existing,pending,{...replacement,id:'phone',factor_type:'phone'},replacement]).map(f=>f.id)).toEqual(['new','old'])
    expect(authenticatorLabel(existing)).toBe('Authenticator added 2026-12-01')
    expect(authenticatorLabel(replacement)).toBe('Apple Passwords')
  })
  it('blocks secondary enrollment from aal1 or when no verified TOTP exists',async()=>{
    for(const mfa of [mockMfa([existing],'aal1'),mockMfa([pending])]){
      await expect(enrollAdditionalAuthenticator(mfa as never,'Apple Passwords')).rejects.toThrow()
      expect(mfa.enroll).not.toHaveBeenCalled()
      expect(mfa.unenroll).not.toHaveBeenCalled()
    }
  })
  it('enrolls a separate named factor without removing the working one',async()=>{
    const mfa=mockMfa()
    expect(await enrollAdditionalAuthenticator(mfa as never,' Apple Passwords ')).toEqual({id:'new',qr:'test-qr',secret:'test-key'})
    expect(mfa.enroll).toHaveBeenCalledExactlyOnceWith({factorType:'totp',issuer:'Involved Fit',friendlyName:'Apple Passwords'})
    expect(mfa.unenroll).not.toHaveBeenCalled()
  })
  it('does not silently reuse an existing name',async()=>{
    const mfa=mockMfa([existing,replacement,pending])
    await expect(enrollAdditionalAuthenticator(mfa as never,'apple passwords')).rejects.toThrow()
    expect(mfa.enroll).not.toHaveBeenCalled()
  })
  it('verifies the new pending factor only with a fresh six-digit code',async()=>{
    const mfa=mockMfa()
    await expect(verifyAdditionalAuthenticator(mfa as never,'old','123456')).rejects.toThrow()
    await expect(verifyAdditionalAuthenticator(mfa as never,'pending','12345')).rejects.toThrow()
    expect(mfa.challengeAndVerify).not.toHaveBeenCalled()
    await verifyAdditionalAuthenticator(mfa as never,'pending','123456')
    expect(mfa.challengeAndVerify).toHaveBeenCalledExactlyOnceWith({factorId:'pending',code:'123456'})
    expect(mfa.unenroll).not.toHaveBeenCalled()
  })
  it('discards unfinished factors without permitting verified factor removal',async()=>{
    const mfa=mockMfa()
    await expect(discardPendingAuthenticator(mfa as never,'old')).rejects.toThrow()
    expect(mfa.unenroll).not.toHaveBeenCalled()
    await discardPendingAuthenticator(mfa as never,'pending')
    expect(mfa.unenroll).toHaveBeenCalledExactlyOnceWith({factorId:'pending'})
  })
  it('fails closed if assurance or list checks fail',async()=>{
    const mfa=mockMfa()
    mfa.getAuthenticatorAssuranceLevel.mockResolvedValueOnce({error:new Error('unavailable')})
    await expect(verifyAdditionalAuthenticator(mfa as never,'pending','123456')).rejects.toThrow()
    mfa.listFactors.mockResolvedValueOnce({error:new Error('unavailable')})
    await expect(discardPendingAuthenticator(mfa as never,'pending')).rejects.toThrow()
    expect(mfa.challengeAndVerify).not.toHaveBeenCalled()
    expect(mfa.unenroll).not.toHaveBeenCalled()
  })
})
