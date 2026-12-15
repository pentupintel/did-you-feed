/** A dose counts only when there is an amount and it was marked given. */
export function doseWasLogged(kind: string, dose: string | null | undefined, result?: string | null): boolean {
  if (kind !== 'med') return false
  if (!dose?.trim()) return false
  return result !== 'skipped' && result !== 'not_given'
}
