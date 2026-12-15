import type { TaskKind } from './types'

/** Missing or null means the barn still asks. Only an explicit false hides the box. */
export function asksWaterChecked(value: boolean | null | undefined): boolean {
  return value !== false
}

export function isFeedingCheckoff(kind: TaskKind | string | null | undefined): boolean {
  return kind === 'feeding'
}

/** The history line. Absent unless the box was checked. */
export function feedingDoneText(input: {
  title: string
  who: string
  when: string
  waterChecked: boolean
}): string | null {
  if (!input.waterChecked) return null
  const title = input.title.trim() || 'Feeding'
  const who = input.who.trim() || 'Someone'
  const when = input.when.trim()
  return `${title} · ${who} · ${when} · water checked`
}
