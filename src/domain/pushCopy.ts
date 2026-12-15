/** The sentence other barn members see when someone marks a chore done. */
export function donePushLine(input: {
  personName: string | null
  kind: string
  title: string
  horseNames: string[]
  clock: string
}): string {
  const who = input.personName?.trim() || 'Someone'
  const horses = input.horseNames.map((name) => name.trim()).filter((name) => name && name !== 'Whole barn')
  if (input.kind === 'feeding') {
    const what = horses.length === 0 ? 'the horses' : horses.join(', ')
    return `${who} fed ${what} ✓ — ${input.clock}`
  }
  const title = input.title.trim() || 'a chore'
  return `${who} finished ${title} ✓ — ${input.clock}`
}

/** Turn a UTC timestamp into a clock like 7:02 PM using the browser's timezone offset. */
export function clockInOffset(iso: string, tzOffsetMinutes: number): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const offset = Number.isFinite(tzOffsetMinutes) ? tzOffsetMinutes : 0
  const local = new Date(date.getTime() - offset * 60_000)
  let hours = local.getUTCHours()
  const minutes = String(local.getUTCMinutes()).padStart(2, '0')
  const suffix = hours >= 12 ? 'PM' : 'AM'
  hours = hours % 12
  if (hours === 0) hours = 12
  return `${hours}:${minutes} ${suffix}`
}
