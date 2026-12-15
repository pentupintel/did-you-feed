export const MEMBER_BARN_KEY = 'dyf-member-barn'

/** Remember the helper's barn from a sign-in before any slower settings write can drop it. */
export function rememberMemberBarn(barnId: string): void {
  const clean = barnId.trim()
  if (!clean || typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(MEMBER_BARN_KEY, clean)
  } catch {
    /* private mode */
  }
}

export function readMemberBarn(): string | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const value = localStorage.getItem(MEMBER_BARN_KEY)?.trim() ?? ''
    return value || null
  } catch {
    return null
  }
}

export function forgetMemberBarn(): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.removeItem(MEMBER_BARN_KEY)
  } catch {
    /* private mode */
  }
}

/** A sign-in that started earlier must not erase the barn a helper is already in. */
export function preserveJoinedBarn<T extends { barnId?: string | null; role?: string | null; onboarded?: boolean }>(
  next: T,
  rememberedBarnId: string | null,
): T {
  if (!rememberedBarnId) return next
  if (next.barnId && next.barnId !== rememberedBarnId) return next
  return { ...next, barnId: rememberedBarnId, role: 'helper', onboarded: true }
}
