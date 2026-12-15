import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { APP_VERSION } from './feedback'
import { gotFeedCompletionLine, roundBaleNames } from './gotFeed'
import { lowFeedNudgeDue, lowFeedTaskTitle, lowFeedKindFromTitle, lowFeedKindLabel, immediateLowFeedPush, barnFeedKinds, lowFeedButtonPlan, openLowFeedTask, planLowFeedToggle, readLowFeedKind, LOW_FEED_KINDS } from './lowFeedTask'
import { buildRoundBaleAnswers, parseRoundBaleChoices, planRoundBaleFieldAdd, planRoundBaleFieldRemove, readRoundBaleAnswers, readRoundBaleFields, ROUND_BALE_GOT, ROUND_BALE_TITLE, roundBaleAnswersText, roundBaleIsOpen, roundBaleTail, showsRoundBaleButton } from './roundBale'
import { lowFeedRequestBody } from './lowFeedDelivery'
import { openChoreKeys } from './alerts'
import { buildDemo } from './demo'
import { buildToday } from './schedule'
import type { Completion, Snapshot } from './types'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const code = (sql: string) => sql.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n')

function plan(on: boolean, tasks: Parameters<typeof planLowFeedToggle>[0]['tasks'] = [], completions: { taskId: string }[] = []) {
  return planLowFeedToggle({ tasks, kind: 'round_bale', on, today: '2026-12-16', now: '2026-12-16T12:00:00Z', deviceId: 'd', id: 't-bale', completions })
}

describe('Need round bale is a low-feed kind', () => {
  it('has its own title and label, and reads back from a title', () => {
    expect(lowFeedTaskTitle('round_bale')).toBe('Need round bale')
    expect(ROUND_BALE_TITLE).toBe('Need round bale')
    expect(lowFeedKindFromTitle('Need round bale')).toBe('round_bale')
    expect(lowFeedKindFromTitle('  need ROUND bale ')).toBe('round_bale')
    expect(readLowFeedKind('round_bale')).toBe('round_bale')
    expect(lowFeedKindLabel('round_bale')).toBe('Round bale')
  })
  it('keeps the animal feed kinds as they were', () => {
    expect(lowFeedTaskTitle('horse')).toBe('Low on horse feed')
    expect(lowFeedTaskTitle('chicken')).toBe('Low on chicken feed')
    expect(lowFeedKindFromTitle('Low on pig feed')).toBe('pig')
    expect(readLowFeedKind('goat')).toBeNull()
    expect(LOW_FEED_KINDS.slice(0, 5)).toEqual(['horse', 'cow', 'donkey', 'pig', 'chicken'])
  })
  it('never becomes an animal type, so the Low on feed chooser is unchanged', () => {
    const kinds = barnFeedKinds([{ type: 'horse' }, { type: 'cow' }])
    expect(kinds).toEqual(['horse', 'cow'])
    expect(kinds).not.toContain('round_bale')
    expect(lowFeedButtonPlan(['horse'])).toEqual({ mode: 'direct', kind: 'horse' })
  })
  it('pushes right away the first time, with the Reported by line', () => {
    const now = new Date('2026-12-16T12:00:00Z')
    const first = immediateLowFeedPush({ created: true, kind: 'round_bale', reporterName: 'Allison Smith', lastPushedAt: null, now })
    expect(first).toEqual({ push: true, title: 'Need round bale', body: 'Reported by Allison' })
    const anon = immediateLowFeedPush({ created: true, kind: 'round_bale', reporterName: '', lastPushedAt: null, now })
    expect(anon.body).toBe('Round bale needed')
    const soon = immediateLowFeedPush({ created: true, kind: 'round_bale', reporterName: 'A', lastPushedAt: '2026-12-16T11:45:00Z', now })
    expect(soon.push).toBe(false)
  })
})

