import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { InvolvedLogo } from '@/components/logo'
import { StoreDownloads } from '@/components/marketing/StoreDownloads'
import { ToolLinks } from '@/components/marketing/ToolLinks'
import { tools } from '@/lib/calculators/public-tools'
import { Calculator } from './calculator'

export const dynamicParams = false
export const generateStaticParams = () => tools.map(({ slug }) => ({ slug }))
type Props = { params: Promise<{ slug: string }> }

async function findTool({ params }: Props) {
  const { slug } = await params
  return tools.find(tool => tool.slug === slug) ?? notFound()
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { slug, name, intro } = await findTool(props)
  const title = 'Free ' + name
  const description = intro + ' Try it free with Involved. No sign-up required.'
  const url = '/tools/' + slug
  return { title, description, alternates: { canonical: url }, openGraph: { title, description, url, siteName: 'Involved' } }
}

export default async function ToolPage(props: Props) {
  const tool = await findTool(props)
  return <main className="relative min-h-screen bg-black/80 text-white">
    <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5">
      <Link href="/" aria-label="Involved home"><InvolvedLogo size="sm" variant="wordmark" /></Link>
      <Link href="/login" className="text-sm hover:underline">Sign in</Link>
    </header>
    <div className="mx-auto max-w-2xl px-5 py-10">
      <Link href="#calculators" className="text-sm font-medium text-emerald-400">Browse free calculators ↓</Link>
      <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">{tool.name}</h1>
      <p className="mt-3 text-lg text-zinc-300">{tool.intro}</p>
      <Calculator key={tool.slug} slug={tool.slug} />
      <h2 className="text-xl font-semibold">How it works</h2>
      <p className="mt-2 leading-relaxed text-zinc-300">{tool.note}</p>
      <section className="mt-9 border-t border-white/15 pt-8 text-center">
        <h2 className="text-2xl font-bold">Track your progress with Involved</h2>
        <p className="my-3 text-zinc-300">Log workouts and meals, then see how your habits change over time.</p>
        <Link href="/signup" className="inline-block py-2 font-semibold text-emerald-400 hover:underline">Create a free account →</Link>
        <StoreDownloads />
      </section>
    </div>
    <ToolLinks current={tool.slug} />
  </main>
}
