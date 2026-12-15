import { canEditAnimalCare, type BarnRole } from './memberAccess'
import type { Project, ProjectSignup } from './types'

export const PROJECT_TITLE_MAX = 120
export const PROJECT_DETAILS_MAX = 2000
export const PROJECT_NOTE_MAX = 1000
export const PROJECT_NEEDED_MAX = 50

export interface Who {
  role: BarnRole
  coOwner?: boolean | null
  userId: string | null
}

interface Stamp {
  now: string
  deviceId: string
}

/** Owner or co-owner posts projects and removes them. */
export function canPostProject(role: BarnRole, coOwner?: boolean | null): boolean {
  return canEditAnimalCare(role, coOwner)
}

export function canDeleteProject(role: BarnRole, coOwner?: boolean | null): boolean {
  return canEditAnimalCare(role, coOwner)
}

/** The author changes their own words. Nobody else does. */
export function canEditProject(project: Project, userId: string | null): boolean {
  return Boolean(userId && project.authorId && project.authorId === userId && !project.deletedAt && !project.doneAt)
}

export function liveSignups(signups: ProjectSignup[] | undefined, projectId: string): ProjectSignup[] {
  return (signups ?? [])
    .filter((row) => row.projectId === projectId && !row.deletedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

export function isSignedUp(signups: ProjectSignup[] | undefined, projectId: string, userId: string | null): boolean {
  if (!userId) return false
  return liveSignups(signups, projectId).some((row) => row.userId === userId)
}

export function isFull(project: Project, signups: ProjectSignup[] | undefined): boolean {
  return liveSignups(signups, project.id).length >= project.needed
}

/** "2 of 3 signed up" */
export function signedUpLabel(project: Project, signups: ProjectSignup[] | undefined): string {
  const count = liveSignups(signups, project.id).length
  return `${count} of ${project.needed} signed up`
}

export function openProjects(projects: Project[] | undefined): Project[] {
  return (projects ?? [])
    .filter((row) => !row.deletedAt && !row.doneAt)
    .sort((a, b) => {
      // Due soonest first. No due date goes after the dated ones. Then newest first.
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate)
      if (a.dueDate && !b.dueDate) return -1
      if (!a.dueDate && b.dueDate) return 1
      return b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)
    })
}

export function finishedProjects(projects: Project[] | undefined): Project[] {
  return (projects ?? [])
    .filter((row) => !row.deletedAt && row.doneAt)
    .sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? '') || a.id.localeCompare(b.id))
}

/** Whoever put their name on it, in the order they signed up. */
export function nameList(signups: ProjectSignup[] | undefined, projectId: string): string[] {
  return liveSignups(signups, projectId).map((row) => row.personName)
}

/** "Jordan, Sam and Lee" */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

export function isOverdue(project: Project, today: string): boolean {
  return Boolean(project.dueDate && !project.doneAt && project.dueDate < today)
}

export function canMarkDone(project: Project, signups: ProjectSignup[] | undefined, who: Who): boolean {
  if (project.deletedAt || project.doneAt) return false
  if (canEditAnimalCare(who.role, who.coOwner)) return true
  return isSignedUp(signups, project.id, who.userId)
}

export function cleanNeeded(value: string | number): number {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n) || n < 1) return 1
  return Math.min(n, PROJECT_NEEDED_MAX)
}

export interface ProjectDraft {
  title: string
  details: string
  dueDate: string
  needed: string
}

export function projectDraftError(draft: ProjectDraft): string | null {
  if (!draft.title.trim()) return 'Give the project a title.'
  if (draft.title.trim().length > PROJECT_TITLE_MAX) return 'That title is too long.'
  if (draft.details.length > PROJECT_DETAILS_MAX) return 'The details are too long.'
  if (draft.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(draft.dueDate)) return 'Pick a real due date, or leave it empty.'
  const needed = Number(draft.needed)
  if (!Number.isInteger(needed) || needed < 1) return 'Say how many people are needed.'
  if (needed > PROJECT_NEEDED_MAX) return `Most projects need ${PROJECT_NEEDED_MAX} people or fewer.`
  return null
}

export function planProjectAdd(input: { draft: ProjectDraft; id: string; authorId: string | null; authorName: string; role: BarnRole; coOwner?: boolean | null } & Stamp): { row: Project } | { error: string } {
  if (!canPostProject(input.role, input.coOwner)) return { error: 'Only the owner or a co-owner can post a project.' }
  const error = projectDraftError(input.draft)
  if (error) return { error }
  return {
    row: {
      id: input.id,
      title: input.draft.title.trim(),
      details: input.draft.details.trim(),
      dueDate: input.draft.dueDate || null,
      needed: cleanNeeded(input.draft.needed),
      authorId: input.authorId,
      authorName: input.authorName,
      doneAt: null,
      doneById: null,
      doneByName: null,
      doneNote: '',
      createdAt: input.now,
      updatedAt: input.now,
      deletedAt: null,
      syncStatus: 'local',
      deviceId: input.deviceId,
    },
  }
}

