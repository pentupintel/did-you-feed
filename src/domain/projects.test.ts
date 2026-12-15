import { describe, expect, it } from 'vitest'
import {
  canDeleteProject,
  canEditProject,
  canMarkDone,
  finishedBy,
  finishedProjects,
  openProjects,
  planDone,
  planDrop,
  planProjectAdd,
  planProjectEdit,
  planProjectRemove,
  planSignUp,
  projectChangeAllowed,
  signedUpLabel,
  signupChangeAllowed,
} from './projects'
import type { Project, ProjectSignup } from './types'

const now = '2026-12-13T15:00:00.000Z'
const stamp = { now, deviceId: 'd1' }

function project(partial: Partial<Project> = {}): Project {
  return {
    id: 'pr1', title: 'Fix the back fence', details: '', dueDate: null, needed: 3,
    authorId: 'addy', authorName: 'Addy', doneAt: null, doneById: null, doneByName: null, doneNote: '',
    createdAt: now, updatedAt: now, deletedAt: null, syncStatus: 'local', deviceId: 'd1', ...partial,
  }
}

function signup(id: string, userId: string, partial: Partial<ProjectSignup> = {}): ProjectSignup {
  return { id, projectId: 'pr1', userId, personName: userId, createdAt: now + id, updatedAt: now, deletedAt: null, syncStatus: 'local', deviceId: 'd1', ...partial }
}

