import { canManageBarn, type BarnRole } from './memberAccess.ts'

/** Type this word to confirm. Capital letters do not matter. */
export const DELETE_WORD = 'DELETE'

export function deleteWordOk(text: string): boolean {
  return text.trim().toUpperCase() === DELETE_WORD
}

/** The primary owner closes the barn. Everyone else (helper, sitter, co-owner) only leaves it. */
export type DeletionKind = 'primary-owner' | 'member'

export function deletionKind(input: { role: BarnRole; coOwner?: boolean | null }): DeletionKind {
  if (input.coOwner === true) return 'member'
  return canManageBarn(input.role) ? 'primary-owner' : 'member'
}

export type SubscriptionNote = 'none' | 'will-cancel' | 'already-ending' | 'unknown'

const LIVE_STATUSES = ['active', 'trialing', 'past_due', 'unpaid', 'incomplete']

/** What deleting does to the Stripe subscription. A failed read is "unknown", never "none". */
export function subscriptionNote(
  billing: { status: string | null; cancelAtPeriodEnd: boolean; readError?: boolean } | null,
): SubscriptionNote {
  if (!billing || billing.readError) return 'unknown'
  if (!billing.status || !LIVE_STATUSES.includes(billing.status)) return 'none'
  return billing.cancelAtPeriodEnd ? 'already-ending' : 'will-cancel'
}

export interface DeletionCopy {
  title: string
  lead: string
  removes: string[]
  keeps: string[]
  subscription: string | null
  confirmLabel: string
  doneLine: string
}

function dateLine(iso: string | null | undefined): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' })
}

/** Plain words for the first step. The same text is shown on the public deletion page. */
export function deletionCopy(input: {
  kind: DeletionKind
  helperCount?: number
  subscription?: SubscriptionNote
  currentPeriodEnd?: string | null
}): DeletionCopy {
  if (input.kind === 'member') {
    return {
      title: 'Delete my account',
      lead: 'This removes you from the barn and deletes your login. The barn and everyone else keep going.',
      removes: [
        'Your login and password. You will not be able to sign in again.',
        'Your access to the barn.',
        'Your recovery email and recovery code.',
        'Notifications sent to your phone for this account.',
      ],
      keeps: [
        'The barn and its records stay with the barn.',
        'Chores you checked off stay in the history. Your name on them changes to "Former helper".',
      ],
      subscription: null,
      confirmLabel: 'Delete my account',
      doneLine: 'Your account was deleted.',
    }
  }
  const helpers = input.helperCount ?? 0
  const helperLine =
    helpers > 0
      ? `${helpers === 1 ? '1 helper' : `${helpers} helpers`} will lose access, and their logins are turned off.`
      : 'Any helper or sitter logins for this barn are turned off.'
  const period = dateLine(input.currentPeriodEnd)
  const sub = input.subscription ?? 'unknown'
  let subscription: string | null = null
  if (sub === 'will-cancel') {
    subscription =
      'Deleting stops future charges. Your $9.99/month subscription is cancelled for you, so you will not be charged again.' +
      (period ? ` You have paid through ${period}.` : '') +
      ' There is no refund for the rest of the paid period.'
  } else if (sub === 'already-ending') {
    subscription = 'Your subscription is already set to end. You will not be charged again. There is no refund for the rest of the paid period.'
  } else if (sub === 'unknown') {
    subscription =
      'Deleting stops future charges. If this barn has a paid subscription, it is cancelled for you so you are not charged again. There is no refund for the rest of the paid period.'
  }
  return {
    title: 'Delete my account and barn',
    lead: 'You are the barn owner, so deleting your account closes the barn for everyone.',
    removes: [
      'Your login and password. You will not be able to sign in again.',
      'The barn is closed. Nobody can open it or check anything off.',
      helperLine,
      'Your recovery email, recovery code, and notifications for this account.',
    ],
    keeps: [
      'The barn records (animals, chores, history, photos) are hidden from everyone right away.',
      'They are permanently erased 90 days after you delete. After that they cannot be brought back.',
    ],
    subscription,
    confirmLabel: 'Delete my account and barn',
    doneLine: 'Your account and barn were deleted.',
  }
}

/** The backend piece is not deployed yet (function or database change missing). */
export function isDeletionUnavailable(status: number | null, message: string | null | undefined): boolean {
  if (status === 404 || status === 503) return true
  return /not_ready|could not find the function|does not exist|schema cache/i.test(message ?? '')
}

export const DELETION_UNAVAILABLE_MESSAGE =
  "Account deletion isn't switched on yet. Email hello@didyoufeed.com and we'll delete your account for you."

/** Remembered for one page load so the sign-in screen can say the account is gone. */
export const DELETED_FLAG_KEY = 'dyf-account-deleted'
export const DELETED_NOTICE = 'Your account was deleted. You can create a new one any time.'

export type StripeStop = 'none' | 'already-ending' | 'end-at-period-end' | 'cancel-now'

/**
 * What the server does to a Stripe subscription when its owner deletes the account.
 * Paid and trial subscriptions end at the period end (no new charge). A subscription that is already failing to pay
 * is cancelled right away so Stripe stops retrying the card.
 */
export function stripeStopAction(status: string | null | undefined, cancelAtPeriodEnd: boolean): StripeStop {
  const s = (status ?? '').toLowerCase()
  if (!s || s === 'canceled' || s === 'incomplete_expired') return 'none'
  if (s === 'past_due' || s === 'unpaid' || s === 'incomplete') return 'cancel-now'
  if (s === 'active' || s === 'trialing') return cancelAtPeriodEnd ? 'already-ending' : 'end-at-period-end'
  return 'none'
}

export const STRIPE_FAILED_MESSAGE =
  "We couldn't cancel the subscription, so nothing was deleted. Try again, or cancel it first from your Profile."
