import { Capacitor } from '@capacitor/core'
import {
  Purchases,
  PURCHASES_ERROR_CODE,
  isPurchasesError,
  PACKAGE_TYPE,
} from '@revenuecat/purchases-capacitor'
import type { PurchasesOffering, PurchasesPackage } from '@revenuecat/purchases-capacitor'
import { getRevenueCatKey, RC_ENTITLEMENT_ID, RC_TRAINER_OFFERING_ID } from './config'
import { TRAINER_PRODUCT_IDS } from '@/lib/subscription/config'

let initialized = false

export async function initializePurchases(userId: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  if (initialized) return
  const apiKey = getRevenueCatKey()
  await Purchases.configure({ apiKey, appUserID: userId })
  initialized = true
}

export async function fetchOfferings(): Promise<PurchasesOffering | null> {
  if (!Capacitor.isNativePlatform()) return null
  try {
    const { current } = await Purchases.getOfferings()
    return current
  } catch {
    return null
  }
}

export function getPackageForPlan(
  offering: PurchasesOffering,
  plan: 'annual' | 'monthly',
): PurchasesPackage | undefined {
  const targetType = plan === 'annual' ? PACKAGE_TYPE.ANNUAL : PACKAGE_TYPE.MONTHLY
  return offering.availablePackages.find(p => p.packageType === targetType)
}

export type PurchaseResult =
  | { ok: true }
  | { ok: false; cancelled: true }
  | { ok: false; cancelled: false; message: string }

export async function purchasePackage(pkg: PurchasesPackage): Promise<PurchaseResult> {
  if (!Capacitor.isNativePlatform()) {
    return { ok: false, cancelled: false, message: 'native_only' }
  }
  try {
    await Purchases.purchasePackage({ aPackage: pkg })
    await syncSubscriptionWithServer()
    return { ok: true }
  } catch (err) {
    if (isPurchasesError(err) && err.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) {
      return { ok: false, cancelled: true }
    }
    const message = isPurchasesError(err) ? err.message : 'Purchase failed'
    return { ok: false, cancelled: false, message }
  }
}

export type RestoreResult =
  | { ok: true; hadActiveSubscription: boolean }
  | { ok: false; message: string }

export async function restorePurchases(): Promise<RestoreResult> {
  if (!Capacitor.isNativePlatform()) {
    return { ok: false, message: 'native_only' }
  }
  try {
    const { customerInfo } = await Purchases.restorePurchases()
    const hadActiveSubscription = !!customerInfo.entitlements.active[RC_ENTITLEMENT_ID]
    await syncSubscriptionWithServer()
    return { ok: true, hadActiveSubscription }
  } catch (err) {
    const message = isPurchasesError(err) ? err.message : 'Restore failed'
    return { ok: false, message }
  }
}

export async function syncSubscriptionWithServer(): Promise<void> {
  try {
    await fetch('/api/subscription/sync', { method: 'POST' })
  } catch {
    // Non-fatal — the webhook handles reconciliation independently
  }
}

/**
 * Fetch the RC "trainer" offering and return the Starter package.
 * Returns null if the offering hasn't been configured in the RC dashboard yet —
 * callers should show "coming soon" in that case.
 */
export async function fetchTrainerStarterPackage(): Promise<PurchasesPackage | null> {
  if (!Capacitor.isNativePlatform()) return null
  try {
    const { all } = await Purchases.getOfferings()
    const trainerOffering = all[RC_TRAINER_OFFERING_ID]
    if (!trainerOffering) return null

    const starterProductId = Capacitor.getPlatform() === 'ios'
      ? TRAINER_PRODUCT_IDS.trainer_starter.apple
      : TRAINER_PRODUCT_IDS.trainer_starter.google

    return trainerOffering.availablePackages.find(
      p => p.product.identifier === starterProductId,
    ) ?? null
  } catch {
    return null
  }
}

async function syncTrainerAccess(): Promise<boolean> {
  const activation = await fetch('/api/trainer/activate', { method: 'POST' })
  if (!activation.ok) throw new Error('Trainer activation is temporarily unavailable.')
  const subscription = await fetch('/api/subscription', { cache: 'no-store' })
  if (!subscription.ok) throw new Error('Trainer access could not be verified.')
  return (await subscription.json()).isTrainer === true
}

type TrainerPurchaseResult =
  | { ok: true; activated: boolean }
  | Extract<PurchaseResult, { ok: false }>

export async function purchaseTrainerPackage(pkg: PurchasesPackage): Promise<TrainerPurchaseResult> {
  if (!Capacitor.isNativePlatform()) {
    return { ok: false, cancelled: false, message: 'native_only' }
  }
  try {
    await Purchases.purchasePackage({ aPackage: pkg })
    const activated = await syncTrainerAccess().catch(() => false)
    return { ok: true, activated }
  } catch (err) {
    if (isPurchasesError(err) && err.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) {
      return { ok: false, cancelled: true }
    }
    const message = isPurchasesError(err) ? err.message : 'Purchase failed'
    return { ok: false, cancelled: false, message }
  }
}

export type TrainerRestoreResult =
  | { ok: true; hadTrainerSubscription: boolean }
  | { ok: false; message: string }

export async function restoreTrainerPurchases(): Promise<TrainerRestoreResult> {
  if (!Capacitor.isNativePlatform()) {
    return { ok: false, message: 'native_only' }
  }
  try {
    await Purchases.restorePurchases()
    const hadTrainerSubscription = await syncTrainerAccess()
    return { ok: true, hadTrainerSubscription }
  } catch (err) {
    const message = isPurchasesError(err) ? err.message : 'Restore failed'
    return { ok: false, message }
  }
}
