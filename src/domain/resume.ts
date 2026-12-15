/** True while a text field is focused or the on-screen keyboard has shrunk the page. */
export function keyboardIsOpen(input: {
  activeTag: string | null
  innerHeight: number
  viewportHeight: number | null
}): boolean {
  const tag = input.activeTag?.toLowerCase() ?? ''
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  if (input.viewportHeight != null && input.innerHeight - input.viewportHeight > 120) return true
  return false
}

/**
 * A real return from the background. The iOS keyboard also hides and resizes the page;
 * that must not count, or typing reloads the app onto Today.
 */
export function shouldTreatAsReopen(input: {
  hiddenForMs: number
  hiddenDuringEdit: boolean
  keyboardStillOpen: boolean
}): boolean {
  if (input.keyboardStillOpen) return false
  if (input.hiddenForMs < 400) return false
  if (input.hiddenDuringEdit && input.hiddenForMs < 10_000) return false
  return true
}
