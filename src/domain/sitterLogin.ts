/** End of the chosen calendar day in the barn's timezone. Access lasts through that instant. */
export function endOfBarnDay(date: string, timeZone: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const zone = timeZone.trim() || 'America/New_York'
  const [year, month, day] = date.split('-').map(Number)
  const next = new Date(Date.UTC(year, (month ?? 1) - 1, (day ?? 1) + 1)).toISOString().slice(0, 10)
  const start = utcFromZonedWall(`${next}T00:00:00`, zone)
  if (!start) return null
  return new Date(start.getTime() - 1).toISOString()
}

export function sittingOpen(endsAt: string | null | undefined, now: Date): boolean {
  if (!endsAt) return true
  const ends = Date.parse(endsAt)
  if (!Number.isFinite(ends)) return true
  return ends > now.getTime()
}

export function sittingEndedMessage(barn: string, date: string): string {
  const place = barn.trim() || 'this barn'
  const when = date.trim() || 'the end date'
  return `Your sitting access for ${place} ended on ${when}. Ask the owner if you need more time.`
}

export function sitterUntilLabel(endsAt: string | null | undefined, timeZone: string): string | null {
  if (!endsAt) return null
  const ends = new Date(endsAt)
  if (Number.isNaN(ends.getTime())) return null
  const date = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: timeZone.trim() || 'America/New_York',
  }).format(ends)
  return `until ${date}`
}

export function endedSitterKeys(
  rows: { barn_id?: unknown; user_id?: unknown; role?: unknown; removed_at?: unknown; ends_at?: unknown }[],
  now: Date,
): Set<string> {
  const ended = new Set<string>()
  for (const row of rows) {
    if (row.removed_at) continue
    if (String(row.role ?? '') !== 'sitter') continue
    if (sittingOpen(row.ends_at ? String(row.ends_at) : null, now)) continue
    const barnId = String(row.barn_id ?? '')
    const userId = String(row.user_id ?? '')
    if (barnId && userId) ended.add(`${barnId}:${userId}`)
  }
  return ended
}

function utcFromZonedWall(local: string, timeZone: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(local)
  if (!match) return null
  const [, y, mo, d, h, mi, s] = match
  const guess = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s))
  const offset = zoneOffset(new Date(guess), timeZone)
  const adjusted = guess - offset
  return new Date(guess - zoneOffset(new Date(adjusted), timeZone))
}

function zoneOffset(date: Date, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(date)
    const value = (type: string) => Number(parts.find((part) => part.type === type)?.value)
    const asUtc = Date.UTC(value('year'), value('month') - 1, value('day'), value('hour'), value('minute'), value('second'))
    return asUtc - date.getTime()
  } catch {
    return 0
  }
}