describe('projects', () => {
  it('count signed-up people, ignoring those who dropped off', () => {
    const rows = [signup('1', 'jo'), signup('2', 'sam'), signup('3', 'lee', { deletedAt: now })]
    expect(signedUpLabel(project(), rows)).toBe('2 of 3 signed up')
  })

  it('only an owner or co-owner posts, and the author is stamped', () => {
    const draft = { title: 'Clean tack room', details: '', dueDate: '', needed: '2' }
    const helper = planProjectAdd({ ...stamp, draft, id: 'x', authorId: 'jo', authorName: 'Jo', role: 'helper' })
    expect('error' in helper).toBe(true)
    const owner = planProjectAdd({ ...stamp, draft, id: 'x', authorId: 'addy', authorName: 'Addy', role: 'owner' })
    expect('row' in owner && owner.row.needed).toBe(2)
    expect('error' in planProjectAdd({ ...stamp, draft: { ...draft, title: ' ' }, id: 'x', authorId: 'addy', authorName: 'Addy', role: 'owner' })).toBe(true)
    expect('error' in planProjectAdd({ ...stamp, draft: { ...draft, needed: '0' }, id: 'x', authorId: 'addy', authorName: 'Addy', role: 'owner' })).toBe(true)
  })

  it('the author edits their words; nobody else does; not once finished', () => {
    expect(canEditProject(project(), 'addy')).toBe(true)
    expect(canEditProject(project(), 'jo')).toBe(false)
    expect(canEditProject(project({ doneAt: now }), 'addy')).toBe(false)
    const draft = { title: 'Fix the fence', details: 'Bring gloves', dueDate: '2026-12-20', needed: '4' }
    const edit = planProjectEdit({ ...stamp, existing: project(), draft, userId: 'addy' })
    expect('row' in edit && edit.row.needed).toBe(4)
    expect('error' in planProjectEdit({ ...stamp, existing: project(), draft, userId: 'jo' })).toBe(true)
  })

  it('only an owner or co-owner removes', () => {
    expect(canDeleteProject('helper')).toBe(false)
    expect(canDeleteProject('helper', true)).toBe(true)
    expect('error' in planProjectRemove({ ...stamp, existing: project(), role: 'helper' })).toBe(true)
    const gone = planProjectRemove({ ...stamp, existing: project(), role: 'owner' })
    expect('row' in gone && gone.row.deletedAt).toBe(now)
  })

  it('sign up once, up to the number needed, and get the same row back after dropping', () => {
    const p = project({ needed: 2 })
    const first = planSignUp({ ...stamp, project: p, signups: [], userId: 'jo', personName: 'Jo', id: 'a' })
    expect('row' in first && first.row.id).toBe('a')
    const rows = [signup('a', 'jo')]
    expect('error' in planSignUp({ ...stamp, project: p, signups: rows, userId: 'jo', personName: 'Jo', id: 'b' })).toBe(true)
    const full = [signup('a', 'jo'), signup('b', 'sam')]
    expect('error' in planSignUp({ ...stamp, project: p, signups: full, userId: 'lee', personName: 'Lee', id: 'c' })).toBe(true)
    const dropped = [signup('a', 'jo', { deletedAt: now })]
    const back = planSignUp({ ...stamp, project: p, signups: dropped, userId: 'jo', personName: 'Jo', id: 'z' })
    expect('row' in back && back.row.id).toBe('a')
    expect('row' in back && back.row.deletedAt).toBe(null)
  })

  it('dropping off clears only your own name', () => {
    const rows = [signup('a', 'jo'), signup('b', 'sam')]
    const drop = planDrop({ ...stamp, project: project(), signups: rows, userId: 'jo' })
    expect('row' in drop && drop.row.id).toBe('a')
    expect('error' in planDrop({ ...stamp, project: project(), signups: rows, userId: 'lee' })).toBe(true)
    expect('error' in planDrop({ ...stamp, project: project({ doneAt: now }), signups: rows, userId: 'jo' })).toBe(true)
  })

  it('done: anyone signed up or an owner. Others cannot', () => {
    const rows = [signup('a', 'jo')]
    expect(canMarkDone(project(), rows, { role: 'helper', userId: 'jo' })).toBe(true)
    expect(canMarkDone(project(), rows, { role: 'helper', userId: 'sam' })).toBe(false)
    expect(canMarkDone(project(), rows, { role: 'helper', coOwner: true, userId: 'sam' })).toBe(true)
    expect(canMarkDone(project(), rows, { role: 'owner', userId: 'addy' })).toBe(true)
    expect(canMarkDone(project({ doneAt: now }), rows, { role: 'owner', userId: 'addy' })).toBe(false)
    const done = planDone({ ...stamp, project: project(), signups: rows, who: { role: 'helper', userId: 'jo' }, personName: 'Jo', note: ' Posts set ' })
    expect('row' in done && done.row.doneNote).toBe('Posts set')
    expect('row' in done && done.row.doneByName).toBe('Jo')
  })

  it('open and finished lists, with who did it', () => {
    const a = project({ id: 'a', dueDate: '2026-12-20' })
    const b = project({ id: 'b', dueDate: '2026-12-15' })
    const c = project({ id: 'c' })
    const d = project({ id: 'd', doneAt: now, doneByName: 'Jo' })
    const e = project({ id: 'e', deletedAt: now })
    expect(openProjects([a, b, c, d, e]).map((p) => p.id)).toEqual(['b', 'a', 'c'])
    expect(finishedProjects([a, d, e]).map((p) => p.id)).toEqual(['d'])
    expect(finishedBy(d, [])).toBe('Jo')
    expect(finishedBy(d, [{ ...signup('1', 'jo'), projectId: 'd', personName: 'Jo' }, { ...signup('2', 'sam'), projectId: 'd', personName: 'Sam' }])).toBe('Jo and Sam')
  })

  it('the phone-side check mirrors those rules', () => {
    const owner = { role: 'owner' as const, userId: 'addy' }
    const helper = { role: 'helper' as const, userId: 'jo' }
    expect(projectChangeAllowed({ prior: null, next: project(), who: owner, signups: [], canWrite: true })).toBe(true)
    expect(projectChangeAllowed({ prior: null, next: project({ authorId: 'jo' }), who: helper, signups: [], canWrite: true })).toBe(false)
    expect(projectChangeAllowed({ prior: project(), next: project({ deletedAt: now }), who: helper, signups: [], canWrite: true })).toBe(false)
    expect(projectChangeAllowed({ prior: project(), next: project({ deletedAt: now }), who: owner, signups: [], canWrite: true })).toBe(true)
    expect(projectChangeAllowed({ prior: project(), next: project({ doneAt: now }), who: helper, signups: [signup('a', 'jo')], canWrite: true })).toBe(true)
    expect(projectChangeAllowed({ prior: project(), next: project({ doneAt: now, title: 'Other' }), who: helper, signups: [signup('a', 'jo')], canWrite: true })).toBe(false)
    expect(projectChangeAllowed({ prior: project(), next: project({ title: 'Other' }), who: helper, signups: [], canWrite: true })).toBe(false)
    expect(projectChangeAllowed({ prior: project(), next: project({ title: 'Other' }), who: owner, signups: [], canWrite: false })).toBe(false)
    const p = project({ needed: 1 })
    expect(signupChangeAllowed({ prior: null, next: signup('a', 'jo'), project: p, signups: [], userId: 'jo', canWrite: true })).toBe(true)
    expect(signupChangeAllowed({ prior: null, next: signup('a', 'sam'), project: p, signups: [], userId: 'jo', canWrite: true })).toBe(false)
    expect(signupChangeAllowed({ prior: null, next: signup('b', 'jo'), project: p, signups: [signup('a', 'sam')], userId: 'jo', canWrite: true })).toBe(false)
  })
})
