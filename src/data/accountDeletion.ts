import { supabase } from './supabase'
import { clearCachedBilling } from './billing'
import { DELETED_FLAG_KEY, DELETION_UNAVAILABLE_MESSAGE, isDeletionUnavailable } from '../domain/accountDeletion'
import { signOut } from './remote'

export type DeleteResult = { ok: true } | { ok: false; unavailable: boolean; message: string }

/**
 * Delete the signed-in person's account. The server decides what that means from who is signed in,
 * so nothing but the typed word is sent. The server cancels any subscription first and stops if that fails.
 */
export async function deleteMyAccount(confirm: string): Promise<DeleteResult> {
  if (!supabase) return { ok: false, unavailable: false, message: "Sign-in isn't available right now." }
  const { data, error } = await supabase.functions.invoke('delete-account', { body: { confirm } })
  if (error) {
    const context = (error as { context?: { status?: number; json?: () => Promise<unknown> } }).context
    const status = typeof context?.status === 'number' ? context.status : null
    let message = ''
    try {
      const body = await context?.json?.()
      if (body && typeof body === 'object' && 'error' in body) message = String((body as { error: unknown }).error)
    } catch {
      /* The body was not JSON. */
    }
    if (isDeletionUnavailable(status, message || (error as Error).message)) {
      return { ok: false, unavailable: true, message: DELETION_UNAVAILABLE_MESSAGE }
    }
    return { ok: false, unavailable: false, message: message || 'Could not delete the account. Nothing was changed. Try again.' }
  }
  if (!data || typeof data !== 'object' || (data as { ok?: unknown }).ok !== true) {
    return { ok: false, unavailable: false, message: 'Could not delete the account. Try again.' }
  }
  return { ok: true }
}

/** True once, right after an account was deleted on this phone. */
export function takeDeletedFlag(): boolean {
  try {
    if (sessionStorage.getItem(DELETED_FLAG_KEY) !== '1') return false
    sessionStorage.removeItem(DELETED_FLAG_KEY)
    return true
  } catch {
    return false
  }
}

/** After a successful delete: forget this phone's copy of the barn and land on the sign-in screen. */
export async function finishAccountDeletion(): Promise<void> {
  try {
    sessionStorage.setItem(DELETED_FLAG_KEY, '1')
  } catch {
    /* The sign-in screen still opens. */
  }
  clearCachedBilling()
  await signOut()
}
