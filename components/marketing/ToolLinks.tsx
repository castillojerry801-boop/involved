import Link from 'next/link'
import { ArrowUpRight, Flame, PieChart, Battery, Dumbbell, HeartPulse, Timer, Target } from 'lucide-react'
import { tools, type ToolSlug } from '@/lib/calculators/public-tools'

const icons = [Flame, PieChart, Battery, Dumbbell, HeartPulse, Timer, Target]

export function ToolLinks({ current }: { current?: ToolSlug }) {
  return <section id="calculators" className="scroll-mt-16 bg-zinc-950 px-5 py-14 text-white">
    <div className="mx-auto max-w-5xl">
      <h2 className="text-3xl font-bold tracking-tight">{current ? 'More fitness calculators' : 'Free fitness calculators'}</h2>
      {!current && <p className="mt-2 text-zinc-400">Get your numbers without creating an account.</p>}
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {tools.map(({ name, slug, intro }, index) => {
          if (current === slug) return null
          const Icon = icons[index]
          return <Link key={slug} href={'/tools/' + slug} className="group rounded-2xl border border-white/10 bg-zinc-900 p-5 transition hover:border-emerald-400 focus-visible:outline-emerald-400">
            <div className="flex items-center gap-3">
              <Icon aria-hidden className="size-5 shrink-0 text-emerald-400" />
              <h3 className="font-semibold">{name}</h3>
              <ArrowUpRight aria-hidden className="ml-auto size-4 shrink-0 text-zinc-400 group-hover:text-emerald-400" />
            </div>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">{intro}</p>
          </Link>
        })}
      </div>
    </div>
  </section>
}
