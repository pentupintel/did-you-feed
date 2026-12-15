/** A stored barn id is not proof that the person signed in now belongs to it. */

export function trustedBarnId(
  localBarnId: string | null,
  memberBarnIds: readonly string[],
  ownedBarnId: string | null,
): string | null {
  if (!localBarnId) return null
  if (memberBarnIds.includes(localBarnId) || ownedBarnId === localBarnId) return localBarnId
  return null
}

export function mustClearLocalBarn(input: {
  previousUserId: string | null
  nextUserId: string | null
  localBarnId: string | null
  hasBarnContent: boolean
  memberBarnIds: readonly string[]
  ownedBarnId: string | null
}): boolean {
  const hasLocal = Boolean(input.localBarnId) || input.hasBarnContent
  if (!input.nextUserId) return Boolean(input.previousUserId) || hasLocal
  if (input.previousUserId && input.previousUserId !== input.nextUserId) return true
  const trusted = trustedBarnId(input.localBarnId, input.memberBarnIds, input.ownedBarnId)
  if (input.localBarnId && !trusted) return true
  if (!input.localBarnId && input.hasBarnContent && input.previousUserId !== input.nextUserId) return true
  return false
}

/** Hold the wordmark when this phone still has a different person's account id. */
export function hideBarnWhileSwitching(input: {
  sessionUserId: string | null
  localUserId: string | null
}): boolean {
  if (!input.sessionUserId || !input.localUserId) return false
  return input.localUserId !== input.sessionUserId
}
