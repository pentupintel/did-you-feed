export const SITTER_NAME_PLACEHOLDER = 'Their name'
export const SITTER_DAYS_DEFAULT = '3'

/** A successful create clears this barn's draft. Days return to 3. The end date is cleared. */
export function sitterFormAfterCreate(): { name: string; days: string; endDate: string } {
  return { name: '', days: SITTER_DAYS_DEFAULT, endDate: '' }
}

export function sitterRemovedMessage(name: string): string {
  const who = name.trim() || 'That sitter'
  return `${who} is off the list.`
}

/** Each link keeps its own id and name. Removing one cannot name another. */
export function sitterRowRemoval(link: { id: string; name: string }): { id: string; message: string } {
  return { id: link.id, message: sitterRemovedMessage(link.name) }
}
