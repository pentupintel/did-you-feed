import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  DELETED_NOTICE,
  DELETE_WORD,
  DELETION_UNAVAILABLE_MESSAGE,
  deleteWordOk,
  deletionCopy,
  deletionKind,
  isDeletionUnavailable,
  stripeStopAction,
  subscriptionNote,
} from './accountDeletion'
import { APP_VERSION } from './feedback'
import { DELETE_ACCOUNT_PATH, DELETE_ACCOUNT_URL, LEGAL_LINKS, PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL, deletionRequestMailto, isDeleteAccountPath } from './legal'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const code = (sql: string) => sql.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n')

describe('who deletes what', () => {
  it('only the primary owner closes the barn', () => {
    expect(deletionKind({ role: 'owner' })).toBe('primary-owner')
    expect(deletionKind({ role: null })).toBe('primary-owner')
    expect(deletionKind({ role: undefined, coOwner: false })).toBe('primary-owner')
    expect(deletionKind({ role: 'helper' })).toBe('member')
    expect(deletionKind({ role: 'sitter' })).toBe('member')
  })
  it('a co-owner only leaves, even if the row says owner', () => {
    expect(deletionKind({ role: 'helper', coOwner: true })).toBe('member')
    expect(deletionKind({ role: 'owner', coOwner: true })).toBe('member')
  })
})

describe('confirm word', () => {
  it('accepts DELETE in any case with spaces around it, nothing else', () => {
    expect(DELETE_WORD).toBe('DELETE')
    expect(deleteWordOk('DELETE')).toBe(true)
    expect(deleteWordOk('  delete ')).toBe(true)
    expect(deleteWordOk('Delete')).toBe(true)
    expect(deleteWordOk('')).toBe(false)
    expect(deleteWordOk('deleted')).toBe(false)
    expect(deleteWordOk('yes')).toBe(false)
  })
})

describe('subscription note', () => {
  it('a failed or missing read is unknown, not "no subscription"', () => {
    expect(subscriptionNote(null)).toBe('unknown')
    expect(subscriptionNote({ status: null, cancelAtPeriodEnd: false, readError: true })).toBe('unknown')
  })
  it('live subscriptions will be cancelled, ending ones already are', () => {
    expect(subscriptionNote({ status: 'active', cancelAtPeriodEnd: false })).toBe('will-cancel')
    expect(subscriptionNote({ status: 'trialing', cancelAtPeriodEnd: false })).toBe('will-cancel')
    expect(subscriptionNote({ status: 'past_due', cancelAtPeriodEnd: false })).toBe('will-cancel')
    expect(subscriptionNote({ status: 'active', cancelAtPeriodEnd: true })).toBe('already-ending')
    expect(subscriptionNote({ status: 'canceled', cancelAtPeriodEnd: false })).toBe('none')
    expect(subscriptionNote({ status: null, cancelAtPeriodEnd: false })).toBe('none')
  })
  it('the server action matches: end at period end, or cancel now when payment is failing', () => {
    expect(stripeStopAction('active', false)).toBe('end-at-period-end')
    expect(stripeStopAction('trialing', false)).toBe('end-at-period-end')
    expect(stripeStopAction('active', true)).toBe('already-ending')
    expect(stripeStopAction('past_due', false)).toBe('cancel-now')
    expect(stripeStopAction('unpaid', true)).toBe('cancel-now')
    expect(stripeStopAction('incomplete', false)).toBe('cancel-now')
    expect(stripeStopAction('canceled', false)).toBe('none')
    expect(stripeStopAction(null, false)).toBe('none')
    expect(stripeStopAction('something_new', false)).toBe('none')
  })
})

describe('plain words', () => {
  it('helper copy says the barn keeps going and the name becomes Former helper', () => {
    const copy = deletionCopy({ kind: 'member' })
    expect(copy.lead).toMatch(/barn and everyone else keep going/)
    expect(copy.keeps.join(' ')).toMatch(/Former helper/)
    expect(copy.subscription).toBeNull()
  })
  it('owner copy says the barn closes, helpers lose access, and what happens to the subscription', () => {
    const copy = deletionCopy({ kind: 'primary-owner', helperCount: 3, subscription: 'will-cancel', currentPeriodEnd: '2027-01-15T12:00:00Z' })
    expect(copy.removes.join(' ')).toMatch(/barn is closed/)
    expect(copy.removes.join(' ')).toMatch(/3 helpers will lose access/)
    expect(copy.subscription).toMatch(/cancelled for you/)
    expect(copy.subscription).toMatch(/Deleting stops future charges/)
    expect(copy.subscription).toMatch(/no refund for the rest of the paid period/i)
    expect(copy.subscription).toMatch(/January 15, 2027/)
    expect(copy.keeps.join(' ')).toMatch(/permanently erased 90 days after you delete/)
    expect(deletionCopy({ kind: 'primary-owner', helperCount: 1 }).removes.join(' ')).toMatch(/1 helper will lose access/)
    expect(deletionCopy({ kind: 'primary-owner', subscription: 'already-ending' }).subscription).toMatch(/already set to end/)
    expect(deletionCopy({ kind: 'primary-owner', subscription: 'none' }).subscription).toBeNull()
    expect(deletionCopy({ kind: 'primary-owner', subscription: 'unknown' }).subscription).toMatch(/If this barn has a paid subscription/)
  })
  it('never says family', () => {
    const all = JSON.stringify([
      deletionCopy({ kind: 'member' }),
      deletionCopy({ kind: 'primary-owner', helperCount: 2, subscription: 'will-cancel' }),
      DELETION_UNAVAILABLE_MESSAGE,
      DELETED_NOTICE,
      deletionRequestMailto(),
    ]).toLowerCase()
    expect(all).not.toContain('family')
  })
  it('a deletion that is not switched on yet falls back to email, never a fake success', () => {
    expect(isDeletionUnavailable(404, null)).toBe(true)
    expect(isDeletionUnavailable(503, 'not_ready')).toBe(true)
    expect(isDeletionUnavailable(500, 'Could not find the function public.delete_account_data in the schema cache')).toBe(true)
    expect(isDeletionUnavailable(500, 'Could not delete the account. Try again.')).toBe(false)
    expect(isDeletionUnavailable(502, "We couldn't cancel the subscription")).toBe(false)
    expect(DELETION_UNAVAILABLE_MESSAGE).toContain(SUPPORT_EMAIL)
  })
})

