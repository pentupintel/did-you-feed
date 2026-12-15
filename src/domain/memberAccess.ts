export type BarnRole = 'owner' | 'helper' | 'sitter' | null | undefined

/** Chores, animals, calendar events, check-offs, and quick notes. Sitters match helpers. */
export function canEditBarnContent(role: BarnRole): boolean {
  return role === 'owner' || role === 'helper' || role === 'sitter' || role == null
}

/** Barn settings, helper logins, and removing a member. Sitters do not get these. */
export function canManageBarn(role: BarnRole): boolean {
  return (role ?? 'owner') === 'owner'
}

/** Owner or co-owner. A co-owner is a helper with the co-owner flag, not a second billing owner. */
export function canEditAnimalCare(role: BarnRole, coOwner?: boolean | null): boolean {
  return coOwner === true || canManageBarn(role)
}

/** Billing stays with the primary owner. A co-owner does not cancel it. */
export function canCancelBilling(role: BarnRole, coOwner?: boolean | null): boolean {
  if (coOwner === true) return false
  return canManageBarn(role)
}

/** A helper or a sitter. Not the owner, and not a missing role. */
export function isLimitedMember(role: BarnRole): boolean {
  return role === 'helper' || role === 'sitter'
}
