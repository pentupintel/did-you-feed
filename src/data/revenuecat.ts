import { Browser } from '@capacitor/browser'
import { MONTHLY_PACKAGE_ID, managementUrl } from '../domain/storeBilling'
import { appleBillingEnabled } from '../native/runtime'

export interface AppleOffer {
  priceString: string | null
  managementUrl: string
}

function cancelled(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const record = error as { userCancelled?: boolean; code?: string | number }
  return record.userCancelled === true || record.code === 1 || record.code === '1' || record.code === 'PURCHASE_CANCELLED_ERROR'
}

async function purchases() {
  return import('@revenuecat/purchases-capacitor')
}

let configuredFor: string | null = null

/** Identify the barn, not the person, so one subscription covers every helper. */
export async function prepareBarnPurchase(barnId: string): Promise<void> {
  if (!appleBillingEnabled()) return
  const key = import.meta.env.VITE_REVENUECAT_IOS_KEY?.trim()
  if (!key) throw new Error('Subscriptions are not available right now.')
  const { Purchases } = await purchases()
  if (!configuredFor) {
    await Purchases.configure({ apiKey: key, appUserID: barnId })
    configuredFor = barnId
    return
  }
  if (configuredFor !== barnId) {
    await Purchases.logIn({ appUserID: barnId })
    configuredFor = barnId
  }
}

export async function loadAppleOffer(barnId: string): Promise<AppleOffer> {
  await prepareBarnPurchase(barnId)
  const { Purchases } = await purchases()
  const offerings = await Purchases.getOfferings()
  const current = offerings.current
  const monthly =
    current?.availablePackages.find((item) => item.identifier === MONTHLY_PACKAGE_ID) ?? current?.monthly ?? null
  const info = await Purchases.getCustomerInfo()
  return {
    priceString: monthly?.product.priceString ?? null,
    managementUrl: managementUrl(info.customerInfo.managementURL),
  }
}

export async function purchaseMonthlyBarn(barnId: string): Promise<'purchased' | 'cancelled'> {
  await prepareBarnPurchase(barnId)
  const { Purchases } = await purchases()
  const offerings = await Purchases.getOfferings()
  const current = offerings.current
  const monthly =
    current?.availablePackages.find((item) => item.identifier === MONTHLY_PACKAGE_ID) ?? current?.monthly ?? null
  if (!monthly) throw new Error('Subscriptions are not available right now.')
  try {
    await Purchases.purchasePackage({ aPackage: monthly })
    return 'purchased'
  } catch (error) {
    if (cancelled(error)) return 'cancelled'
    throw new Error('That purchase did not finish. Try again.')
  }
}

export async function restoreBarnPurchase(barnId: string): Promise<void> {
  await prepareBarnPurchase(barnId)
  const { Purchases } = await purchases()
  await Purchases.restorePurchases()
}

export async function openAppleSubscriptionSettings(url: string | null | undefined): Promise<void> {
  const target = managementUrl(url)
  await Browser.open({ url: target, presentationStyle: 'fullscreen' })
}
