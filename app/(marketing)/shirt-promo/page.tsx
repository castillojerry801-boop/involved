import type { Metadata } from 'next'
import Link from 'next/link'
import { InvolvedLogo } from '@/components/logo'
import { StoreDownloads } from '@/components/marketing/StoreDownloads'
import ClaimForm from './ClaimForm'

export const metadata: Metadata = {
  title: 'Claim Your Involved T-Shirt — Involved',
  description: 'Limited-time offer for qualifying new Involved+ subscribers.',
  robots: { index: false, follow: true },
}

export default function ShirtPromoPage() {
  return (
    <main className="mx-auto min-h-screen max-w-2xl px-5 py-8 md:py-14">
      <Link href="/" className="mb-7 inline-flex"><InvolvedLogo size="sm" variant="wordmark" /></Link>
      <section className="rounded-3xl border border-emerald-500/30 bg-zinc-950 p-6 text-white md:p-9">
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-400">Involved+ shirt offer</p>
        <h1 className="mt-3 text-3xl font-black tracking-tight md:text-4xl">Claim your FREE Involved T-shirt</h1>
        <p className="mt-4 leading-relaxed text-zinc-300">Already subscribed during the promotion? Sign in with the same account you use in the app to check your eligibility and claim your shirt.</p>
        <ClaimForm />
        <div className="mt-8 border-t border-zinc-800 pt-6">
          <h2 className="font-bold">New to Involved?</h2>
          <p className="mt-2 text-sm text-zinc-400">Download the app and subscribe to Involved+ in the app. Then return to this page and sign in to claim your shirt if the offer is available.</p>
          <StoreDownloads />
          <p className="mt-5 text-xs leading-relaxed text-zinc-500">Limited-time offer for qualifying new paid monthly or annual Involved+ subscriptions during the promotion, while supplies last. One shirt per account and qualifying subscription. Free shipping to U.S. addresses only. Renewals, complimentary access and test purchases do not qualify.</p>
        </div>
      </section>
    </main>
  )
}
