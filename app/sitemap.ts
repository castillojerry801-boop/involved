import { tools } from '@/lib/calculators/public-tools'
import type { MetadataRoute } from 'next'

const BASE = 'https://www.involvedfit.com'

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    ...tools.map(({ slug }) => ({ url: BASE + '/tools/' + slug })),
    {
      url: BASE,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 1,
    },
    {
      url: `${BASE}/support`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${BASE}/privacy`,
      lastModified: new Date(),
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${BASE}/terms`,
      lastModified: new Date(),
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${BASE}/delete-account`,
      lastModified: new Date(),
      changeFrequency: 'yearly',
      priority: 0.2,
    },
  ]
}
