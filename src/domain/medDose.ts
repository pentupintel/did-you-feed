/**
 * Medication dose as Amount + Unit. Stored in the existing tasks.dose text as "1 tablet" or "2.5 mL",
 * so no schema change is needed and older phones still read it. A dose that does not split cleanly
 * (older free text such as "2 tabs with breakfast") is kept and shown exactly as written.
 */
export const MED_DOSE_UNITS = [
  { id: 'tablet', one: 'tablet', many: 'tablets' },
  { id: 'capsule', one: 'capsule', many: 'capsules' },
  { id: 'scoop', one: 'scoop', many: 'scoops' },
  { id: 'mL', one: 'mL', many: 'mL' },
  { id: 'cc', one: 'cc', many: 'cc' },
  { id: 'g', one: 'g', many: 'g' },
  { id: 'oz', one: 'oz', many: 'oz' },
  { id: 'syringe', one: 'syringe', many: 'syringes' },
  { id: 'tube', one: 'tube', many: 'tubes' },
  { id: 'packet', one: 'packet', many: 'packets' },
  { id: 'drop', one: 'drop', many: 'drops' },
] as const

export const OTHER_UNIT = 'other'

const AMOUNT = /^(\d+(?:\.\d+)?|\.\d+|\d+\/\d+|\d+ \d+\/\d+|½|¼|¾)$/

export function doseAmountOk(amount: string): boolean {
  return AMOUNT.test(amount.trim())
}

function isOne(amount: string): boolean {
  const clean = amount.trim()
  return clean === '1' || clean === '1.0' || clean === '½' || clean === '¼' || clean === '¾' || /^\d+\/\d+$/.test(clean) && Number(clean.split('/')[0]) < Number(clean.split('/')[1]) || /^0?\.\d+$/.test(clean)
}

function unitById(id: string) {
  return MED_DOSE_UNITS.find((unit) => unit.id.toLowerCase() === id.toLowerCase()) ?? null
}

function unitByWord(word: string) {
  const clean = word.trim().toLowerCase()
  return MED_DOSE_UNITS.find((unit) => unit.one.toLowerCase() === clean || unit.many.toLowerCase() === clean) ?? null
}

/** "1 tablet", "2 tablets", "2.5 mL". */
export function formatDose(amount: string, unit: string): string {
  const known = unitById(unit)
  const word = known ? (isOne(amount) ? known.one : known.many) : unit.trim()
  return amount.trim() + ' ' + word
}

/** Fields for the editor. A dose that is not "<number> <one word>" is legacy text. */
export function startDose(dose: string | null | undefined): { amount: string; unit: string; other: string; legacy: string | null } {
  const text = (dose ?? '').trim()
  if (!text) return { amount: '', unit: '', other: '', legacy: null }
  const match = text.match(/^(\S+(?: \d+\/\d+)?)\s+([A-Za-z]+)$/)
  if (match && doseAmountOk(match[1]!)) {
    const known = unitByWord(match[2]!)
    if (known) return { amount: match[1]!, unit: known.id, other: '', legacy: null }
    return { amount: match[1]!, unit: OTHER_UNIT, other: match[2]!, legacy: null }
  }
  return { amount: '', unit: '', other: '', legacy: text }
}

/**
 * What a medication saves as its dose. New doses need both an amount and a unit.
 * An older free-text dose is kept as written when Amount and Unit are both left empty.
 */
export function planDose(input: { amount: string; unit: string; other: string; legacy: string | null }): { dose: string } | { error: string } {
  const amount = input.amount.trim()
  const unit = input.unit === OTHER_UNIT ? input.other.trim() : input.unit.trim()
  const unitPicked = input.unit === OTHER_UNIT ? Boolean(unit) : Boolean(unit)
  if (!amount && !input.unit && input.legacy) return { dose: input.legacy }
  if (!amount) return { error: 'Add the amount.' }
  if (!doseAmountOk(amount)) return { error: 'Use a number for the amount, like 1 or 0.5.' }
  if (!unitPicked) return { error: input.unit === OTHER_UNIT ? 'Type the unit.' : 'Pick a unit.' }
  if (input.unit === OTHER_UNIT && !/^[A-Za-z]{1,16}$/.test(unit)) return { error: 'Use one word for the unit, like puff.' }
  return { dose: formatDose(amount, unit) }
}
