import { Browser } from '@capacitor/browser'
import { billingFailureText, portalNextStep, readBillingEnforce } from '../domain/billing'
import { billingSourceColumnMissing, readBillingSource, type BillingSource } from '../domain/storeBilling'
import { billingRequestOrigin, shouldOpenStripeOutsideApp, stripeUrlToOpen } from '../native/shell'
import { runningInStoreApp } from '../native/runtime'
import { supabase, supabaseConfigured } from './supabase'

/** Default false. A barn created before billing stays fully usable. */
export const billingEnforce = readBillingEnforce(import.meta.env.VITE_BILLING_ENFORCE)

/** Off unless VITE_BARN_PAUSE=true. The database switch can turn it on without a new build. */
export const barnPauseFromEnv = import.meta.env.VITE_BARN_PAUSE === 'true'

/** The live switch. A missing table or a failed read stays off. */
export async function loadBarnPauseFlag(): Promise<boolean> {
  if (import.meta.env.VITE_BARN_PAUSE === 'false') return false
  if (barnPauseFromEnv) return true
  if (!supabase) return false
  const { data, error } = await supabase.from('app_settings').select('barn_pause').eq('id', 'app').maybeSingle()
  if (error || !data) return false
  return data.barn_pause === true
}

export interface BarnBillingState {
  hasRow: boolean
  status: string | null
  customerId: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  source: BillingSource
  hasStripeCustomer: boolean
  /** Permission, schema, or network. Not the same as a barn with no row. */
  readError: boolean
}

const BILLING_CACHE_KEY = 'dyf-billing-cache'

type CachedBilling = { userId: string; barnId: string; hasRow: boolean; status: string | null }

function readBillingCache(): CachedBilling[] {
  try {
    const raw = localStorage.getItem(BILLING_CACHE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (row): row is CachedBilling =>
        Boolean(row) &&
        typeof (row as CachedBilling).userId === 'string' &&
        typeof (row as CachedBilling).barnId === 'string',
    )
  } catch {
    return []
  }
}

/** Last confirmed billing for this person and barn. A miss is not "no subscription." */
export function readCachedBilling(userId: string | null, barnId: string): { hasRow: boolean; status: string | null } | null {
  if (!userId) return null
  const row = readBillingCache().find((item) => item.userId === userId && item.barnId === barnId)
  if (!row) return null
  return { hasRow: Boolean(row.hasRow), status: typeof row.status === 'string' ? row.status : null }
}

export function writeCachedBilling(userId: string | null, barnId: string, row: BarnBillingState): void {
  if (!userId || row.readError) return
  try {
    const next = readBillingCache().filter((item) => item.userId !== userId || item.barnId !== barnId)
    next.push({ userId, barnId, hasRow: row.hasRow, status: row.status })
    localStorage.setItem(BILLING_CACHE_KEY, JSON.stringify(next.slice(-20)))
  } catch {
    /* private mode */
  }
}

export function clearCachedBilling(): void {
  try {
    localStorage.removeItem(BILLING_CACHE_KEY)
  } catch {
    /* private mode */
  }
}

const BILLING_COLUMNS = 'status, stripe_customer_id, current_period_end, cancel_at_period_end'
const BILLING_COLUMNS_WITH_SOURCE = `${BILLING_COLUMNS}, billing_source`

function billingFromRow(
  data: {
    status?: unknown
    stripe_customer_id?: unknown
    current_period_end?: unknown
    cancel_at_period_end?: unknown
    billing_source?: unknown
  },
): BarnBillingState {
  const customerId = typeof data.stripe_customer_id === 'string' ? data.stripe_customer_id : null
  return {
    hasRow: true,
    status: typeof data.status === 'string' ? data.status : null,
    customerId,
    currentPeriodEnd: typeof data.current_period_end === 'string' ? data.current_period_end : null,
    cancelAtPeriodEnd: data.cancel_at_period_end === true,
    source: readBillingSource(data.billing_source),
    hasStripeCustomer: Boolean(customerId),
    readError: false,
  }
}

export async function loadBarnBilling(barnId: string): Promise<BarnBillingState> {
  const empty: BarnBillingState = {
    hasRow: false,
    status: null,
    customerId: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    source: 'stripe',
    hasStripeCustomer: false,
    readError: false,
  }
  if (!supabase) return { ...empty, readError: true }
  const first = await supabase.from('barn_billing').select(BILLING_COLUMNS_WITH_SOURCE).eq('barn_id', barnId).maybeSingle()
  if (first.error && billingSourceColumnMissing(first.error)) {
    const second = await supabase.from('barn_billing').select(BILLING_COLUMNS).eq('barn_id', barnId).maybeSingle()
    if (second.error) return { ...empty, readError: true }
    if (!second.data) return empty
    return billingFromRow(second.data)
  }
  if (first.error) return { ...empty, readError: true }
  if (!first.data) return empty
  return billingFromRow(first.data)
}

