/**
 * Older feeding rows (and some feed lines) keep the whole instruction in one text field,
 * e.g. "[feed] Senior · 1 scoop" with blank amount and unit. This splits that text only when
 * the answer is certain. Anything with AM/PM, two amounts, or an unknown unit is "ambiguous":
 * it is never guessed, it stays exactly as written, and it is flagged for the owner to check.
 * The SQL in sql/meal_items_convert_20261214.sql mirrors these rules.
 */
export const FEED_UNITS = [
  'scoop', 'scoops', 'qt', 'qts', 'quart', 'quarts', 'cup', 'cups', 'flake', 'flakes', 'lb', 'lbs',
  'pound', 'pounds', 'oz', 'g', 'kg', 'ml', 'cc', 'tbsp', 'tsp', 'handful', 'handfuls', 'tablet', 'tablets',
  'scoopful', 'scoopfuls', 'can', 'cans', 'pinch', 'tube', 'tubes', 'syringe', 'syringes', 'packet', 'packets',
] as const

const UNIT_SET = new Set<string>(FEED_UNITS)
const NUM = String.raw`(?:\d+(?:\.\d+)?|\.\d+|\d+/\d+|\d+ \d+/\d+|½|¼|¾)`
const AMOUNT_UNIT = new RegExp('^(' + NUM + ')\\s*([A-Za-z]+)\\.?(?:\\s*[,(·]\\s*(.*?)\\)?)?$')
const UNIT_OF_NAME = new RegExp('^(' + NUM + ')\\s+([A-Za-z]+)\\s+(?:of\\s+)?(.+)$')

export type FeedSplit =
  | { status: 'clear'; name: string; amount: string; unit: string; prep: string }
  | { status: 'ambiguous'; text: string; reason: 'am-pm' | 'several-amounts' | 'unknown-unit' | 'no-name' }
  | { status: 'plain'; name: string }

export function stripFeedTag(text: string): string {
  return text.trim().replace(/^\[(feed|hay|supplement|medication)\]\s*/i, '').trim()
}

function amountCount(text: string): number {
  return (text.match(/(?:\d+(?:\.\d+)?|½|¼|¾)/g) ?? []).length
}

export function splitFeedInstruction(raw: string): FeedSplit {
  const text = stripFeedTag(raw)
  if (!text) return { status: 'plain', name: '' }
  if (/\b(am|pm)\b/i.test(text)) return { status: 'ambiguous', text, reason: 'am-pm' }
  const count = amountCount(text)
  if (count === 0) return { status: 'plain', name: text }
  if (count > 1 && !/\d+ \d+\/\d+|\d+\/\d+/.test(text)) return { status: 'ambiguous', text, reason: 'several-amounts' }
  let name = ''
  let rest = ''
  const dot = text.lastIndexOf(' · ')
  const colon = text.indexOf(':')
  if (dot > 0) {
    name = text.slice(0, dot).trim()
    rest = text.slice(dot + 3).trim()
  } else if (colon > 0) {
    name = text.slice(0, colon).trim()
    rest = text.slice(colon + 1).trim()
  } else {
    const flipped = text.match(UNIT_OF_NAME)
    if (flipped && UNIT_SET.has(flipped[2]!.toLowerCase())) {
      return { status: 'clear', name: flipped[3]!.trim(), amount: flipped[1]!, unit: flipped[2]!, prep: '' }
    }
    return { status: 'ambiguous', text, reason: flipped ? 'unknown-unit' : 'no-name' }
  }
  if (!name || amountCount(name) > 0) return { status: 'ambiguous', text, reason: 'no-name' }
  const match = rest.match(AMOUNT_UNIT)
  if (!match) return { status: 'ambiguous', text, reason: 'unknown-unit' }
  if (!UNIT_SET.has(match[2]!.toLowerCase())) return { status: 'ambiguous', text, reason: 'unknown-unit' }
  return { status: 'clear', name, amount: match[1]!, unit: match[2]!, prep: (match[3] ?? '').trim() }
}

/** A saved meal row that keeps a whole, unclear instruction in its name. Shown as written, flagged. */
export function mealNeedsReview(row: { name: string; amount: string; unit: string }): boolean {
  if (row.amount.trim() || row.unit.trim()) return false
  return splitFeedInstruction(row.name).status === 'ambiguous'
}

/** Fields for an older row: split when certain, otherwise unchanged. */
export function cleanMealFields<T extends { name: string; amount: string; unit: string; prep: string }>(row: T): T {
  if (row.amount.trim() || row.unit.trim()) return row
  const split = splitFeedInstruction(row.name)
  if (split.status !== 'clear') return row
  return { ...row, name: split.name, amount: split.amount, unit: split.unit, prep: row.prep.trim() || split.prep }
}

/** The feed's name alone, for a per-feeding row: "Senior", "Timothy hay". Falls back to the text as written. */
export function feedNameOnly(raw: string): string {
  const split = splitFeedInstruction(raw)
  if (split.status === 'clear') return split.name
  const text = stripFeedTag(raw)
  const dot = text.lastIndexOf(' · ')
  if (dot > 0) return text.slice(0, dot).trim()
  const colon = text.indexOf(':')
  if (colon > 0 && !/[0-9½¼¾]/.test(text.slice(0, colon))) return text.slice(0, colon).trim()
  return text
}

export const CHECK_AMOUNT_NOTE = 'owner: check amount for this feeding'
