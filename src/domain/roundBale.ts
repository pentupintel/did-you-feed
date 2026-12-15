import { lowFeedTaskTitle, openLowFeedTask } from './lowFeedTask'
import type { RoundBaleField, Task } from './types'

/** Owner switch in Barn settings. Missing, null or anything but an explicit true keeps the button hidden. */
export function showsRoundBaleButton(value: boolean | null | undefined): boolean {
  return value === true
}

export const ROUND_BALE_TITLE = lowFeedTaskTitle('round_bale')
export const ROUND_BALE_SENT = 'Sent. Everyone was told a round bale is needed.'
export const ROUND_BALE_ALREADY = 'A round bale is already marked as needed.'
export const ROUND_BALE_GOT = 'Got round bale'

export function isRoundBaleKind(kind: string | null | undefined): boolean {
  return kind === 'round_bale'
}

/** One Need round bale chore at a time. A second tap while it is open adds nothing and sends nothing. */
export function roundBaleIsOpen(
  tasks: Task[],
  completions: { taskId: string; deletedAt?: string | null }[] = [],
): boolean {
  return Boolean(openLowFeedTask(tasks, 'round_bale', completions))
}

export const ROUND_BALE_MAX_FIELDS = 4
export const ROUND_BALE_LABEL_MAX = 30
export const ROUND_BALE_ANSWER_MAX = 80
export const ROUND_BALE_MAX_CHOICES = 8

/** One filled-in field. The label is kept with the answer, so renaming a field later never rewrites an old alert. */
export interface RoundBaleAnswer {
  label: string
  value: string
}

function clean(text: string, max: number): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max)
}

/** The typed choices of a pick list: trimmed, no blanks, no repeats, at most 8. */
export function readRoundBaleChoices(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const choice = clean(item, ROUND_BALE_LABEL_MAX)
    if (!choice || out.some((row) => row.toLowerCase() === choice.toLowerCase())) continue
    out.push(choice)
    if (out.length >= ROUND_BALE_MAX_CHOICES) break
  }
  return out
}

/**
 * The owner's fields for this barn: at most 4, no blank names, no repeated names.
 * A field with two or more choices is a pick list. Anything else is a plain text field.
 * A bare string (an older save) is a text field.
 */
export function readRoundBaleFields(value: unknown): RoundBaleField[] {
  if (!Array.isArray(value)) return []
  const out: RoundBaleField[] = []
  for (const item of value) {
    const raw = typeof item === 'string' ? { label: item, choices: [] } : (item as { label?: unknown; choices?: unknown } | null)
    if (!raw || typeof raw !== 'object' || typeof raw.label !== 'string') continue
    const label = clean(raw.label, ROUND_BALE_LABEL_MAX)
    if (!label || out.some((row) => row.label.toLowerCase() === label.toLowerCase())) continue
    const choices = readRoundBaleChoices(raw.choices)
    out.push({ label, choices: choices.length >= 2 ? choices : [] })
    if (out.length >= ROUND_BALE_MAX_FIELDS) break
  }
  return out
}

/** "Front field, Back field" typed by the owner becomes two choices. Commas or new lines split them. */
export function parseRoundBaleChoices(text: string): string[] {
  return readRoundBaleChoices(text.split(/[,\n]/))
}

export function planRoundBaleFieldAdd(
  fields: RoundBaleField[],
  name: string,
  choicesText = '',
): { fields: RoundBaleField[] } | { error: string } {
  const label = clean(name, ROUND_BALE_LABEL_MAX)
  if (!label) return { error: 'Type a name for the field.' }
  if (fields.length >= ROUND_BALE_MAX_FIELDS) return { error: 'That is the most fields, 4. Remove one to add another.' }
  if (fields.some((row) => row.label.toLowerCase() === label.toLowerCase())) return { error: 'You already have a field with that name.' }
  const choices = parseRoundBaleChoices(choicesText)
  if (choicesText.trim() && choices.length < 2) return { error: 'A pick list needs at least 2 choices. Separate them with commas.' }
  return { fields: [...fields, { label, choices }] }
}

export function planRoundBaleFieldRemove(fields: RoundBaleField[], label: string): RoundBaleField[] {
  return fields.filter((row) => row.label !== label)
}

/** What was typed or picked, matched to the barn's fields in order. Blank answers are left out, so a skipped sheet has none. */
export function buildRoundBaleAnswers(fields: RoundBaleField[], values: Record<string, string>): RoundBaleAnswer[] {
  const out: RoundBaleAnswer[] = []
  for (const field of readRoundBaleFields(fields)) {
    const value = clean(values[field.label] ?? '', ROUND_BALE_ANSWER_MAX)
    if (value) out.push({ label: field.label, value })
  }
  return out
}

/** Answers read back from a request or a saved alert. Same limits, whatever came in. */
export function readRoundBaleAnswers(value: unknown): RoundBaleAnswer[] {
  if (!Array.isArray(value)) return []
  const out: RoundBaleAnswer[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const row = item as { label?: unknown; value?: unknown }
    if (typeof row.label !== 'string' || typeof row.value !== 'string') continue
    const label = clean(row.label, ROUND_BALE_LABEL_MAX)
    const answer = clean(row.value, ROUND_BALE_ANSWER_MAX)
    if (!label || !answer) continue
    out.push({ label, value: answer })
    if (out.length >= ROUND_BALE_MAX_FIELDS) break
  }
  return out
}

/** "Which pasture: North field · How many: 2". Empty when nothing was filled in. */
export function roundBaleAnswersText(answers: RoundBaleAnswer[]): string {
  return answers.map((row) => `${row.label}: ${row.value}`).join(' · ')
}

/** WHO FED?? text for a still-open round bale: the filled-in fields in brackets. Other chores add nothing. */
export function roundBaleTail(task: { title: string; notes?: string | null }): string {
  if (task.title.trim().toLowerCase() !== ROUND_BALE_TITLE.toLowerCase()) return ''
  const notes = (task.notes ?? '').trim()
  return notes ? ` (${notes})` : ''
}
