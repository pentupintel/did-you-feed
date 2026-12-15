export interface MemberLink {
  barn_id: string
  role: string
  name: string
  removed_at: string | null
  ends_at?: string | null
  co_owner?: boolean | null
}

export type BarnLinkChoice =
  | { kind: 'attach'; barnId: string; role: 'owner' | 'helper' | 'sitter'; name: string }
  | { kind: 'add-owner'; barnId: string }
  | { kind: 'create' }
  | { kind: 'removed' }
  | { kind: 'sitting-ended'; barnId: string; endedAt: string }

/** Decide how a signed-in person meets the barn already on this phone. Never creates a second barn when one already belongs to them. */
export function memberIsLive(member: MemberLink, now: Date): boolean {
  if (!member.barn_id || member.removed_at) return false
  if (member.role === 'sitter' && member.ends_at) {
    const ends = Date.parse(member.ends_at)
    if (Number.isFinite(ends) && ends <= now.getTime()) return false
  }
  return true
}

export function chooseBarnLink(input: {
  members: MemberLink[]
  ownedBarnId: string | null
  localBarnId: string | null
  now?: Date
}): BarnLinkChoice {
  const now = input.now ?? new Date()
  const live = input.members.find((member) => memberIsLive(member, now))
  if (live) {
    return {
      kind: 'attach',
      barnId: live.barn_id,
      role: live.role === 'owner' ? 'owner' : live.role === 'sitter' ? 'sitter' : 'helper',
      name: live.name,
    }
  }
  const ended = input.members.find(
    (member) => member.role === 'sitter' && member.barn_id && !member.removed_at && !memberIsLive(member, now),
  )
  if (ended && !input.ownedBarnId) {
    return { kind: 'sitting-ended', barnId: ended.barn_id, endedAt: ended.ends_at ?? '' }
  }
  if (input.ownedBarnId) return { kind: 'add-owner', barnId: input.ownedBarnId }
  if (input.localBarnId) return { kind: 'removed' }
  return { kind: 'create' }
}

/** Session events that should attach the phone's barn. Token refresh must not. */
export function shouldLinkBarn(event: string): boolean {
  return event === 'SIGNED_IN' || event === 'INITIAL_SESSION'
}

/**
 * Title for a barn this person belongs to.
 * A name read from that barn wins. A blank read must not wipe a name already on the phone.
 * "My barn" is only the stand-in when the read failed and the phone has no name either.
 */
export function memberBarnTitle(input: {
  remoteName: string | null | undefined
  lookupFailed: boolean
  localName: string | null | undefined
}): string {
  const remote = input.lookupFailed ? '' : (input.remoteName ?? '').trim()
  const local = (input.localName ?? '').trim()
  if (remote) return remote
  if (local) return local
  return 'My barn'
}
