/**
 * Keeps a bottom sheet above the on-screen keyboard.
 *
 * iPhone Safari does not shrink the layout viewport (where position:fixed is placed)
 * when the keyboard opens. It only shrinks the visual viewport, and it may scroll the
 * visual viewport down so the focused field shows. A sheet pinned to the bottom of the
 * layout viewport then sits behind the keyboard. These numbers move the sheet into the
 * part of the screen that is still visible.
 */
export interface SheetViewport {
  /** Bottom edge of the visible area, measured from the top of the layout viewport. */
  bottom: number
  /** Height of the visible area. */
  height: number
}

export function sheetViewport(input: {
  innerHeight: number
  viewportHeight: number | null | undefined
  viewportOffsetTop: number | null | undefined
  /** Pinch zoom. The keyboard does not change it; ignore zoom so the sheet does not jump. */
  scale?: number | null
}): SheetViewport | null {
  const { innerHeight, viewportHeight } = input
  if (viewportHeight == null || !Number.isFinite(viewportHeight) || !Number.isFinite(innerHeight)) return null
  if (input.scale != null && Math.abs(input.scale - 1) > 0.01) return null
  const offsetTop = input.viewportOffsetTop ?? 0
  const bottom = Math.min(innerHeight, Math.max(0, offsetTop + viewportHeight))
  const height = Math.max(0, Math.min(viewportHeight, bottom))
  // Small differences (toolbars, rounding) are not a keyboard.
  if (innerHeight - height < 80 && offsetTop === 0) return { bottom: innerHeight, height: innerHeight }
  return { bottom: Math.round(bottom), height: Math.round(height) }
}

/** True when the element is a field that brings up the keyboard. */
export function isTextEntry(el: { tagName?: string; type?: string } | null | undefined): boolean {
  if (!el?.tagName) return false
  const tag = el.tagName.toLowerCase()
  if (tag === 'textarea' || tag === 'select') return true
  if (tag !== 'input') return false
  const type = (el.type ?? 'text').toLowerCase()
  return !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'hidden'].includes(type)
}

/**
 * How far to scroll the sheet body so the focused field, and the button under it when
 * there is room, sit inside the visible part of the body.
 * Returns the new scrollTop, or the current one when nothing needs to move.
 */
export function scrollToShow(input: {
  scrollTop: number
  viewTop: number
  viewBottom: number
  fieldTop: number
  fieldBottom: number
  /** Bottom of what should stay visible with the field, such as the Save button under it. */
  extraBottom?: number | null
  margin?: number
}): number {
  const margin = input.margin ?? 8
  const viewHeight = input.viewBottom - input.viewTop
  let target = input.extraBottom != null ? Math.max(input.fieldBottom, input.extraBottom) : input.fieldBottom
  // Never push the top of the field out of view to show what is under it.
  if (target - input.fieldTop + margin * 2 > viewHeight) target = input.fieldBottom
  let next = input.scrollTop
  if (target + margin > input.viewBottom) next += target + margin - input.viewBottom
  const fieldTopAfter = input.fieldTop - (next - input.scrollTop)
  if (fieldTopAfter - margin < input.viewTop) next -= input.viewTop - (fieldTopAfter - margin)
  return Math.max(0, Math.round(next))
}