describe('the chore', () => {
  it('saves one care chore with alerts on, like Low on feed', () => {
    const saved = plan(true).save
    expect(saved?.title).toBe('Need round bale')
    expect(saved?.kind).toBe('care')
    expect(saved?.alerts).toBe(true)
    expect(saved?.horseIds).toEqual([])
    expect(saved?.repeat).toEqual({ type: 'once' })
  })
  it('does not add a second one while the first is open', () => {
    const first = plan(true).save!
    expect(plan(true, [first]).save).toBeNull()
    expect(roundBaleIsOpen([first])).toBe(true)
    expect(openLowFeedTask([first], 'round_bale')?.id).toBe('t-bale')
  })
  it('is closed once it is checked off, and a new tap opens a new one', () => {
    const first = plan(true).save!
    expect(roundBaleIsOpen([first], [{ taskId: first.id }])).toBe(false)
    expect(plan(true, [first], [{ taskId: first.id }]).save?.title).toBe('Need round bale')
  })
  it('is not mixed up with an open Low on horse feed chore', () => {
    const horse = planLowFeedToggle({ tasks: [], kind: 'horse', on: true, today: '2026-12-16', now: '2026-12-16T12:00:00Z', deviceId: 'd', id: 't-horse' }).save!
    expect(roundBaleIsOpen([horse])).toBe(false)
    expect(plan(true, [horse]).save?.id).toBe('t-bale')
  })
  it('is a Still open row (the bell) only while it is open', () => {
    const now = new Date(2026, 11, 2, 20, 0, 0)
    const demo = buildDemo(now, 'owner-phone')
    const bale = { ...planLowFeedToggle({ tasks: [], kind: 'round_bale', on: true, today: '2026-12-02', now: now.toISOString(), deviceId: 'owner-phone', id: 'bale-1' }).save! }
    const keysOf = (snap: Snapshot) => openChoreKeys(buildToday(snap, now))
    const open: Snapshot = { ...demo, tasks: [...demo.tasks, bale] }
    expect(keysOf(open).has('bale-1:2026-12-02')).toBe(true)
    const done: Snapshot = {
      ...open,
      completions: [
        ...open.completions,
        { id: 'c-bale', taskId: 'bale-1', date: '2026-12-02', horseIds: [], titleSnapshot: bale.title, kindSnapshot: 'care', horseNamesSnapshot: ['Whole barn'], waterFilled: false, stallsCleaned: false, chips: [], note: '', doseLogged: false, doseSnapshot: null, medDay: null, medTotal: null, personId: null, personNameSnapshot: 'Allison', createdAt: now.toISOString(), updatedAt: now.toISOString(), deletedAt: null, syncStatus: 'local', deviceId: 'owner-phone' } as Completion,
      ],
    }
    expect(keysOf(done).has('bale-1:2026-12-02')).toBe(false)
  })
  it('gets the same 24-hour nudge as Low on feed', () => {
    const base = { title: 'Need round bale', createdAt: '2026-12-15T12:00:00Z', lastNudgedAt: null, deletedAt: null, completed: false, paused: false }
    expect(lowFeedNudgeDue({ ...base, now: new Date('2026-12-16T13:00:00Z') })).toBe(true)
    expect(lowFeedNudgeDue({ ...base, now: new Date('2026-12-15T13:00:00Z') })).toBe(false)
    expect(lowFeedNudgeDue({ ...base, completed: true, now: new Date('2026-12-16T13:00:00Z') })).toBe(false)
  })
})

describe('Got round bale', () => {
  it('names the done line and has no animal list', () => {
    expect(ROUND_BALE_GOT).toBe('Got round bale')
    expect(gotFeedCompletionLine({ title: 'Need round bale', animals: ['Whole barn'], feeds: [], who: 'Allison', when: '8:00 AM' })).toBe('Got round bale')
    expect(gotFeedCompletionLine({ title: 'Low on horse feed', animals: ['Charlie'], feeds: [], who: 'A', when: '8:00 AM' })).toBe('Got feed · Charlie')
    expect(roundBaleNames()).toBe('Barn')
  })
})

