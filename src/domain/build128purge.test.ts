import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(path, 'utf8')
const stripSqlComments = (sql: string) => sql.replace(/--.*$/gm, '')
const stripTsComments = (ts: string) => ts.replace(/^\s*\/\/.*$/gm, '')

describe('migration 20261215160000_deletion_purge.sql (not applied)', () => {
  const sql = stripSqlComments(read('supabase/migrations/20261215160000_deletion_purge.sql'))
  it('uses a 90 day retention', () => {
    expect(sql).toMatch(/interval '90 days'/)
    expect(sql).not.toMatch(/interval '(?!90 days)\d+ (days|day|hours)'/)
  })
  it('only ever touches barns recorded by the delete flow, and re-checks inside each function', () => {
    expect(sql).toMatch(/account_deletions/)
    expect(sql).toMatch(/deleted_at\s*=\s*ad\.requested_at/)
    expect(sql).toMatch(/purge_barn_is_due/)
  })
  it('every function is SECURITY DEFINER with a pinned search_path and service-role only', () => {
    const fns = [...sql.matchAll(/create or replace function public\.(\w+)/g)].map((m) => m[1])
    expect(fns.length).toBeGreaterThanOrEqual(7)
    expect((sql.match(/security definer/g) ?? []).length).toBeGreaterThanOrEqual(fns.length - 2)
    expect(sql).toMatch(/set search_path = public/)
    for (const name of fns) {
      expect(sql).toMatch(new RegExp('revoke all on function public\\.' + name + '\\(.*\\) from public, anon, authenticated'))
      expect(sql).toMatch(new RegExp('grant execute on function public\\.' + name + '\\(.*\\) to service_role'))
    }
  })
  it('keeps billing as ids, status and dates only, and never writes to auth.users', () => {
    expect(sql).toMatch(/create table if not exists public\.billing_archive/)
    const archive = sql.slice(sql.indexOf('create table if not exists public.billing_archive'), sql.indexOf(');', sql.indexOf('create table if not exists public.billing_archive')))
    expect(archive).not.toMatch(/email|name|phone|address/i)
    expect(sql).not.toMatch(/(delete\s+from|update|insert\s+into)\s+auth\./i)
  })
  it('the purge log holds counts, not names', () => {
    expect(sql).toMatch(/counts jsonb/)
    expect(sql).not.toMatch(/\bemail\b/i)
  })
})

describe('edge function purge-deleted-accounts (not deployed)', () => {
  const ts = stripTsComments(read('supabase/functions/purge-deleted-accounts/index.ts'))
  it('only the cron secret can call it, POST only', () => {
    expect(ts).toMatch(/cronSecretMatches/)
    expect(ts).toMatch(/x-cron-secret/)
    expect(ts).toMatch(/req\.method !== 'POST'/)
    expect(read('supabase/config.toml')).toMatch(/\[functions\.purge-deleted-accounts\]\s*\nverify_jwt = false/)
  })
  it('erases nothing unless PURGE_ENABLED is true, and a dry run never erases', () => {
    expect(ts).toMatch(/PURGE_ENABLED'\) === 'true' && !dryRun/)
    expect(ts).toMatch(/if \(!live\) continue/)
  })
  it('photos go first and the rows are only erased once none are left', () => {
    expect(ts.indexOf('purgeFolders')).toBeLessThan(ts.indexOf("rpc('purge_barn'"))
    expect(ts).toMatch(/stored\.left > 0/)
  })
  it('deletes a login only after purge_login_prepare said true, then records it', () => {
    const prepare = ts.indexOf("rpc('purge_login_prepare'")
    const del = ts.indexOf('deleteUser(')
    const done = ts.indexOf("rpc('purge_login_done'")
    expect(prepare).toBeGreaterThan(0)
    expect(prepare).toBeLessThan(del)
    expect(del).toBeLessThan(done)
    expect(ts).toMatch(/ok\.data !== true/)
  })
  it('does not log emails, names or request bodies', () => {
    expect(ts).not.toMatch(/email/i)
    expect(ts).not.toMatch(/console\.\w+\([^)]*req/)
  })
})

describe('cron SQL (not run)', () => {
  const sql = read('supabase/ops/20261215_cron_purge_deleted_accounts.sql')
  it('is daily, unschedules first, sends only the vault cron secret and has a placeholder project', () => {
    expect(sql).toMatch(/cron\.unschedule/)
    expect(sql).toMatch(/'15 8 \* \* \*'/)
    expect(sql).toMatch(/vault\.decrypted_secrets/)
    expect(sql).toMatch(/YOUR_PROJECT_REF/)
    expect(sql).not.toMatch(/service_role_key|eyJ/i)
  })
})

describe('copy and docs', () => {
  const doc = read('docs/account-deletion.md')
  it('the attorney doc states the 90 day erase and the no-refund rule', () => {
    expect(doc).toMatch(/90 days/)
    expect(doc).toMatch(/not refunded|no refund/i)
    expect(doc).not.toMatch(/set aside, not erased/)
  })
  it('the public page and the sheet show the refund and 90 day lines through the shared copy', () => {
    const page = read('src/screens/DeleteAccount.tsx')
    expect(page).toMatch(/deletionCopy/)
    expect(read('src/domain/accountDeletion.ts')).toMatch(/permanently erased 90 days after you delete/)
  })
})
