import { canEditAssign } from './assign'
import type { BarnRole } from './memberAccess'
import type { Task } from './types'

export const CHORE_ALERTS_LABEL = 'Send WHO FED?? alerts'
export const CHORE_ALERTS_HINT_ON = 'If it runs late, the barn gets a WHO FED?? alert and the day turns red on the Calendar.'
export const CHORE_ALERTS_HINT_OFF = 'No WHO FED?? alert, no missed mark, and no red day. It still shows on Today.'

/** Owners and co-owners choose. Helpers never see the switch. */
export function showChoreAlertsSwitch(role: BarnRole, coOwner?: boolean | null): boolean {
  return canEditAssign(role, coOwner)
}

export function choreAlertsHint(on: boolean): string {
  return on ? CHORE_ALERTS_HINT_ON : CHORE_ALERTS_HINT_OFF
}

/**
 * The alerts value a saved chore gets. Someone who cannot see the switch keeps what the
 * chore already had, and a new chore starts on.
 */
export function choreAlertsValue(input: {
  canChoose: boolean
  chosen: boolean
  existing: Pick<Task, 'alerts'> | null | undefined
}): boolean {
  if (input.canChoose) return input.chosen
  return input.existing ? input.existing.alerts !== false : true
}
