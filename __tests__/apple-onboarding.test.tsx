import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import OnboardingPage from '@/app/(onboarding)/onboarding/page'
import { createClient } from '@/lib/supabase/server'

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({}), redirect: vi.fn() }))

it.each(['apple', 'email', 'google'])('shows the correct first step for %s', async provider => {
  const user = { app_metadata: { provider } }
  vi.mocked(createClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user } }) } } as unknown as Awaited<ReturnType<typeof createClient>>)
  const html = renderToStaticMarkup(await OnboardingPage())
  if (provider === 'apple') {
    expect(html).toContain('Step 1 of 4')
    expect(html).toContain('Where are you right now?')
    expect(html).not.toContain('Your name')
    expect(html).not.toContain('type="email"')
  } else {
    expect(html).toContain('Step 1 of 5')
    expect(html).toContain('Your name')
  }
})
