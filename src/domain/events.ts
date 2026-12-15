/** Confirm before a show, vet, farrier, dentist, or other visit is soft-deleted. */
export function deleteEventPrompt(title: string): string {
  const name = title.trim() || 'This event'
  return `Delete ${name}? This takes it off Today and the calendar.`
}