export function planProjectEdit(input: { existing: Project; draft: ProjectDraft; userId: string | null } & Stamp): { row: Project } | { error: string } {
  if (!canEditProject(input.existing, input.userId)) return { error: 'Only the person who posted this can change its words.' }
  const error = projectDraftError(input.draft)
  if (error) return { error }
  return {
    row: {
      ...input.existing,
      title: input.draft.title.trim(),
      details: input.draft.details.trim(),
      dueDate: input.draft.dueDate || null,
      needed: cleanNeeded(input.draft.needed),
      updatedAt: input.now,
      syncStatus: 'local',
    },
  }
}

export function planProjectRemove(input: { existing: Project; role: BarnRole; coOwner?: boolean | null } & Stamp): { row: Project } | { error: string } {
  if (!canDeleteProject(input.role, input.coOwner)) return { error: 'Only the owner or a co-owner can remove a project.' }
  return { row: { ...input.existing, deletedAt: input.now, updatedAt: input.now, syncStatus: 'local' } }
}

/** "I'll do it". Someone who dropped off earlier gets the same row back. */
export function planSignUp(input: { project: Project; signups: ProjectSignup[] | undefined; userId: string | null; personName: string; id: string } & Stamp): { row: ProjectSignup } | { error: string } {
  if (!input.userId) return { error: 'Sign in to sign up.' }
  if (input.project.deletedAt || input.project.doneAt) return { error: 'This project is closed.' }
  if (isSignedUp(input.signups, input.project.id, input.userId)) return { error: 'You are already signed up.' }
  if (isFull(input.project, input.signups)) return { error: 'This project has all the people it needs.' }
  const before = (input.signups ?? []).find((row) => row.projectId === input.project.id && row.userId === input.userId)
  if (before) {
    return { row: { ...before, personName: input.personName, deletedAt: null, updatedAt: input.now, syncStatus: 'local' } }
  }
  return {
    row: {
      id: input.id,
      projectId: input.project.id,
      userId: input.userId,
      personName: input.personName,
      createdAt: input.now,
      updatedAt: input.now,
      deletedAt: null,
      syncStatus: 'local',
      deviceId: input.deviceId,
    },
  }
}

export function planDrop(input: { project: Project; signups: ProjectSignup[] | undefined; userId: string | null } & Stamp): { row: ProjectSignup } | { error: string } {
  if (input.project.doneAt) return { error: 'This project is finished.' }
  const mine = liveSignups(input.signups, input.project.id).find((row) => row.userId === input.userId)
  if (!mine) return { error: 'You are not signed up.' }
  return { row: { ...mine, deletedAt: input.now, updatedAt: input.now, syncStatus: 'local' } }
}

export function planDone(input: { project: Project; signups: ProjectSignup[] | undefined; who: Who; personName: string; note: string } & Stamp): { row: Project } | { error: string } {
  if (!canMarkDone(input.project, input.signups, input.who)) return { error: 'Only someone signed up, or an owner, can mark this done.' }
  if (input.note.length > PROJECT_NOTE_MAX) return { error: 'That note is too long.' }
  return {
    row: {
      ...input.project,
      doneAt: input.now,
      doneById: input.who.userId,
      doneByName: input.personName,
      doneNote: input.note.trim(),
      updatedAt: input.now,
      syncStatus: 'local',
    },
  }
}

/** Finished projects show who did it: the people signed up, or whoever marked it done. */
export function finishedBy(project: Project, signups: ProjectSignup[] | undefined): string {
  const names = nameList(signups, project.id)
  if (names.length > 0) return joinNames(names)
  return project.doneByName ?? ''
}

const sameWords = (a: Project, b: Project): boolean =>
  a.title === b.title && a.details === b.details && a.dueDate === b.dueDate && a.needed === b.needed

/** The last check before a project row is saved on this phone. The barn checks it again. */
export function projectChangeAllowed(input: { prior: Project | null; next: Project; who: Who; signups: ProjectSignup[] | undefined; canWrite: boolean }): boolean {
  const { prior, next, who } = input
  if (!input.canWrite) return false
  if (!prior) return canPostProject(who.role, who.coOwner) && next.authorId === who.userId && !next.deletedAt
  if (next.deletedAt && !prior.deletedAt) return canDeleteProject(who.role, who.coOwner)
  if (next.doneAt && !prior.doneAt) return sameWords(prior, next) && canMarkDone(prior, input.signups, who)
  if (!sameWords(prior, next)) return canEditProject(prior, who.userId)
  return false
}

export function signupChangeAllowed(input: { prior: ProjectSignup | null; next: ProjectSignup; project: Project | undefined; signups: ProjectSignup[] | undefined; userId: string | null; canWrite: boolean }): boolean {
  const { prior, next, project } = input
  if (!input.canWrite || !project || !input.userId) return false
  if (next.userId !== input.userId) return false
  const wasLive = Boolean(prior && !prior.deletedAt)
  const nowLive = !next.deletedAt
  if (nowLive && !wasLive) return !project.deletedAt && !project.doneAt && !isFull(project, input.signups)
  if (!nowLive && wasLive) return !project.doneAt
  return false
}
