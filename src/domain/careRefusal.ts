import { canEditAnimalCare, type BarnRole } from './memberAccess'

const CARE_REFUSAL = 'That stays on this phone. Only an owner or co-owner can save it to the barn.'

/** A server refusal of a care write. The phone keeps the row and does not retry until it is edited again. */
export function careRefusalCopy(error: unknown): string | null {
  if (typeof error === 'string') {
    return /only the barn owner|reject_member_care_write|row-level security|permission denied|did not keep that change/i.test(error)
      ? CARE_REFUSAL
      : null
  }
  if (!error || typeof error !== 'object') return null
  const row = error as { message?: string; code?: string; status?: number }
  if (row.code === '42501' || row.code === 'PGRST301' || row.status === 401 || row.status === 403) return CARE_REFUSAL
  const message = row.message ?? ''
  if (/only the barn owner|reject_member_care_write|row-level security|permission denied|42501|did not keep that change/i.test(message)) {
    return CARE_REFUSAL
  }
  return null
}

/** A helper cannot create, edit, or retitle a feeding chore, or switch another chore into feeding. */
export function feedingChangeBlocked(input: {
  role: BarnRole
  coOwner?: boolean | null
  previousKind?: string | null
  nextKind: string
}): boolean {
  if (canEditAnimalCare(input.role, input.coOwner)) return false
  return input.previousKind === 'feeding' || input.nextKind === 'feeding'
}
