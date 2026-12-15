// Daily purge of barns closed through account deletion more than 90 days ago. Build 128. NOT DEPLOYED.
// Called by pg_cron with header x-cron-secret = CRON_SECRET (same pattern as dispatch-alerts).
//
// SAFETY: unless the function secret PURGE_ENABLED is exactly "true", or the body says dry_run, this only COUNTS what is due.
// Order for each barn: (1) remove its stored photos through the Storage API, (2) check they are gone,
// (3) purge_barn() erases the database rows, (4) later, delete the scrubbed Auth logins that nothing still points at.
// A barn whose photos could not be removed is skipped and tried again tomorrow. Nothing here logs names or emails.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { cronSecretMatches } from '../_shared/cronSecret.ts'
import { purgeFolders, type StorageEntry } from '../../../src/domain/purgeStorage.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const cronSecret = Deno.env.get('CRON_SECRET') ?? ''
const BARNS_PER_RUN = 10
const LOGINS_PER_RUN = 25

Deno.serve(async (req) => {
  if (req.method !== 'POST') return Response.json({ ok: false, error: 'POST required' }, { status: 405 })
  if (!cronSecretMatches(req.headers.get('x-cron-secret') ?? '', cronSecret)) {
    return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 })
  }
  if (!url || !serviceKey) return Response.json({ ok: false, error: 'Supabase is not configured' }, { status: 500 })

  let dryRun = false
  try {
    const body = await req.json()
    dryRun = Boolean(body && typeof body === 'object' && body.dry_run === true)
  } catch {
    dryRun = false
  }
  const live = Deno.env.get('PURGE_ENABLED') === 'true' && !dryRun

  const admin = createClient(url, serviceKey)
  const summary = { live, barnsDue: 0, barnsPurged: 0, barnsSkipped: 0, storageObjectsRemoved: 0, loginsDue: 0, loginsErased: 0, loginsKept: 0 }

  try {
    const due = await admin.rpc('purge_candidates', { p_limit: BARNS_PER_RUN })
    if (due.error) {
      console.error('purge: candidates failed', { code: String(due.error.code ?? '') })
      return Response.json({ ok: false, error: 'candidates failed' }, { status: 500 })
    }
    const barns = (due.data ?? []) as { barn_id: string; ticket_ids: string[] | null }[]
    summary.barnsDue = barns.length

    // Every bucket is searched: the folder name is a barn id or ticket id, so other buckets simply have nothing under it.
    let buckets: string[] = []
    if (live && barns.length > 0) {
      const listed = await admin.storage.listBuckets()
      if (listed.error) {
        console.error('purge: could not list buckets')
        return Response.json({ ok: false, error: 'storage unavailable' }, { status: 500 })
      }
      buckets = ((listed.data ?? []) as { id: string }[]).map((bucket) => bucket.id)
    }

    for (const barn of barns) {
      if (!live) continue
      try {
        const folders = [barn.barn_id, ...(barn.ticket_ids ?? [])]
        const stored = await purgeFolders({
          buckets,
          folders,
          list: async (bucket, folder, offset) => {
            const result = await admin.storage.from(bucket).list(folder, { limit: 100, offset })
            if (result.error) throw new Error('list failed')
            return (result.data ?? []) as StorageEntry[]
          },
          remove: async (bucket, paths) => {
            const result = await admin.storage.from(bucket).remove(paths)
            if (result.error) throw new Error('remove failed')
          },
        })
        if (stored.left > 0) {
          summary.barnsSkipped++
          console.error('purge: photos still present, barn skipped', { barn: barn.barn_id, left: stored.left })
          continue
        }
        const erased = await admin.rpc('purge_barn', { p_barn: barn.barn_id, p_storage_removed: stored.removed })
        if (erased.error) {
          summary.barnsSkipped++
          console.error('purge: purge_barn failed', { barn: barn.barn_id, code: String(erased.error.code ?? '') })
          continue
        }
        if ((erased.data as { skipped?: boolean } | null)?.skipped) {
          summary.barnsSkipped++
          continue
        }
        summary.barnsPurged++
        summary.storageObjectsRemoved += stored.removed
      } catch (caught) {
        summary.barnsSkipped++
        console.error('purge: barn failed', { barn: barn.barn_id, message: caught instanceof Error ? caught.message : 'unknown' })
      }
    }

    // Logins. Barns purged above (or earlier) leave logins that nothing points at.
    const logins = await admin.rpc('purge_login_candidates')
    const ids = (Array.isArray(logins.data) ? logins.data : []).filter((id: unknown): id is string => typeof id === 'string')
    summary.loginsDue = ids.length
    if (live) {
      for (const id of ids.slice(0, LOGINS_PER_RUN)) {
        try {
          const ok = await admin.rpc('purge_login_prepare', { p_user: id })
          if (ok.error || ok.data !== true) {
            summary.loginsKept++
            continue
          }
          const gone = await admin.auth.admin.deleteUser(id)
          if (gone.error) {
            summary.loginsKept++
            console.error('purge: deleteUser failed', { user: id })
            continue
          }
          await admin.rpc('purge_login_done', { p_user: id })
          summary.loginsErased++
        } catch {
          summary.loginsKept++
        }
      }
    }
    return Response.json({ ok: true, ...summary })
  } catch (caught) {
    console.error('purge failed', { message: caught instanceof Error ? caught.message : 'unknown' })
    return Response.json({ ok: false, error: 'purge failed', ...summary }, { status: 500 })
  }
})
