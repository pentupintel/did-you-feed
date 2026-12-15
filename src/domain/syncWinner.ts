/** True when the server copy was saved after the phone copy. Ties stay with the phone. */
export function remoteCopyWins(localUpdatedAt: string, remoteUpdatedAt: string | null | undefined): boolean {
  if (!remoteUpdatedAt) return false
  const remote = Date.parse(remoteUpdatedAt)
  const local = Date.parse(localUpdatedAt)
  if (!Number.isFinite(remote) || !Number.isFinite(local)) return false
  return remote > local
}

/**
 * An empty upsert already skipped the write. The server row covers it when its
 * stamp is the same or newer. Ties stay on the phone for a normal push.
 */
export function serverStampCoversLocal(
  localUpdatedAt: string | null | undefined,
  serverUpdatedAt: string | null | undefined,
): boolean {
  if (!serverUpdatedAt || !localUpdatedAt) return false
  const remote = Date.parse(serverUpdatedAt)
  const local = Date.parse(localUpdatedAt)
  if (!Number.isFinite(remote) || !Number.isFinite(local)) return false
  return remote >= local
}

export type EmptyUpsert = 'adopt' | 'deny' | 'retry'

/** Zero returned rows: adopt a covered server row, deny a blocked helper, or leave an owner queued. */
export function emptyUpsertDecision(input: {
  localUpdatedAt: string | null | undefined
  serverUpdatedAt: string | null | undefined
  serverExists: boolean
  isOwnerOrCoOwner: boolean
}): EmptyUpsert {
  if (input.serverExists && serverStampCoversLocal(input.localUpdatedAt, input.serverUpdatedAt)) return 'adopt'
  if (!input.isOwnerOrCoOwner) return 'deny'
  return 'retry'
}

/**
 * Last writer wins.
 * A newer server row, including a restore, replaces the phone copy and must not be pushed back.
 * A newer local edit or delete is still uploaded.
 */
export function syncAction(input: { localUpdatedAt: string; remoteUpdatedAt: string | null }): 'upload' | 'adopt' {
  return remoteCopyWins(input.localUpdatedAt, input.remoteUpdatedAt) ? 'adopt' : 'upload'
}

/** Drop a queued push when the server row it would overwrite is already newer. */
export function outboxLostToServer(payloadUpdatedAt: string | null | undefined, remoteUpdatedAt: string): boolean {
  if (!payloadUpdatedAt) return true
  return remoteCopyWins(payloadUpdatedAt, remoteUpdatedAt)
}