describe('the owner switch', () => {
  it('is off unless it is exactly true', () => {
    expect(showsRoundBaleButton(true)).toBe(true)
    expect(showsRoundBaleButton(false)).toBe(false)
    expect(showsRoundBaleButton(null)).toBe(false)
    expect(showsRoundBaleButton(undefined)).toBe(false)
  })
  it('Today shows the button only when the switch is on, and only to people who can write', () => {
    const today = read('../screens/Today.tsx')
    expect(today).toContain('showsRoundBaleButton(snap.settings.roundBaleButton)')
    expect(today).toContain('{roundBaleOn ? (')
    expect(today.indexOf('{canWrite ? (\n          <div className={roundBaleOn')).toBeGreaterThan(0)
    expect(today).toContain('Need round bale</span>')
  })
  it('Barn settings has the switch for owners and co-owners (Barn setup is closed to everyone else)', () => {
    const setup = read('../screens/BarnSetup.tsx')
    expect(setup).toContain('label="Need round bale button"')
    expect(setup).toContain('saveRoundBaleButton(on)')
    expect(setup).toContain('canWrite && canEditAnimalCare(')
    const remote = read('../data/remote.ts')
    expect(remote).toMatch(/async function saveRoundBale\([\s\S]*?canEditAnimalCare/)
    expect(remote).toContain('export async function saveRoundBaleFields')
  })
})

describe('the migration', () => {
  const sql = code(read('../../supabase/migrations/20261215190000_round_bale_button.sql'))
  it('adds one column, off by default, and changes no data', () => {
    expect(sql).toContain('add column if not exists round_bale_button boolean not null default false')
    expect(sql).not.toMatch(/\bupdate\s+public\./i)
    expect(sql).not.toMatch(/\bdelete\s+from\b/i)
    expect(sql).not.toMatch(/\bdrop\s+(table|column)\b/i)
    expect(sql).not.toMatch(/\bupdate\s+public\.barns/i)
    expect(sql).toContain("add column if not exists round_bale_fields jsonb not null default '[]'::jsonb")
    expect(sql).toContain('jsonb_array_length(round_bale_fields) <= 4')
  })
  it('lets a co-owner flip only that switch or the water switch, nothing else', () => {
    expect(sql).toContain('new.round_bale_button is distinct from old.round_bale_button')
    for (const col of ['name', 'owner_id', 'plan', 'subscription_status', 'timezone', 'alerts_enabled_at', 'deleted_at', 'created_at']) {
      expect(sql).toContain(`new.${col} is not distinct from old.${col}`)
    }
    expect(sql).toContain("raise exception 'Only the barn owner can change that'")
  })
})

describe('the edge functions and the build', () => {
  it('both functions share the one list of kinds, so redeploying them is the whole server change', () => {
    expect(read('../../supabase/functions/low-feed/index.ts')).toContain("from '../../../src/domain/lowFeedTask.ts'")
    expect(read('../../supabase/functions/dispatch-alerts/index.ts')).toContain("from '../../../src/domain/lowFeedTask.ts'")
  })
  it('is build 129', () => {
    expect(APP_VERSION).toBe('did-you-feed-129')
    expect(JSON.parse(read('../../public/version.json')).build).toBe('did-you-feed-129')
    expect(read('../../vite.config.ts')).toContain("cacheId: 'did-you-feed-129'")
  })
})

describe('owner-named fields', () => {
  const home = [{ label: 'Which field?', choices: ['Front field', 'Back field'] }]
  it('seeds Home the way the SQL does: one pick list with two choices', () => {
    const seeded = readRoundBaleFields(JSON.parse('[{"label":"Which field?","choices":["Front field","Back field"]}]'))
    expect(seeded).toEqual(home)
  })
  it('reads up to 4 fields, trims, drops blanks and repeats, and treats a bare string as typing', () => {
    const fields = readRoundBaleFields(['  Which pasture ', '', 'which PASTURE', { label: 'How many' }, { label: 'Hay', choices: ['Only one'] }, 'E', 'F'])
    expect(fields.map((f) => f.label)).toEqual(['Which pasture', 'How many', 'Hay', 'E'])
    expect(fields[2]!.choices).toEqual([])
    expect(readRoundBaleFields('nope')).toEqual([])
    expect(readRoundBaleFields(null)).toEqual([])
  })
  it('adds a typed field or a pick list, and stops at 4', () => {
    const typed = planRoundBaleFieldAdd([], 'How many')
    expect(typed).toEqual({ fields: [{ label: 'How many', choices: [] }] })
    const list = planRoundBaleFieldAdd([], 'Which field?', 'Front field, Back field\nNorth')
    expect(list).toEqual({ fields: [{ label: 'Which field?', choices: ['Front field', 'Back field', 'North'] }] })
    expect(planRoundBaleFieldAdd([], 'Which field?', 'Only one')).toHaveProperty('error')
    expect(planRoundBaleFieldAdd([], '   ')).toHaveProperty('error')
    const four = ['A', 'B', 'C', 'D'].map((label) => ({ label, choices: [] }))
    expect(planRoundBaleFieldAdd(four, 'E')).toHaveProperty('error')
    expect(planRoundBaleFieldAdd(four.slice(0, 1), 'a')).toHaveProperty('error')
    expect(parseRoundBaleChoices('a, b ,, A')).toEqual(['a', 'b'])
  })
  it('removes a field by name', () => {
    expect(planRoundBaleFieldRemove(home, 'Which field?')).toEqual([])
  })
  it('keeps only answers that were filled in, in field order, with the label beside each', () => {
    const fields = [...home, { label: 'How many', choices: [] }]
    expect(buildRoundBaleAnswers(fields, {})).toEqual([])
    expect(buildRoundBaleAnswers(fields, { 'How many': ' 2 ', 'Which field?': 'Back field' })).toEqual([
      { label: 'Which field?', value: 'Back field' },
      { label: 'How many', value: '2' },
    ])
  })
  it('shows the answers on the alert and in the bell', () => {
    const answers = [{ label: 'Which field?', value: 'Back field' }, { label: 'How many', value: '2' }]
    expect(roundBaleAnswersText(answers)).toBe('Which field?: Back field · How many: 2')
    const now = new Date('2026-12-16T12:00:00Z')
    const push = immediateLowFeedPush({ created: true, kind: 'round_bale', reporterName: 'Allison', lastPushedAt: null, now, answersText: roundBaleAnswersText(answers) })
    expect(push.body).toBe('Reported by Allison · Which field?: Back field · How many: 2')
    const plain = immediateLowFeedPush({ created: true, kind: 'round_bale', reporterName: 'Allison', lastPushedAt: null, now, answersText: '' })
    expect(plain.body).toBe('Reported by Allison')
    // answers never leak into the other kinds
    expect(immediateLowFeedPush({ created: true, kind: 'horse', reporterName: 'A', lastPushedAt: null, now, answersText: 'x: y' }).body).toBe('Reported by A')
    expect(roundBaleTail({ title: 'Need round bale', notes: 'Which field?: Back field' })).toBe(' (Which field?: Back field)')
    expect(roundBaleTail({ title: 'Need round bale', notes: '' })).toBe('')
    expect(roundBaleTail({ title: 'Morning feed', notes: 'x' })).toBe('')
    expect(roundBaleNames('Which field?: Back field')).toBe('Which field?: Back field')
    expect(roundBaleNames('')).toBe('Barn')
  })
  it('reads answers off a request with the same limits', () => {
    const raw = [{ label: 'A', value: 'x' }, { label: 'B', value: '' }, { label: 5, value: 'x' }, ...Array.from({ length: 6 }, (_, n) => ({ label: 'L' + n, value: 'v' }))]
    expect(readRoundBaleAnswers(raw).length).toBe(4)
    expect(readRoundBaleAnswers('x')).toEqual([])
    expect(readRoundBaleAnswers([{ label: 'A', value: 'v'.repeat(200) }])[0]!.value.length).toBe(80)
  })
  it('sends answers to the server only when there are some', () => {
    const base = { reportId: 'r', barnId: 'b', kind: 'round_bale', picks: [] }
    expect(lowFeedRequestBody(base)).toEqual(base)
    expect(lowFeedRequestBody({ ...base, answers: [] })).toEqual(base)
    expect(lowFeedRequestBody({ ...base, answers: [{ label: 'A', value: 'x' }] }).answers).toEqual([{ label: 'A', value: 'x' }])
  })
  it('the sheet has Back, a skip, a pick list and a typed box; Today opens it only when fields exist', () => {
    const sheet = read('../ui/RoundBaleSheet.tsx')
    expect(sheet).toContain('<BackButton label="Back"')
    expect(sheet).toContain('Skip and send')
    expect(sheet).toContain("className={values[field.label] === choice ? 'chip on' : 'chip'}")
    const today = read('../screens/Today.tsx')
    expect(today).toContain('roundBaleFields.length === 0 || roundBaleIsOpen(')
    const edge = read('../../supabase/functions/low-feed/index.ts')
    expect(edge).toContain('readRoundBaleAnswers(body.answers)')
  })
})
