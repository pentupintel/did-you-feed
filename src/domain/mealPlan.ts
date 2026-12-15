export interface MealPortion {
  lineId: string
  name: string
  amount: string
  unit: string
  prep: string
}

/** What this horse gets at this meal. Blank amount stays blank. */
export function portionForLine(input: {
  lineId: string
  name: string
  amount: string
  unit: string
  prep: string
}): MealPortion {
  return {
    lineId: input.lineId,
    name: input.name.trim(),
    amount: input.amount.trim(),
    unit: input.unit.trim(),
    prep: input.prep.trim(),
  }
}

export function portionLabel(portion: MealPortion): string {
  const amount = [portion.amount, portion.unit].filter(Boolean).join(' ')
  return [portion.name, amount, portion.prep].filter(Boolean).join(' · ')
}

export function accessChangeError(input: {
  isPrimaryOwner: boolean
  role: 'helper' | 'sitter' | 'co_owner'
  endsOn: string
}): string | null {
  if (input.isPrimaryOwner) return 'The barn owner stays the owner.'
  if (input.role === 'sitter' && input.endsOn.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(input.endsOn.trim())) {
    return 'Use a real end date, or leave it open.'
  }
  if (input.role !== 'sitter' && input.endsOn.trim()) return 'An end date is for a sitter.'
  return null
}
