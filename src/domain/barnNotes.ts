import { formatShort, localDate } from './dates'

export const BARN_NOTES_MAX = 4000

export interface BarnNotes {
  barnId: string
  body: string
  editedByName: string
  editedAt: string
}

/** Keep the paragraph, including line breaks. Drop only the blank edges, and stop at the cap. */
export function normalizeBarnNotes(text: string): string {
  return text.replace(/\r\n/g, '\n').trim().slice(0, BARN_NOTES_MAX)
}

export function barnNotesCredit(name: string, editedAt: string): string {
  const who = name.trim() || 'Someone'
  const when = formatShort(localDate(new Date(editedAt)))
  return `Last edited by ${who}, ${when}`
}
