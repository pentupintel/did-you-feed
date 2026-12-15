export const PUSH_TITLE_FALLBACK = 'Did You Feed?'
export const PUSH_TITLE_MAX = 40

/** The bold line on a phone notice. iOS already adds "from Did You Feed?" underneath. */
export function pushNotificationTitle(barnName: string | null | undefined): string {
  const clean = (barnName ?? '').trim()
  if (!clean) return PUSH_TITLE_FALLBACK
  if (clean.length <= PUSH_TITLE_MAX) return clean
  return `${clean.slice(0, PUSH_TITLE_MAX - 1).trimEnd()}…`
}