describe('legal links', () => {
  it('point at the pages that exist on didyoufeed.com', () => {
    expect(PRIVACY_URL).toBe('https://didyoufeed.com/privacy')
    expect(TERMS_URL).toBe('https://didyoufeed.com/terms')
    expect(LEGAL_LINKS.map((link) => link.label)).toEqual(['Privacy Policy', 'Terms of Service'])
  })
  it('are on Profile, the welcome screen and the sign-in / sign-up form', () => {
    expect(read('../screens/Profile.tsx')).toMatch(/<LegalLinks help \/>/)
    const signIn = read('../screens/SignIn.tsx')
    expect(signIn.match(/<LegalLinks/g)?.length).toBe(2)
    expect(signIn).toMatch(/<AgreeLine \/>/)
    const links = read('../ui/LegalLinks.tsx')
    expect(links).toMatch(/target="_blank" rel="noopener noreferrer"/)
  })
})

describe('public delete-account page', () => {
  it('is a no-login route of the app, matched on the path only', () => {
    expect(DELETE_ACCOUNT_PATH).toBe('/delete-account')
    expect(DELETE_ACCOUNT_URL).toBe('https://app.didyoufeed.com/delete-account')
    expect(isDeleteAccountPath('/delete-account')).toBe(true)
    expect(isDeleteAccountPath('/delete-account/')).toBe(true)
    expect(isDeleteAccountPath('/delete-accounts')).toBe(false)
    expect(isDeleteAccountPath('/')).toBe(false)
    const app = read('../App.tsx')
    expect(app.indexOf('isDeleteAccountPath(location.pathname)')).toBeGreaterThan(-1)
    expect(app.indexOf('isDeleteAccountPath(location.pathname)')).toBeLessThan(app.indexOf('<BarnProvider>'))
    expect(read('../../vercel.json')).toContain('"destination": "/index.html"')
  })
  it('has Back, the in-app steps, an email path that never asks for a password, and the legal links', () => {
    const page = read('../screens/DeleteAccount.tsx')
    expect(page).toMatch(/export function DeleteAccountPage/)
    expect(page).toMatch(/<BackButton/)
    expect(page).toMatch(/Delete my account<\/strong>/)
    expect(page).toMatch(/Never send your password/)
    expect(page).toMatch(/<LegalLinks help \/>/)
    const mail = decodeURIComponent(deletionRequestMailto())
    expect(mail.startsWith('mailto:hello@didyoufeed.com?subject=Delete my Did You Feed? account')).toBe(true)
    expect(mail).toMatch(/do not send your password/)
  })
})

