import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ToolLinks } from '@/components/marketing/ToolLinks'
import { tools } from '@/lib/calculators/public-tools'
import { Calculator } from '@/app/(marketing)/tools/[slug]/calculator'
import { generateMetadata, generateStaticParams } from '@/app/(marketing)/tools/[slug]/page'
import sitemap from '@/app/sitemap'
import robots from '@/app/robots'

it('links all seven public tools from marketing and keeps private routes separate', () => {
  const html = renderToStaticMarkup(<ToolLinks />)
  expect(new Set(tools.map(t => t.slug)).size).toBe(7)
  expect(generateStaticParams()).toEqual(tools.map(({ slug }) => ({ slug })))
  expect(html).not.toContain('href="/calculators')
  expect(JSON.stringify(robots().rules)).toContain('/calculators/')
  expect(JSON.stringify(robots().rules)).not.toContain('/tools')
  for (const { slug } of tools) {
    expect(html).toContain('href="/tools/' + slug + '"')
    expect(sitemap().filter(entry => entry.url === 'https://www.involvedfit.com/tools/' + slug)).toHaveLength(1)
  }
})

it.each(tools)('renders the $name form and metadata without a session', async ({ slug, name }) => {
  const metadata = await generateMetadata({ params: Promise.resolve({ slug }) })
  expect(metadata.title).toContain(name)
  expect(metadata.alternates?.canonical).toBe('/tools/' + slug)
  const html = renderToStaticMarkup(<Calculator slug={slug} />)
  expect(html).toContain('type="submit"')
  expect(html).toContain('required')
  expect(html).not.toContain('/api/')
})
