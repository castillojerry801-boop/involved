'use client'

import Image from 'next/image'
import { useSyncExternalStore } from 'react'
import { getNativePlatform } from '@/lib/native/platform'
import { APP_STORE_URL, PLAY_STORE_URL } from './store-links'

// The Capacitor platform is fixed for the lifetime of a page. Keep links
// hidden until hydration so neither native app flashes store promotions.
const subscribe = () => () => {}
const isWeb = () => getNativePlatform() === 'web'
const serverSnapshot = () => false

export function StoreDownloads({ footer = false }: { footer?: boolean }) {
  const visible = useSyncExternalStore(subscribe, isWeb, serverSnapshot)
  if (!visible) return null

  const linkClass = footer
    ? 'hover:text-zinc-900 dark:hover:text-white transition-colors'
    : 'inline-flex min-h-11 items-center rounded-lg transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-400'

  return (
    <div className={footer ? 'contents' : 'mt-4 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:gap-x-4'}>
      <a className={linkClass} href={APP_STORE_URL} target="_blank" rel="noopener noreferrer">
        {footer ? 'App Store' : (
          <Image unoptimized src="/stores/app-store.svg" alt="Download on the App Store" width={120} height={40} className="w-[120px] sm:w-[144px]" />
        )}
      </a>
      <a className={linkClass} href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer">
        {footer ? 'Google Play' : (
          <Image unoptimized src="/stores/google-play.png" alt="Get it on Google Play" width={155} height={60} className="-mx-[10px] w-[155px] sm:-mx-3 sm:w-[186px]" />
        )}
      </a>
    </div>
  )
}
