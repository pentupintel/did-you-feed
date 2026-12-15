/** Late-chore wording. Match the trimmed name, ignoring case. Add a row to extend it. */
export const WHO_FED_NAMES: { names: string[]; prefix: string }[] = [
  { names: ['morning feed', 'evening feed'], prefix: 'WHO FED??' },
  { names: ['horses turn out'], prefix: 'WHO TURNED THE HORSES OUT?' },
  { names: ['horses brought in to stalls'], prefix: 'WHO BROUGHT THE HORSES IN?' },
  { names: ['water troughs', 'water trough'], prefix: 'WHO FILLED THE WATER TROUGHS?' },
  { names: ['clean water troughs'], prefix: 'WHO CLEANED THE WATER TROUGHS?' },
  { names: ['water bucket', 'water buckets'], prefix: 'WHO FILLED THE WATER BUCKETS?' },
  { names: ['clean stalls', 'chore-clean stalls'], prefix: 'WHO CLEANED THE STALLS?' },
  { names: ['low on horse feed', 'low on pig feed', 'low on chicken feed'], prefix: 'WHO GOT FEED?' },
  { names: ['blankets', 'blanket'], prefix: 'WHO BLANKETED?' },
]

export function whoFedPrefix(title: string, kind?: string | null): string {
  const name = title.trim().toLowerCase()
  if ((kind ?? '').toLowerCase() === 'hay' || name === 'hay') return 'WHO GAVE HAY?'
  if (name === 'blankets' || name === 'blanket' || (kind ?? '').toLowerCase() === 'blankets') return 'WHO BLANKETED?'
  const row = WHO_FED_NAMES.find((item) => item.names.includes(name))
  if (row) return row.prefix
  if ((kind ?? '').toLowerCase() === 'feeding') return 'WHO FED??'
  return 'WHO DID THIS?'
}

export function whoFedMessage(input: { title: string; kind?: string | null; when: string; reminder: 1 | 2 }): string {
  const prefix = whoFedPrefix(input.title, input.kind)
  if (input.reminder === 1) return `${prefix} ${input.title} was due ${input.when} and is still open.`
  return `${prefix} Still not marked. ${input.title}. Due ${input.when}.`
}
