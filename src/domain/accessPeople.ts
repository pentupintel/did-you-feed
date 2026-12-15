export type BarnPersonRole = 'Owner' | 'Co-owner' | 'Helper' | 'Sitter'

export interface AccessMember {
  id: string
  name: string
  role: string
  removed_at: string | null
  ends_at: string | null
  co_owner: boolean
  /** Auth user. Missing on older reads, so a name match is the backup. */
  userId?: string | null
}

export interface AccessLogin {
  id: string
  name: string
  username: string | null
  email: string | null
  userId?: string | null
}

export interface AccessSitterLogin extends AccessLogin {
  endsOn: string | null
}

export interface BarnPerson {
  key: string
  name: string
  role: BarnPersonRole
  memberId: string | null
  loginId: string | null
  username: string | null
  email: string | null
  endsOn: string | null
  joinedByInvite: boolean
}

function cleanName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

function dateOnly(value: string | null): string | null {
  if (!value) return null
  const day = value.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null
}

function roleOf(member: AccessMember): BarnPersonRole {
  if (member.role === 'owner') return 'Owner'
  if (member.co_owner) return 'Co-owner'
  if (member.role === 'sitter') return 'Sitter'
  return 'Helper'
}

const ROLE_ORDER: Record<BarnPersonRole, number> = { Owner: 0, 'Co-owner': 1, Helper: 2, Sitter: 3 }

function sameLogin(member: { name: string; userId?: string | null }, login: AccessLogin): boolean {
  if (member.userId && login.userId) return member.userId === login.userId
  return cleanName(member.name) === cleanName(login.name)
}

/** A member row wins. A made login with no member still resets by its login id. */
export function passwordResetRoute(person: { memberId: string | null; loginId: string | null }): 'member' | 'login' | 'none' {
  if (person.memberId) return 'member'
  if (person.loginId) return 'login'
  return 'none'
}

/** One row per person. A made login attaches by auth user id, or by name when that id is missing. */
export function barnPeople(input: {
  members: AccessMember[]
  logins: AccessLogin[]
  sitters: AccessSitterLogin[]
}): BarnPerson[] {
  const logins = [...input.logins]
  const sitters = [...input.sitters]
  const take = (list: AccessLogin[], member: { name: string; userId?: string | null }): AccessLogin | null => {
    const index = list.findIndex((row) => sameLogin(member, row))
    if (index < 0) return null
    return list.splice(index, 1)[0] ?? null
  }
  const people: BarnPerson[] = []
  for (const member of input.members) {
    if (member.removed_at) continue
    const role = roleOf(member)
    const login = role === 'Sitter' ? take(sitters, member) : take(logins, member)
    const madeLogin = Boolean(login)
    people.push({
      key: member.id,
      name: member.name.trim() || 'Someone',
      role,
      memberId: member.id,
      loginId: login?.id ?? null,
      username: login?.username ?? null,
      email: login?.email ?? null,
      endsOn: role === 'Sitter' ? dateOnly((login as AccessSitterLogin | null)?.endsOn ?? member.ends_at) : null,
      joinedByInvite: role !== 'Owner' && !madeLogin,
    })
  }
  for (const login of logins) {
    people.push({
      key: `login:${login.id}`,
      name: login.name.trim() || 'Someone',
      role: 'Helper',
      memberId: null,
      loginId: login.id,
      username: login.username,
      email: login.email,
      endsOn: null,
      joinedByInvite: false,
    })
  }
  for (const login of sitters) {
    people.push({
      key: `sitter:${login.id}`,
      name: login.name.trim() || 'Someone',
      role: 'Sitter',
      memberId: null,
      loginId: login.id,
      username: login.username,
      email: login.email,
      endsOn: dateOnly(login.endsOn),
      joinedByInvite: false,
    })
  }
  return people.sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.name.localeCompare(b.name))
}
