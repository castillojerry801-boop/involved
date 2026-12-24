import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { StoreDownloads } from '@/components/marketing/StoreDownloads'

const state = vi.hoisted(() => ({ platform: 'web', server: false }))
vi.mock('@/lib/native/platform', () => ({ getNativePlatform: () => state.platform }))
vi.mock('react', async importActual => ({
  ...await importActual<typeof import('react')>(),
  useSyncExternalStore: (_subscribe: unknown, client: () => boolean, server: () => boolean) =>
    state.server ? server() : client(),
}))

describe.each([false, true])('Store downloads footer=%s', footer => {
  it.each(['ios', 'android', 'web', 'server'])('renders correct links for %s', platform => {
    state.server = platform === 'server'
    state.platform = state.server ? 'web' : platform
    const html = renderToStaticMarkup(<StoreDownloads footer={footer} />)
    if (platform !== 'web') {
      expect(html).toBe('')
      return
    }
    expect(html).toContain('href="https://apps.apple.com/us/app/involved-fit/id6816283029"')
    expect(html).toContain('href="https://play.google.com/store/apps/details?id=com.involved.app"')
    expect(html).toContain(footer ? 'App Store' : 'alt="Download on the App Store"')
    expect(html).toContain(footer ? 'Google Play' : 'alt="Get it on Google Play"')
  })
})
