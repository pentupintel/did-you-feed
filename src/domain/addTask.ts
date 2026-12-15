import { formatShort } from './dates'

/**
 * Add a task opens on the form. The day calendar is a cover on top of that form,
 * and it stays closed until the person taps Pick days.
 */
export function initialDayPickerOpen(): boolean {
  return false
}

/** The day a new task should start on. A chosen calendar day wins. Otherwise today. */
export function taskStartDate(selected: string | null | undefined, today: string): string {
  return selected && /^\d{4}-\d{2}-\d{2}$/.test(selected) ? selected : today
}

/** The words beside Pick days. One day is named. Several days are counted. */
export function pickedDaysSummary(dates: string[]): string {
  const days = [...new Set(dates.filter(Boolean))].sort()
  if (days.length === 0) return 'No days yet'
  if (days.length === 1) return formatShort(days[0]!)
  if (days.length <= 3) return days.map((day) => formatShort(day)).join(', ')
  return `${days.length} days`
}