function rememberReturn() {
  try {
    sessionStorage.setItem('dyf-checkout-pending', '1')
  } catch {
    /* private mode */
  }
}

export function checkoutReturnPending(): boolean {
  try {
    return sessionStorage.getItem('dyf-checkout-pending') === '1'
  } catch {
    return false
  }
}

export function clearCheckoutReturn() {
  try {
    sessionStorage.removeItem('dyf-checkout-pending')
  } catch {
    /* private mode */
  }
}

/** Pull the JSON `error` (or text) off a FunctionsHttpError instead of hiding it. */
export async function readInvokeError(error: unknown): Promise<string> {
  const context =
    error && typeof error === 'object' && 'context' in error
      ? (error as { context?: { status?: number; json?: () => Promise<unknown>; text?: () => Promise<string>; clone?: () => { json?: () => Promise<unknown>; text?: () => Promise<string> } } }).context
      : undefined
  const status = typeof context?.status === 'number' ? context.status : null
  let detail: string | null = null
  const readJson = context?.clone?.().json ?? context?.json
  const readText = context?.clone?.().text ?? context?.text
  if (readJson) {
    try {
      const body = await readJson()
      if (body && typeof body === 'object' && 'error' in body && typeof (body as { error: unknown }).error === 'string') {
        detail = (body as { error: string }).error
      }
    } catch {
      detail = null
    }
  }
  if (!detail && readText) {
    try {
      const text = (await readText()).trim()
      detail = text ? text.slice(0, 200) : null
    } catch {
      detail = null
    }
  }
  return billingFailureText(status, detail)
}

async function invoke(name: string, barnId: string, flow?: 'cancel'): Promise<{ url?: string; error?: string; already?: boolean } | null> {
  if (!supabase) return { error: "Sign-in isn't available right now." }
  const origin = billingRequestOrigin({
    nativePlatform: runningInStoreApp(),
    pageOrigin: location.origin,
  })
  const { data, error } = await supabase.functions.invoke(name, {
    body: { barnId, origin, flow: flow ?? null },
  })
  if (error) return { error: await readInvokeError(error) }
  return (data ?? null) as { url?: string; error?: string; already?: boolean } | null
}

/**
 * The website leaves this tab for Stripe. The store app opens the system browser
 * so the return address is the live site, which the billing functions allow.
 */
async function presentStripe(url: string): Promise<'redirect' | 'opened' | 'blocked'> {
  const opened = stripeUrlToOpen(url)
  if (!opened) return 'blocked'
  if (!shouldOpenStripeOutsideApp(runningInStoreApp())) {
    location.assign(opened)
    return 'redirect'
  }
  try {
    await Browser.open({ url: opened, presentationStyle: 'fullscreen', toolbarColor: '#2b2420' })
    return 'opened'
  } catch {
    return 'blocked'
  }
}

export type PortalResult = { kind: 'redirect' } | { kind: 'opened' } | { kind: 'free-month' } | { kind: 'message'; message: string }

/** Open Stripe Checkout for this barn. Returns an error message, or null after leaving the page. */
export async function openCheckout(barnId: string): Promise<string | null> {
  if (!supabaseConfigured) return "Sign-in isn't available right now."
  const { trialEndForSignup } = await import('../domain/billing')
  if (trialEndForSignup(new Date()) != null) {
    return 'December is free. No card is needed until January 1, 2027.'
  }
  const data = await invoke('create-checkout-session', barnId)
  if (data?.already) {
    const portal = await openPortal(barnId)
    return portal.kind === 'message' ? portal.message : null
  }
  if (!data?.url) return data?.error ? billingFailureText(null, data.error) : 'Billing is not available right now.'
  rememberReturn()
  const opened = await presentStripe(data.url)
  if (opened === 'blocked') return 'Billing is not available right now.'
  return null
}

/** Open the billing portal. No Stripe customer yet means show Start your free month. */
export async function openPortal(barnId: string, flow?: 'cancel'): Promise<PortalResult> {
  if (!supabaseConfigured) return { kind: 'message', message: "Sign-in isn't available right now." }
  const data = await invoke('create-portal-session', barnId, flow)
  const step = portalNextStep(data)
  if (step === 'free-month') return { kind: 'free-month' }
  if (step === 'open' && data?.url) {
    rememberReturn()
    const opened = await presentStripe(data.url)
    if (opened === 'redirect') return { kind: 'redirect' }
    if (opened === 'opened') return { kind: 'opened' }
    return { kind: 'message', message: 'Billing is not available right now.' }
  }
  return { kind: 'message', message: data?.error ? billingFailureText(null, data.error) : 'Billing is not available right now.' }
}