describe('in-app delete flow', () => {
  const sheet = read('../screens/DeleteAccount.tsx')
  it('is reachable from Profile and goes back to sign-in on Today', () => {
    const profile = read('../screens/Profile.tsx')
    expect(profile).toMatch(/Delete my account/)
    expect(profile).toMatch(/<DeleteAccountSheet/)
    expect(profile).toMatch(/finishAccountDeletion\(\)\.then/)
    expect(profile).toMatch(/#\/today/)
    const data = read('../data/accountDeletion.ts')
    expect(data).toMatch(/await signOut\(\)/)
    expect(data).toMatch(/invoke\('delete-account', \{ body: \{ confirm \} \}\)/)
  })
  it('every step has a visible Back (Sheet) and Keep my account, and nothing is sent before the typed word', () => {
    expect(sheet).toMatch(/<Sheet\s+title=\{copy\.title\}\s+onClose=\{back\}/)
    expect(sheet.match(/Keep my account/g)?.length).toBeGreaterThanOrEqual(3)
    expect(sheet).toMatch(/disabled=\{busy \|\| !deleteWordOk\(typed\)\}/)
    expect(sheet).toMatch(/if \(busy \|\| !deleteWordOk\(typed\)\) return/)
    expect(sheet).toMatch(/setStep\('what'\)/)
  })
  it('the sign-in screen says the account is gone after a delete', () => {
    const signIn = read('../screens/SignIn.tsx')
    expect(signIn).toMatch(/takeDeletedFlag\(\)/)
    expect(signIn).toMatch(/DELETED_NOTICE/)
    expect(DELETED_NOTICE).toMatch(/deleted/)
  })
  it('does not touch push settings on sign-out (only the server removes the deleted login push rows)', () => {
    const data = read('../data/accountDeletion.ts')
    expect(data).not.toMatch(/dropPushSubscription|pushManager|unsubscribe|Notification/)
  })
})

describe('migration 20261215150000_account_deletion.sql (not applied)', () => {
  const sql = code(read('../../supabase/migrations/20261215150000_account_deletion.sql'))
  it('never hard-deletes barn data or the Auth user', () => {
    const deletes = [...sql.matchAll(/delete\s+from\s+public\.(\w+)/gi)].map((m) => m[1])
    expect(deletes.sort()).toEqual(['login_recovery_emails', 'owner_logins', 'push_subscriptions', 'recovery_attempts', 'recovery_codes'])
    expect(sql).not.toMatch(/(delete\s+from|update|insert\s+into|alter\s+table)\s+auth\./i)
    expect(sql).not.toMatch(/\b(drop|truncate)\b/i)
    expect(sql).not.toMatch(/create policy|alter table public\.(?!account_deletions)/i)
  })
  it('soft-deletes the barn and members, revokes sitter links and invites', () => {
    expect(sql).toMatch(/update public\.barns set deleted_at = stamp/)
    expect(sql).toMatch(/update public\.members set removed_at = stamp where barn_id = any\(owned\)/)
    expect(sql).toMatch(/update public\.sitter_links set revoked_at = stamp/)
    expect(sql).toMatch(/update public\.invites set revoked_at = stamp/)
    expect(sql).toMatch(/update public\.members set removed_at = stamp where user_id = p_user/)
  })
  it('is service-role only, search_path pinned, and the audit table holds ids only', () => {
    expect(sql).toMatch(/security definer\s+set search_path = public/)
    expect(sql).toMatch(/revoke all on function public\.delete_account_data\(uuid\) from public, anon, authenticated;/)
    expect(sql).toMatch(/grant execute on function public\.delete_account_data\(uuid\) to service_role;/)
    expect(sql).toMatch(/alter table public\.account_deletions enable row level security;/)
    const table = sql.slice(sql.indexOf('create table'), sql.indexOf(');', sql.indexOf('create table')))
    expect(table).not.toMatch(/name|email|username|contact/)
  })
})

describe('edge function delete-account (not deployed)', () => {
  const fn = read('../../supabase/functions/delete-account/index.ts')
  const fnCode = fn.split('\n').filter((line) => !line.trim().startsWith('//')).join('\n')
  it('learns who the caller is from the login, not from the request', () => {
    expect(fn).toMatch(/requireSignedIn\(req\)/)
    expect(fn).not.toMatch(/body\.(userId|barnId|user)/)
    expect(read('../../supabase/config.toml')).toMatch(/\[functions\.delete-account\]\s+verify_jwt = true/)
  })
  it('stops Stripe before the database changes, and stops everything if Stripe fails', () => {
    expect(fn.indexOf('stripeStopRenewal')).toBeGreaterThan(-1)
    expect(fn.indexOf('stripeStopRenewal')).toBeLessThan(fn.indexOf("rpc('delete_account_data'"))
    expect(fn).toMatch(/return json\(req, 502, \{ error: STRIPE_FAILED_MESSAGE \}\)/)
  })
  it('bans and scrubs the login, and never deletes the Auth user', () => {
    expect(fnCode).not.toMatch(/deleteUser/)
    expect(fn).toMatch(/ban_duration: BAN/)
    expect(fn).toMatch(/deleted-' \+ userId \+ '@deleted\.didyoufeed\.invalid/)
    expect(fn).toMatch(/signOut\(token, 'global'\)/)
    expect(fn).toMatch(/code === 'PGRST202' \|\| code === '42883'\) return json\(req, 503/)
  })
  it('the Stripe helper only accepts a real subscription id', () => {
    const stripe = read('../../supabase/functions/_shared/stripeApi.ts')
    expect(stripe).toMatch(/\^sub_\[A-Za-z0-9\]\+\$/)
  })
})

describe('build 128 release bookkeeping', () => {
  it('moves version.json, the service worker cache and APP_VERSION together', () => {
    expect(APP_VERSION).toBe('did-you-feed-129')
    expect(JSON.parse(read('../../public/version.json')).build).toBe('did-you-feed-129')
    expect(read('../../vite.config.ts')).toContain("cacheId: 'did-you-feed-129'")
  })
  it('new CSS uses brand variables only, no loose colors', () => {
    const css = read('../index.css')
    const block = css.slice(css.indexOf('/* Build 128'))
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(block).not.toMatch(/font-family: (?!var\(--(serif|sans)\))/)
  })
})
