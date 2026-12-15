import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { emptyUpsertDecision, outboxLostToServer, remoteCopyWins, serverStampCoversLocal, syncAction } from './syncWinner'

const tombstone = '2026-12-06T17:08:08.252Z'
const restored = '2026-12-06T17:27:00.000Z'

describe('a newer server row wins over a stale phone copy', () => {
  it('shows a restored task and does not push the older tombstone', () => {
    const local = { deletedAt: tombstone, updatedAt: tombstone }
    const remote = { deletedAt: null as string | null, updatedAt: restored }
    expect(syncAction({ localUpdatedAt: local.updatedAt, remoteUpdatedAt: remote.updatedAt })).toBe('adopt')
    expect(remoteCopyWins(local.updatedAt, remote.updatedAt)).toBe(true)
    expect(remote.deletedAt).toBeNull()
    expect(outboxLostToServer(local.updatedAt, remote.updatedAt)).toBe(true)
    expect(remoteCopyWins(tombstone, '2026-12-06T17:27:00.123456+00:00')).toBe(true)
  })

  it('still uploads a delete that happened after the server copy', () => {
    const local = { deletedAt: '2026-12-06T18:00:00.000Z', updatedAt: '2026-12-06T18:00:00.000Z' }
    const remote = { deletedAt: null as string | null, updatedAt: tombstone }
    expect(syncAction({ localUpdatedAt: local.updatedAt, remoteUpdatedAt: remote.updatedAt })).toBe('upload')
    expect(remoteCopyWins(local.updatedAt, remote.updatedAt)).toBe(false)
    expect(outboxLostToServer(local.updatedAt, remote.updatedAt)).toBe(false)
    expect(local.deletedAt).toBe(local.updatedAt)
  })

  it('leaves a tie on the phone and ignores a missing server stamp', () => {
    expect(remoteCopyWins(tombstone, tombstone)).toBe(false)
    expect(remoteCopyWins(tombstone, null)).toBe(false)
    expect(syncAction({ localUpdatedAt: tombstone, remoteUpdatedAt: null })).toBe('upload')
    expect(serverStampCoversLocal(tombstone, tombstone)).toBe(true)
    expect(serverStampCoversLocal(tombstone, null)).toBe(false)
    expect(serverStampCoversLocal(null, tombstone)).toBe(false)
  })

  it('adopts an empty upsert when the server row is already as new', () => {
    const local = '2026-12-10T12:00:00.000Z'
    const newer = '2026-12-10T13:00:00.000Z'
    expect(emptyUpsertDecision({
      localUpdatedAt: local,
      serverUpdatedAt: newer,
      serverExists: true,
      isOwnerOrCoOwner: true,
    })).toBe('adopt')
    expect(emptyUpsertDecision({
      localUpdatedAt: local,
      serverUpdatedAt: local,
      serverExists: true,
      isOwnerOrCoOwner: false,
    })).toBe('adopt')
    expect(emptyUpsertDecision({
      localUpdatedAt: local,
      serverUpdatedAt: '2026-12-10T12:00:00.000+00:00',
      serverExists: true,
      isOwnerOrCoOwner: true,
    })).toBe('adopt')
  })

  it('denies a helper when the server row is missing or older, and retries an owner', () => {
    const local = '2026-12-10T12:00:00.000Z'
    const older = '2026-12-10T11:00:00.000Z'
    expect(emptyUpsertDecision({
      localUpdatedAt: local,
      serverUpdatedAt: null,
      serverExists: false,
      isOwnerOrCoOwner: false,
    })).toBe('deny')
    expect(emptyUpsertDecision({
      localUpdatedAt: local,
      serverUpdatedAt: older,
      serverExists: true,
      isOwnerOrCoOwner: false,
    })).toBe('deny')
    expect(emptyUpsertDecision({
      localUpdatedAt: local,
      serverUpdatedAt: null,
      serverExists: false,
      isOwnerOrCoOwner: true,
    })).toBe('retry')
    expect(emptyUpsertDecision({
      localUpdatedAt: local,
      serverUpdatedAt: older,
      serverExists: true,
      isOwnerOrCoOwner: true,
    })).toBe('retry')
  })

  it('guards the shared push and the server update', () => {
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    const db = readFileSync(new URL('../data/db.ts', import.meta.url), 'utf8')
    const sql = readFileSync(new URL('../../supabase/migrations/20261206190000_ignore_older_updates.sql', import.meta.url), 'utf8')
    expect(remote).toContain('remoteCopyWins')
    expect(remote).toContain('keepServerIfNewer')
    expect(remote).toContain('classifyEmptyWrite')
    expect(remote).toContain('pullMissingBarn(barnId, snap.settings.deviceId, true)')
    const rides = readFileSync(new URL('../data/rides.ts', import.meta.url), 'utf8')
    const emptyWrite = readFileSync(new URL('../data/emptyWrite.ts', import.meta.url), 'utf8')
    expect(rides).toContain('classifyEmptyWrite')
    expect(emptyWrite).toContain('emptyUpsertDecision')
    expect(db).toContain('remoteCopyWins')
    expect(db).toContain('removeStaleOutbox')
    expect(sql).toContain('new.updated_at < old.updated_at')
    expect(sql).toContain('return null')
    expect(sql).toContain("'tasks'")
    expect(sql).not.toContain('create table')
  })
})
