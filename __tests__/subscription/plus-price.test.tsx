import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import PlusPage from '@/app/(app)/plus/page'

const state = vi.hoisted(() => ({ plan: 'annual', native: true, loaded: true }))
vi.mock('next/navigation', () => ({ useRouter: () => ({}) }))
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => state.native ? 'ios' : 'web', isNativePlatform: () => state.native },
}))
vi.mock('@/lib/revenuecat/purchases', () => ({
  getPackageForPlan: (_: unknown, plan: string) => ({
    product: { priceString: plan === 'annual' ? '59,99 €' : '8,99 €' },
  }),
}))
// Supply the selected plan and loaded store offering without running purchase effects.
vi.mock('react', async importOriginal => {
  const react = await importOriginal<typeof import('react')>()
  let index = 0
  return { ...react, useState(initial: unknown) {
    if (initial === 'annual') index = 0
    const slot = index++
    return react.useState(slot === 0 ? state.plan : slot === 2 && state.loaded ? {} : initial)
  } }
})

describe('Involved Plus billing disclosure', () => {
  it.each([['annual', '59,99 € / year'], ['monthly', '8,99 € / month']])('shows the localized %s bill on the card and button', (plan, bill) => {
    Object.assign(state, { native: true, plan, loaded: true })
    const html = renderToStaticMarkup(<PlusPage />)
    expect(html).toContain('>' + bill + '</p>')
    expect(html).toContain('Subscribe — ' + bill)
    expect(html).not.toContain('$4.17')
    expect(html).toContain('Restore Plus subscription')
    expect(html).toContain('href="/terms"')
    expect(html).toContain('href="/privacy"')
  })
  it('does not show a fallback US Plus price while the store loads', () => {
    Object.assign(state, { native: true, plan: 'annual', loaded: false })
    const html = renderToStaticMarkup(<PlusPage />)
    expect(html).toContain('Loading price')
    expect(html).not.toContain('$49.99 / year')
  })
  it('shows the full annual bill on web', () => {
    Object.assign(state, { native: false, plan: 'annual', loaded: false })
    expect(renderToStaticMarkup(<PlusPage />)).toContain('$49.99 / year')
  })
})
