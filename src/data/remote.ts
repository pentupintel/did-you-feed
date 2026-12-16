import { mustClearLocalBarn, trustedBarnId } from '../domain/accountBarn'
import { isMissingSourceColumn, type SignupSource } from '../domain/signupSource'
import { readFirstTouch } from './signupSource'
import type { RoundBaleField, Snapshot } from '../domain/types'
import { remoteCopyWins } from '../domain/syncWinner'
import { classifyEmptyWrite } from './emptyWrite'
import { applyRemoteAnimalFeedings, applyRemoteAnimalPhotos, applyRemoteAnimalVets, applyRemoteFeedLines, applyRemoteGear, applyRemoteJournalNotes, applyRemoteMeals, applyRemotePastures, applyRemoteProjects, applyRemoteProjectSignups, applyRemoteTaskAlerts, clearLocalBarn, collapseDuplicateTasks, importMissingRows, listNotices, listOutbox, loadSnapshot, removeOutboxEntries, saveMembers, saveSettings, saveSitterLink } from './db'
import { migrateLocalFeedPhotos } from './feedPhoto'
import { clearPhotoUploadHold, migrateLocalAnimalPhotos, photoColumnMissing, vetColumnMissing } from './animalPhoto'
import { migrateLocalNotePhotos } from './notePhoto'
import { confirmChanges, isPermissionDenied, SAVE_RETRY, shouldUploadWholeBarn, SyncSkip } from './syncPlan'
import type { OutboxEntry } from '../domain/types'
import { chooseBarnLink, memberBarnTitle, memberIsLive, type MemberLink } from './linkBarn'
import { browserTimeZone } from '../domain/dates'
import { forgetMemberBarn, rememberMemberBarn } from '../domain/memberBarn'
import { linkedAccountName, ownerMemberName, usernameFromAccountEmail } from '../domain/ownerAccount'
import { pushOffTarget } from '../domain/pushOff'
import { showWebPushSetup } from '../native/shell'
import { runningInStoreApp } from '../native/runtime'
import { explicitDisplayName } from '../domain/ownerSetup'
import { careRefusalCopy } from '../domain/careRefusal'
import { canEditAnimalCare } from '../domain/memberAccess'
import { ownerSignupContinuation, readIssuedRecoveryCode } from '../domain/recoveryCode'
import { releaseJoinedBarn } from './db'
import { lowFeedPicksFrom, lowFeedSentMessage } from '../domain/lowFeed'
import { readRoundBaleFields, ROUND_BALE_SENT } from '../domain/roundBale'
import { lowFeedRequestBody } from '../domain/lowFeedDelivery'
import { nextNotifyDelay, PUSH_FLUSH_MIN_MS, pushFlushJoin } from './pushFlush'
import { runQuietSyncLocked, sendOnce } from './quietSyncLock'
import { missingTable, supabase } from './supabase'
import { pullBarnFeatures } from './barnFeatures'

export type RemoteResult =
  | { ok: true; needsSetup?: boolean; already?: boolean; recoveryCode?: string }
  | { ok: false; missing: boolean; message: string }

async function functionError(error: unknown, fallback: string): Promise<string> {
  const context =
    error && typeof error === 'object' && 'context' in error
      ? (error as { context?: { json?: () => Promise<unknown> } }).context
      : undefined
  try {
    const body = await context?.json?.()
    if (body && typeof body === 'object' && 'error' in body && typeof (body as { error: unknown }).error === 'string') {
      return (body as { error: string }).error
    }
  } catch {
    /* The function body was not JSON. */
  }
  return fallback
}

function fail(error: { message?: string; code?: string } | null, fallback: string): RemoteResult {
  return {
    ok: false,
    missing: missingTable(error),
    message: missingTable(error)
      ? "The barn can't be reached right now. Try again in a moment."
      : (error?.message ?? fallback),
  }
}

export async function signUpOwner(input: { username: string; password: string; email?: string; name?: string }): Promise<RemoteResult> {
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const { ownerSignupError, ownerUsernameEmail, isDeliverableEmail, normalizeOwnerUsername } = await import('../domain/ownerAccount')
  const problem = ownerSignupError({ username: input.username, password: input.password, email: input.email ?? '' })
  if (problem) return { ok: false, missing: false, message: problem }
  const username = normalizeOwnerUsername(input.username) ?? ''
  const real = input.email && isDeliverableEmail(input.email) ? input.email.trim().toLowerCase() : ''
  const mailbox = real || ownerUsernameEmail(username)
  const displayName = input.name?.trim().slice(0, 80) ?? ''
  const created = await supabase.functions.invoke('owner-signup', {
    body: { username, password: input.password, email: real, ...(displayName ? { name: displayName } : {}) },
  })
  if (created.error) {
    const missing = /not found|404|Failed to send/i.test(created.error.message ?? '')
    if (!missing) {
      const payload = created.data as { error?: string } | null
      return { ok: false, missing: false, message: payload?.error || 'Could not create the account.' }
    }
    const { error } = await supabase.auth.signUp({
      email: mailbox,
      password: input.password,
      options: { data: { username, ...(displayName ? { name: displayName } : {}) } },
    })
    if (error) return fail(error, 'Could not create the account.')
  }
  const recoveryCode = readIssuedRecoveryCode(created.data)
  const next = ownerSignupContinuation({ realEmail: Boolean(real), recoveryCode })
  if (next === 'missing-code') {
    return { ok: false, missing: false, message: 'The account was created. Sign in, then make a recovery code from Profile before you rely on it.' }
  }
  if (next === 'show-code' && recoveryCode) {
    pendingOwnerSignIn = { email: mailbox, password: input.password }
    return { ok: true, recoveryCode }
  }
  const signedIn = await supabase.auth.signInWithPassword({ email: mailbox, password: input.password })
  if (signedIn.error) return fail(signedIn.error, 'The account was created. Sign in with that username and password.')
  return { ok: true }
}

let pendingOwnerSignIn: { email: string; password: string } | null = null

/** Sign-in waits until the owner confirms they saved the recovery code. */
export async function finishOwnerSignIn(): Promise<RemoteResult> {
  const pending = pendingOwnerSignIn
  pendingOwnerSignIn = null
  if (!pending) return { ok: true }
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const signedIn = await supabase.auth.signInWithPassword({ email: pending.email, password: pending.password })
  if (signedIn.error) return fail(signedIn.error, 'The account was created. Sign in with that username and password.')
  return { ok: true }
}

export async function signUp(email: string, password: string, name: string): Promise<RemoteResult> {
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name } },
  })
  if (error) return fail(error, 'Could not create the account.')
  if (!data.session) {
    const signedIn = await supabase.auth.signInWithPassword({ email, password })
    if (signedIn.error) return fail(signedIn.error, 'The account was created. Sign in with that email and password.')
  }
  return { ok: true }
}

export async function mintRecoveryCode(): Promise<{ ok: true; code: string } | { ok: false; message: string }> {
  if (!supabase) return { ok: false, message: "Sign-in isn't available right now." }
  const { data, error } = await supabase.functions.invoke('recovery-code', { body: {} })
  if (error) return { ok: false, message: await functionError(error, 'Could not make a recovery code.') }
  const code = data && typeof data === 'object' && 'code' in data ? String(data.code) : ''
  if (!code) return { ok: false, message: 'Could not make a recovery code.' }
  return { ok: true, code }
}

export async function resetWithRecoveryCode(input: {
  username: string
  code: string
  password: string
}): Promise<{ ok: true; code: string } | { ok: false; message: string }> {
  if (!supabase) return { ok: false, message: "Sign-in isn't available right now." }
  const { data, error } = await supabase.functions.invoke('reset-with-recovery-code', { body: input })
  if (error) return { ok: false, message: await functionError(error, 'That username or recovery code is not right.') }
  const code = data && typeof data === 'object' && 'code' in data ? String(data.code) : ''
  if (!code) return { ok: false, message: 'Could not reset the password. Try again.' }
  return { ok: true, code }
}

export async function resetPassword(email: string): Promise<RemoteResult> {
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const { passwordResetRedirect } = await import('../domain/passwordReset')
  const redirectTo = typeof window === 'undefined' ? undefined : passwordResetRedirect(window.location.origin)
  const { error } = await supabase.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined)
  if (error) return fail(error, 'Could not send the reset email.')
  return { ok: true }
}

/** The primary owner sets a password. The value is not logged. */
export async function sendMemberPasswordReset(barnId: string, memberId: string, password: string): Promise<RemoteResult> {
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const { error } = await supabase.functions.invoke('reset-member-password', { body: { barnId, memberId, password } })
  if (error) return { ok: false, missing: false, message: await functionError(error, 'Could not change that password.') }
  return { ok: true }
}

/** Change the signed-in person's password. `current` is only sent when Supabase asks for a recent sign-in. */
export async function changeMyPassword(input: { password: string; current?: string }): Promise<
  { ok: true } | { ok: false; kind: 'reauth' | 'same' | 'weak' | 'other'; message: string }
> {
  if (!supabase) return { ok: false, kind: 'other', message: "Sign-in isn't available right now." }
  const { passwordChangeFailure } = await import('../domain/accountSecurity')
  if (input.current) {
    const { data: who } = await supabase.auth.getUser()
    const email = who.user?.email
    if (!email) return { ok: false, kind: 'other', message: 'Sign in again, then try once more.' }
    const again = await supabase.auth.signInWithPassword({ email, password: input.current })
    if (again.error) return { ok: false, kind: 'reauth', message: 'That is not your current password.' }
  }
  const { error } = await supabase.auth.updateUser({ password: input.password })
  if (error) return { ok: false, ...passwordChangeFailure(error) }
  await supabase.rpc('settle_family_password')
  return { ok: true }
}

/** The email saved for password reset, or null. Only the signed-in person can read their own. */
export async function readRecoveryEmail(): Promise<string | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('my_recovery_email')
  if (error || typeof data !== 'string' || !data.includes('@')) return null
  return data
}

/** Saved apart from the sign-in address, so signing in with the username keeps working. */
export async function saveRecoveryEmail(email: string): Promise<RemoteResult> {
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const { recoveryEmailProblem } = await import('../domain/accountSecurity')
  const problem = recoveryEmailProblem(email)
  if (problem) return { ok: false, missing: false, message: problem }
  const { data, error } = await supabase.rpc('set_my_recovery_email', { p_email: email.trim().toLowerCase() })
  if (error || data !== true) return { ok: false, missing: false, message: 'Could not save that email.' }
  return { ok: true }
}

/** Forgot password. The answer never says whether the account exists or shows the address. */
export async function requestPasswordReset(login: string): Promise<'sent' | 'none' | 'unavailable'> {
  if (!supabase) return 'unavailable'
  const { readResetRequestStatus } = await import('../domain/accountSecurity')
  const { data, error } = await supabase.functions.invoke('request-password-reset', { body: { login: login.trim() } })
  if (error) return 'none'
  return readResetRequestStatus(data)
}

export async function addOwnerEmail(email: string): Promise<RemoteResult> {
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const { isDeliverableEmail } = await import('../domain/ownerAccount')
  if (!isDeliverableEmail(email)) return { ok: false, missing: false, message: 'That email does not look right.' }
  const clean = email.trim().toLowerCase()
  const { error } = await supabase.auth.updateUser({ email: clean })
  if (error) return fail(error, 'Could not save that email.')
  const { data } = await supabase.auth.getUser()
  const userId = data.user?.id
  if (userId) await supabase.from('owner_logins').update({ email: clean }).eq('user_id', userId)
  return { ok: true }
}

export async function resolveOwnerUsername(username: string): Promise<string | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('resolve_owner_username', { p_username: username.trim() })
  if (error || typeof data !== 'string' || !data.includes('@')) return null
  return data
}

export async function signIn(email: string, password: string): Promise<RemoteResult> {
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) return fail(error, 'Could not sign in.')
  return { ok: true }
}

export function clearBrowserBarnResidue(): void {
  try {
    localStorage.removeItem('dyf-pending-push')
    localStorage.removeItem('dyf-dismissed-notices')
  } catch {
    /* private mode */
  }
  try {
    sessionStorage.removeItem('dyf-checkout-pending')
    sessionStorage.removeItem('dyf-old-invite-link')
  } catch {
    /* private mode */
  }
  if (typeof caches === 'undefined') return
  void caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))).catch(() => undefined)
}

export async function signOut(): Promise<void> {
  forgetMemberBarn()
  releaseJoinedBarn()
  try {
    await supabase?.auth.signOut({ scope: 'local' })
  } catch {
    /* The phone still has to forget the barn if the network call fails. */
  }
  await clearLocalBarn()
  clearBrowserBarnResidue()
}

let linking: Promise<RemoteResult> | null = null

/** Attach this phone to the signed-in account. Reuses her barn and membership. Creates a barn only when allowCreate is set. */
export function connectBarn(options?: { allowCreate?: boolean }): Promise<RemoteResult> {
  if (linking) return linking
  linking = connectBarnOnce(options?.allowCreate === true).finally(() => {
    linking = null
  })
  return linking
}

async function connectBarnOnce(allowCreate: boolean): Promise<RemoteResult> {
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const { data: session } = await supabase.auth.getSession()
  const user = session.session?.user
  if (!user) return { ok: false, missing: false, message: 'Sign in first.' }
  let snap = await loadSnapshot()
  let create = allowCreate
  const email = user.email ?? null
  const meta = (user.user_metadata ?? {}) as { name?: unknown; username?: unknown }
  const metadataName = typeof meta.name === 'string' ? meta.name : ''
  const username = typeof meta.username === 'string' ? meta.username : usernameFromAccountEmail(email)
  if (snap.settings.userId && snap.settings.userId !== user.id) {
    await clearLocalBarn()
    clearBrowserBarnResidue()
    snap = await loadSnapshot()
    create = false
  }
  const withCoOwner = await supabase
    .from('members')
    .select('barn_id, role, name, removed_at, ends_at, co_owner')
    .eq('user_id', user.id)
  const withEnd = withCoOwner.error && /co_owner/i.test(withCoOwner.error.message ?? '')
    ? await supabase.from('members').select('barn_id, role, name, removed_at, ends_at').eq('user_id', user.id)
    : withCoOwner
  const memberQuery = withEnd.error && /ends_at/i.test(withEnd.error.message ?? '')
    ? await supabase.from('members').select('barn_id, role, name, removed_at').eq('user_id', user.id)
    : withEnd
  if (memberQuery.error) return fail(memberQuery.error, 'Could not open the barn.')
  const memberRows = memberQuery.data
  const { data: ownedRows, error: ownedError } = await supabase
    .from('barns')
    .select('id, name')
    .eq('owner_id', user.id)
    .limit(1)
  if (ownedError) return fail(ownedError, 'Could not open the barn.')
  const members = (memberRows ?? []) as MemberLink[]
  const ownedBarnId = ownedRows?.[0]?.id ?? null
  const liveMemberBarnIds = members.filter((member) => memberIsLive(member, new Date())).map((member) => member.barn_id)
  if (
    mustClearLocalBarn({
      previousUserId: snap.settings.userId ?? null,
      nextUserId: user.id,
      localBarnId: snap.settings.barnId ?? null,
      hasBarnContent:
        snap.settings.onboarded ||
        snap.horses.length > 0 ||
        snap.tasks.length > 0 ||
        snap.people.length > 0 ||
        snap.completions.length > 0,
      memberBarnIds: liveMemberBarnIds,
      ownedBarnId,
    })
  ) {
    await clearLocalBarn()
    clearBrowserBarnResidue()
    snap = await loadSnapshot()
    create = false
  }
  const ownerName = linkedAccountName({
    settingsName: snap.settings.ownerName,
    metadataName,
    username,
    email,
  })
  const barnName = snap.settings.barnName || 'My barn'
  const choice = chooseBarnLink({
    members,
    ownedBarnId,
    localBarnId: trustedBarnId(snap.settings.barnId ?? null, liveMemberBarnIds, ownedBarnId),
  })
  if (choice.kind === 'sitting-ended') {
    await saveSettings({
      ...snap.settings,
      userId: user.id,
      userEmail: email,
      role: 'sitter',
      barnId: null,
      onboarded: false,
    })
    return { ok: true }
  }
  if (choice.kind === 'create' && !create) {
    const latest = await loadSnapshot()
    if (latest.settings.barnId) return { ok: true }
    const typedName = explicitDisplayName(latest.settings.ownerName, username) || explicitDisplayName(metadataName, username)
    await saveSettings({
      ...latest.settings,
      userId: user.id,
      userEmail: email,
      role: 'owner',
      ownerName: typedName,
    })
    return { ok: true, needsSetup: true }
  }
  if (choice.kind === 'removed') {
    forgetMemberBarn()
    releaseJoinedBarn()
    await clearLocalBarn()
    clearBrowserBarnResidue()
    const fresh = await loadSnapshot()
    await saveSettings({ ...fresh.settings, userId: user.id, userEmail: email, role: null, barnId: null })
    return { ok: false, missing: false, message: 'The owner removed your access.' }
  }
  const barnId = choice.kind === 'create' ? null : choice.barnId
  let role: 'owner' | 'helper' | 'sitter' = 'owner'
  let linkedName = ownerName
  let linkedBarnName = ownedRows?.[0]?.name || barnName
  if (choice.kind === 'attach') {
    const named = await supabase.from('barns').select('name').eq('id', choice.barnId).maybeSingle()
    const ownedHere = ownedRows?.[0]?.id === choice.barnId ? ownedRows[0].name : ''
    linkedBarnName = memberBarnTitle({
      remoteName: named.data?.name,
      lookupFailed: Boolean(named.error) || !named.data,
      localName: snap.settings.barnName.trim() || ownedHere,
    })
    role = choice.role
    const ownerPerson = snap.people.find((person) => !person.deletedAt && person.role === 'owner')
    linkedName =
      choice.role === 'owner'
        ? ownerMemberName({
            preferred: ownerPerson?.name || snap.settings.ownerName,
            username,
            existing: choice.name,
          })
        : linkedAccountName({
            settingsName: choice.name,
            metadataName,
            username,
            email,
            helper: true,
          })
  } else {
    const ensured = await ensureOwnerMember(choice.kind === 'add-owner' ? choice.barnId : null, user.id, linkedName, linkedBarnName, username)
    if (!ensured.ok) {
      if (ensured.removed) {
        await saveSettings({ ...snap.settings, userId: user.id, userEmail: email, barnId: null, role: null })
        return { ok: false, missing: false, message: 'The owner removed your access.' }
      }
      return ensured.result
    }
    linkedName = ensured.name
    linkedBarnName = ensured.barnName
    await rememberAccount(snap, {
      barnId: ensured.barnId,
      userId: user.id,
      email,
      role: 'owner',
      ownerName: linkedName,
      barnName: linkedBarnName,
    })
    await pullAndCollapse(ensured.barnId, snap.settings.deviceId)
    return pushLocalBarn()
  }
  const attached = members.find((member) => member.barn_id === barnId)
  await rememberAccount(snap, {
    barnId: barnId ?? '',
    userId: user.id,
    email,
    role,
    coOwner: attached?.co_owner === true,
    ownerName: linkedName,
    barnName: linkedBarnName,
  })
  if (barnId) await pullAndCollapse(barnId, snap.settings.deviceId)
  return pushLocalBarn()
}

/** Owners can stop asking "Water checked" at feedings. Helpers leave the barn switch alone. */
export async function saveAskWaterChecked(on: boolean): Promise<void> {
  const snap = await loadSnapshot()
  if (!canEditAnimalCare(snap.settings.role, snap.settings.coOwner)) return
  await saveSettings({ ...snap.settings, askWaterChecked: on })
  const barnId = snap.settings.barnId
  if (!barnId || !supabase) return
  const localUpdatedAt = new Date().toISOString()
  const saved = await supabase.from('barns').update({
    ask_water_checked: on,
    updated_at: localUpdatedAt,
  }).eq('id', barnId).select('id')
  if (saved.error) {
    const refusal = careRefusalCopy(saved.error)
    if (refusal) noteTold(refusal)
    else if (!/ask_water_checked|schema cache|does not exist/i.test(saved.error.message ?? '')) {
      console.error('Could not save the water checked setting', saved.error.message)
    }
    return
  }
  if (!Array.isArray(saved.data) || saved.data.length > 0) return
  const decision = await classifyEmptyWrite('barns', barnId, localUpdatedAt)
  if (decision === 'adopt') {
    await rememberAskWaterChecked(barnId)
    return
  }
  if (decision === 'deny') {
    const refusal = careRefusalCopy({ message: EMPTY_WRITE_DENIED, code: '42501' })
    if (refusal) noteTold(refusal)
  }
}

/**
 * Owners can turn the Need round bale button off (or back on), and name up to 4 fields for its sheet.
 * Same path as the water switch: columns on public.barns. Owner or co-owner only.
 * A barn without the columns keeps the button hidden and has no fields.
 */
type RoundBaleChange = { on?: boolean; fields?: RoundBaleField[] }

async function saveRoundBale(change: RoundBaleChange): Promise<void> {
  const snap = await loadSnapshot()
  if (!canEditAnimalCare(snap.settings.role, snap.settings.coOwner)) return
  const fields = change.fields === undefined ? undefined : readRoundBaleFields(change.fields)
  const before = { roundBaleButton: snap.settings.roundBaleButton ?? null, roundBaleFields: snap.settings.roundBaleFields ?? null }
  await saveSettings({
    ...snap.settings,
    ...(change.on === undefined ? {} : { roundBaleButton: change.on }),
    ...(fields === undefined ? {} : { roundBaleFields: fields }),
  })
  const barnId = snap.settings.barnId
  if (!barnId || !supabase) return
  const putBack = async () => {
    // The server did not take it. Put the switch back so this phone does not show a wrong answer.
    const now = await loadSnapshot()
    await saveSettings({ ...now.settings, ...before })
  }
  const localUpdatedAt = new Date().toISOString()
  const saved = await supabase.from('barns').update({
    ...(change.on === undefined ? {} : { round_bale_button: change.on }),
    ...(fields === undefined ? {} : { round_bale_fields: fields }),
    updated_at: localUpdatedAt,
  }).eq('id', barnId).select('id')
  if (saved.error) {
    const refusal = careRefusalCopy(saved.error)
    if (refusal) noteTold(refusal)
    const columnGone = /round_bale_button|round_bale_fields|schema cache|does not exist/i.test(saved.error.message ?? '')
    if (!refusal && !columnGone) console.error('Could not save the round bale setting', saved.error.message)
    await putBack()
    return
  }
  if (!Array.isArray(saved.data) || saved.data.length > 0) return
  const decision = await classifyEmptyWrite('barns', barnId, localUpdatedAt)
  if (decision === 'adopt') {
    await rememberRoundBaleButton(barnId)
    return
  }
  if (decision === 'deny') {
    const refusal = careRefusalCopy({ message: EMPTY_WRITE_DENIED, code: '42501' })
    if (refusal) noteTold(refusal)
    await putBack()
  }
}

export async function saveRoundBaleButton(on: boolean): Promise<void> {
  await saveRoundBale({ on })
}

export async function saveRoundBaleFields(fields: RoundBaleField[]): Promise<void> {
  await saveRoundBale({ fields })
}

/** Read the barn's round bale switch and fields. A failed read leaves this phone's last answer alone. Missing columns mean off, no fields. */
async function rememberRoundBaleButton(barnId: string): Promise<void> {
  if (!supabase) return
  const { data, error } = await supabase.from('barns').select('round_bale_button, round_bale_fields').eq('id', barnId).maybeSingle()
  if (error) {
    if (/round_bale_button|round_bale_fields|schema cache|does not exist|42703/i.test(`${error.message ?? ''} ${error.code ?? ''}`)) {
      const snap = await loadSnapshot()
      if (snap.settings.roundBaleButton || (snap.settings.roundBaleFields ?? []).length > 0) {
        await saveSettings({ ...snap.settings, roundBaleButton: false, roundBaleFields: [] })
      }
    }
    return
  }
  if (!data) return
  const on = data.round_bale_button === true
  const fields = readRoundBaleFields(data.round_bale_fields)
  const snap = await loadSnapshot()
  const same =
    (snap.settings.roundBaleButton ?? false) === on &&
    JSON.stringify(readRoundBaleFields(snap.settings.roundBaleFields)) === JSON.stringify(fields)
  if (same) return
  await saveSettings({ ...snap.settings, roundBaleButton: on, roundBaleFields: fields })
}

async function rememberAskWaterChecked(barnId: string): Promise<void> {
  if (!supabase) return
  const { data, error } = await supabase.from('barns').select('ask_water_checked').eq('id', barnId).maybeSingle()
  if (error) {
    if (!/ask_water_checked|schema cache|does not exist/i.test(error.message ?? '')) {
      console.error('Could not read the water checked setting', error.message)
    }
    return
  }
  if (!data) return
  const ask = data.ask_water_checked === false ? false : true
  const snap = await loadSnapshot()
  if (snap.settings.askWaterChecked === ask) return
  await saveSettings({ ...snap.settings, askWaterChecked: ask })
}

async function pullAndCollapse(barnId: string, deviceId: string): Promise<void> {
  const pulled = await pullMissingBarn(barnId, deviceId)
  await collapseDuplicateTasks(pulled?.taskIds, pulled?.chipIds, pulled?.animalIds, pulled?.peopleIds)
}

/** Copy barn rows this phone does not have yet. A newer server row replaces the local copy. */
async function pullMissingBarn(
  barnId: string,
  deviceId: string,
  adoptTies = false,
): Promise<{ taskIds: string[]; chipIds: string[]; animalIds: string[]; peopleIds: string[] } | null> {
  if (!supabase) return null
  const [animals, people, tasks, events, completions, chips] = await Promise.all([
    supabase.from('animals').select('*').eq('barn_id', barnId),
    supabase.from('people').select('*').eq('barn_id', barnId),
    supabase.from('tasks').select('*').eq('barn_id', barnId),
    supabase.from('events').select('*').eq('barn_id', barnId),
    supabase.from('completions').select('*').eq('barn_id', barnId),
    supabase.from('chips').select('*').eq('barn_id', barnId),
  ])
  if (animals.error || people.error || tasks.error || events.error || completions.error || chips.error) return null
  const assignments = await supabase.from('task_assignments').select('*').eq('barn_id', barnId)
  const memberRows = await supabase.from('members').select('id, name, removed_at, user_id, role').eq('barn_id', barnId)
  if (!memberRows.error) {
    await saveMembers(
      (memberRows.data ?? []).map((row) => ({
        id: String(row.id),
        name: String(row.name ?? ''),
        removedAt: row.removed_at ? String(row.removed_at) : null,
        userId: row.user_id ? String(row.user_id) : null,
        role: row.role === 'owner' || row.role === 'helper' || row.role === 'sitter' ? row.role : null,
      })),
    )
  }
  const stamp = (row: { created_at?: string; updated_at?: string; deleted_at?: string | null; device_id?: string | null }) => ({
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
    deletedAt: row.deleted_at ?? null,
    syncStatus: 'synced' as const,
    deviceId: row.device_id || deviceId,
  })
  const day = (value: unknown) => String(value ?? '').slice(0, 10)
  const feed = await supabase.from('feed_lines').select('*').eq('barn_id', barnId)
  const feedMissing = missingTable(feed.error)
  if (feed.error && !feedMissing) console.error('Could not read feed lines', feed.error.message)
  const timed = await supabase.from('animal_feedings').select('*').eq('barn_id', barnId)
  const timedMissing = missingTable(timed.error)
  if (timed.error && !timedMissing) console.error('Could not read per-feeding feed', timed.error.message)
  const animalFeedings = timedMissing
    ? []
    : (timed.data ?? []).map((row) => ({
        id: String(row.id),
        horseId: String(row.horse_id),
        taskId: String(row.task_id),
        grain: String(row.grain ?? ''),
        hay: String(row.hay ?? ''),
        supplements: String(row.supplements ?? ''),
        medications: String(row.medications ?? ''),
        ...stamp(row),
      }))
  const feedLines = feedMissing
    ? []
    : (feed.data ?? []).map((row) => {
        const photos = [0, 1, 2].flatMap((slot) => {
          const path = row[`photo_${slot}`]
          if (typeof path !== 'string' || !path) return []
          return [{ slot, dataUrl: null, path }]
        })
        return {
          id: String(row.id),
          horseId: String(row.horse_id),
          position: Number(row.position ?? 0),
          text: String(row.text ?? ''),
          photos,
          ...stamp(row),
        }
      })
  await importMissingRows({
    animalFeedings,
    horses: (animals.data ?? []).map((row) => ({
      id: String(row.id),
      name: String(row.name ?? ''),
      type: row.type === 'cow' || row.type === 'donkey' || row.type === 'pig' || row.type === 'chicken' || row.type === 'goat' || row.type === 'dog' || row.type === 'cat' || row.type === 'rabbit' || row.type === 'other' ? row.type : 'horse',
      flockCount: typeof row.flock_count === 'number' ? row.flock_count : null,
      typeLabel: String(row.type_label ?? ''),
      color: row.color || 'chestnut',
      notes: String(row.notes ?? ''),
      feed: String(row.feed ?? ''),
      supplements: String(row.supplements ?? ''),
      feedByTime: Boolean(row.feed_by_time),
      sitterNotes: String(row.sitter_notes ?? ''),
      stall: row.stall ? String(row.stall) : null,
      turnout: row.turnout ? String(row.turnout) : null,
      archived: Boolean(row.archived),
      photoDataUrl: null,
      photoPath: row.photo_path ? String(row.photo_path) : null,
      ...(row.pasture_id ? { pastureId: String(row.pasture_id) } : {}),
      ...contactFields(row),
      ...stamp(row),
    })),
    people: (people.data ?? []).map((row) => ({
      id: String(row.id),
      name: String(row.name ?? ''),
      role: row.role === 'owner' ? 'owner' as const : 'helper' as const,
      ...stamp(row),
    })),
    tasks: (tasks.data ?? []).flatMap((row) => {
      const kind = row.kind
      if (kind !== 'feeding' && kind !== 'hay' && kind !== 'care' && kind !== 'other' && kind !== 'extra' && kind !== 'med') return []
      const repeat = row.repeat && typeof row.repeat === 'object' ? row.repeat : { type: 'once' as const }
      return [{
        id: String(row.id),
        title: String(row.title ?? ''),
        kind,
        horseIds: Array.isArray(row.horse_ids) ? row.horse_ids.map(String) : [],
        time: row.time ? String(row.time) : null,
        startDate: day(row.start_date),
        repeat,
        pinToTodayOn: row.pin_to_today_on ? day(row.pin_to_today_on) : null,
        showOnCalendar: Boolean(row.show_on_calendar),
        alerts: row.alerts !== false,
        medDays: row.med_days ?? null,
        dose: row.dose ? String(row.dose) : null,
        notes: String(row.notes ?? ''),
        choreType: row.chore_type ? String(row.chore_type) : null,
        endDate: row.end_date ? day(row.end_date) : null,
        spanDays: row.span_days ?? null,
        skipDates: Array.isArray(row.skip_dates) ? row.skip_dates.map((day: unknown) => String(day).slice(0, 10)) : [],
        createdBy: row.created_by ? String(row.created_by) : null,
        deletedBy: row.deleted_by ? String(row.deleted_by) : null,
        assigneePersonId: row.assignee_person_id ? String(row.assignee_person_id) : null,
        assigneeName: row.assignee_name ? String(row.assignee_name) : null,
        ...stamp(row),
      }]
    }),
    events: (events.data ?? []).map((row) => ({
      id: String(row.id),
      title: String(row.title ?? ''),
      type: row.type || 'other',
      date: day(row.date),
      time: row.time ? String(row.time) : null,
      horseIds: Array.isArray(row.horse_ids) ? row.horse_ids.map(String) : [],
      notes: String(row.notes ?? ''),
      attended: Boolean(row.attended),
      pinToTodayOn: row.pin_to_today_on ? day(row.pin_to_today_on) : null,
      remind: row.remind !== false,
      ...stamp(row),
    })),
    completions: (completions.data ?? []).flatMap((row) => {
      if (!row.task_id) return []
      return [{
        id: String(row.id),
        taskId: String(row.task_id),
        date: day(row.date),
        horseIds: Array.isArray(row.horse_ids) ? row.horse_ids.map(String) : [],
        titleSnapshot: String(row.title_snapshot ?? ''),
        kindSnapshot: row.kind_snapshot || 'other',
        horseNamesSnapshot: Array.isArray(row.horse_names) ? row.horse_names.map(String) : [],
        waterFilled: Boolean(row.water_filled),
        stallsCleaned: Boolean(row.stalls_cleaned),
        waterChecked: row.water_checked === true,
        chips: Array.isArray(row.chips) ? row.chips.map(String) : [],
        note: String(row.note ?? ''),
        doseLogged: Boolean(row.dose_logged),
        result: row.result ? String(row.result) : null,
        doseSnapshot: row.dose_snapshot ? String(row.dose_snapshot) : null,
        medDay: row.med_day ?? null,
        medTotal: row.med_total ?? null,
        personId: null,
        personNameSnapshot: row.person_name ? String(row.person_name) : null,
        chipHorses: Array.isArray(row.chip_horses) ? row.chip_horses : [],
        photoDataUrl: null,
        photoPath: row.photo_path ? String(row.photo_path) : null,
        ...stamp(row),
      }]
    }),
    assignments: assignments.error
      ? []
      : (assignments.data ?? []).map((row) => ({
          id: String(row.id),
          taskId: String(row.task_id),
          date: day(row.date),
          personId: row.person_id ? String(row.person_id) : null,
          assigneeName: row.assignee_name ? String(row.assignee_name) : null,
          time: row.time ? String(row.time) : null,
          notes: row.notes == null ? null : String(row.notes),
          ...stamp(row),
        })),
    chips: (chips.data ?? []).map((row) => ({
      id: String(row.id),
      label: String(row.label ?? ''),
      sort: Number(row.sort ?? 0),
      scope: row.scope === 'horse' ? 'horse' as const : 'barn' as const,
      ...stamp(row),
    })),
    feedLines,
  }, adoptTies)
  await applyRemoteFeedLines(feedLines, adoptTies)
  await applyRemoteAnimalFeedings(animalFeedings, adoptTies)
  const gearQuery = await supabase.from('animal_gear').select('*').eq('barn_id', barnId)
  if (!gearQuery.error) {
    await applyRemoteGear(
      (gearQuery.data ?? []).map((row) => ({
        id: String(row.id),
        horseId: String(row.horse_id),
        gearType: row.gear_type === 'blanket' ? 'blanket' as const : 'sheet' as const,
        name: String(row.name ?? ''),
        color: String(row.color ?? ''),
        whenToUse: String(row.when_to_use ?? ''),
        whereStored: String(row.where_stored ?? ''),
        ...stamp(row),
      })),
      adoptTies,
    )
  }
  const mealQuery = await supabase.from('meal_items').select('*').eq('barn_id', barnId)
  if (!mealQuery.error) {
    await applyRemoteMeals(
      (mealQuery.data ?? []).map((row) => ({
        id: String(row.id),
        horseId: String(row.horse_id),
        taskId: String(row.task_id ?? ''),
        lineId: row.line_id ? String(row.line_id) : null,
        name: String(row.name ?? ''),
        amount: String(row.amount ?? ''),
        unit: String(row.unit ?? ''),
        prep: String(row.prep ?? ''),
        ...stamp(row),
      })),
      adoptTies,
    )
  }
  const noteQuery = await supabase.from('journal_notes').select('*').eq('barn_id', barnId)
  if (!noteQuery.error) {
    await applyRemoteJournalNotes(
      (noteQuery.data ?? []).map((row) => ({
        id: String(row.id),
        horseId: row.horse_id ? String(row.horse_id) : null,
        noteDate: String(row.note_date ?? '').slice(0, 10),
        body: String(row.body ?? ''),
        authorId: row.author_id ? String(row.author_id) : null,
        authorName: String(row.author_name ?? ''),
        ...(Array.isArray(row.photos) ? { photos: row.photos.map(String) } : {}),
        ...stamp(row),
      })),
      adoptTies,
    )
  }
  const featureRows = await pullBarnFeatures(barnId)
  if (featureRows.pastures) {
    const pastureQuery = await supabase.from('pastures').select('*').eq('barn_id', barnId)
    if (!pastureQuery.error) {
      await applyRemotePastures(
        (pastureQuery.data ?? []).map((row) => ({
          id: String(row.id),
          name: String(row.name ?? ''),
          sort: Number(row.sort ?? 0),
          ...stamp(row),
        })),
        adoptTies,
      )
    }
  }
  if (featureRows.projects) {
    const projectQuery = await supabase.from('projects').select('*').eq('barn_id', barnId)
    if (!projectQuery.error) {
      await applyRemoteProjects(
        (projectQuery.data ?? []).map((row) => ({
          id: String(row.id),
          title: String(row.title ?? ''),
          details: String(row.details ?? ''),
          dueDate: row.due_date ? String(row.due_date).slice(0, 10) : null,
          needed: Math.max(1, Number(row.needed ?? 1)),
          authorId: row.author_id ? String(row.author_id) : null,
          authorName: String(row.author_name ?? ''),
          doneAt: row.done_at ? String(row.done_at) : null,
          doneById: row.done_by_id ? String(row.done_by_id) : null,
          doneByName: row.done_by_name ? String(row.done_by_name) : null,
          doneNote: String(row.done_note ?? ''),
          ...stamp(row),
        })),
        adoptTies,
      )
    }
    const signupQuery = await supabase.from('project_signups').select('*').eq('barn_id', barnId)
    if (!signupQuery.error) {
      await applyRemoteProjectSignups(
        (signupQuery.data ?? []).map((row) => ({
          id: String(row.id),
          projectId: String(row.project_id),
          userId: row.user_id ? String(row.user_id) : null,
          personName: String(row.person_name ?? ''),
          ...stamp(row),
        })),
        adoptTies,
      )
    }
  }
  await applyRemoteTaskAlerts(
    (tasks.data ?? []).map((row) => ({
      id: String(row.id),
      alerts: row.alerts !== false,
      updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
    })),
  )
  const contactRows = (animals.data ?? []).filter((row) => hasContactColumns(row))
  await applyRemoteAnimalVets(
    contactRows.map((row) => ({
      id: String(row.id),
      ...contactFields(row),
      updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
    })),
  )
  await applyRemoteAnimalPhotos(
    (animals.data ?? []).map((row) => ({
      id: String(row.id),
      photoPath: row.photo_path ? String(row.photo_path) : null,
    })),
  )
  await rememberAskWaterChecked(barnId)
  await rememberRoundBaleButton(barnId)
  const liveId = (rows: { id?: unknown; deleted_at?: string | null }[] | null) =>
    (rows ?? []).filter((row) => row.id && !row.deleted_at).map((row) => String(row.id))
  return {
    taskIds: liveId(tasks.data),
    chipIds: liveId(chips.data),
    animalIds: liveId(animals.data),
    peopleIds: liveId(people.data),
  }
}

async function rememberAccount(
  snap: Snapshot,
  account: { barnId: string; userId: string; email: string | null; role: 'owner' | 'helper' | 'sitter'; ownerName: string; barnName: string; coOwner?: boolean | null },
): Promise<void> {
  const zone = snap.settings.timezone || browserTimeZone()
  if (account.role === 'helper' || account.role === 'sitter') rememberMemberBarn(account.barnId)
  await saveSettings({
    ...snap.settings,
    barnId: account.barnId,
    userId: account.userId,
    userEmail: account.email,
    role: account.role,
    coOwner: account.coOwner === true,
    ownerName: account.ownerName,
    barnName: account.barnName,
    onboarded: true,
    timezone: zone,
  })
  if (account.role === 'owner' && !snap.settings.timezone && supabase) {
    const { error } = await supabase.from('barns').update({ timezone: zone }).eq('id', account.barnId)
    if (error && !/timezone/i.test(error.message ?? '')) console.error('Could not save the barn clock')
  }
}

async function ensureOwnerMember(
  existingBarnId: string | null,
  userId: string,
  ownerName: string,
  barnName: string,
  username: string | null = null,
): Promise<{ ok: true; barnId: string; barnName: string; name: string; removed?: false } | { ok: false; removed?: boolean; result: RemoteResult }> {
  if (!supabase) return { ok: false, result: { ok: false, missing: false, message: "Sign-in isn't available right now." } }
  let barnId = existingBarnId
  let linkedBarnName = barnName
  if (!barnId) {
    const local = await loadSnapshot()
    const zone = local.settings.timezone || browserTimeZone()
    const created: { name: string; owner_id: string; timezone: string; ask_water_checked?: boolean; signup_source?: SignupSource } = {
      name: barnName,
      owner_id: userId,
      timezone: zone,
    }
    if (local.settings.askWaterChecked === false) created.ask_water_checked = false
    const firstTouch = readFirstTouch()
    if (firstTouch) created.signup_source = firstTouch
    let { data: barn, error } = await supabase.from('barns').insert(created).select('id, name').single()
    if (error && created.signup_source && isMissingSourceColumn(error.message)) {
      // Build 126: the signup_source column arrives with its own migration. Until then, create the barn without it.
      delete created.signup_source
      const plain = await supabase.from('barns').insert(created).select('id, name').single()
      barn = plain.data
      error = plain.error
    }
    if (error && /ask_water_checked|timezone/i.test(error.message ?? '')) {
      const again = await supabase.from('barns').insert({ name: barnName, owner_id: userId }).select('id, name').single()
      barn = again.data
      error = again.error
    }
    const createdId = barn?.id ? String(barn.id) : ''
    if (error || !createdId) return { ok: false, result: fail(error, 'Could not create the barn.') }
    barnId = createdId
    linkedBarnName = barn?.name || barnName
  }
  const { error: memberError } = await supabase.from('members').insert({
    barn_id: barnId,
    user_id: userId,
    name: ownerName,
    role: 'owner',
  })
  if (!memberError) return { ok: true, barnId, barnName: linkedBarnName, name: ownerName }
  if (memberError.code !== '23505') return { ok: false, result: fail(memberError, 'Could not add you as the owner.') }
  const { data: existing } = await supabase
    .from('members')
    .select('name, removed_at')
    .eq('user_id', userId)
    .eq('barn_id', barnId)
    .maybeSingle()
  if (existing?.removed_at) return { ok: false, removed: true, result: { ok: false, missing: false, message: 'Removed' } }
  const name = ownerMemberName({ preferred: ownerName, username, existing: existing?.name })
  if (name && existing?.name !== name) {
    const { error: renameError } = await supabase.from('members').update({ name }).eq('user_id', userId).eq('barn_id', barnId)
    if (renameError) console.error('Could not rename the owner on the barn', renameError.message)
  }
  return { ok: true, barnId, barnName: linkedBarnName, name: renameErrorName(name, existing?.name) }
}

function renameErrorName(preferred: string, existing: string | null | undefined): string {
  return preferred || existing || 'Owner'
}

export async function pushLocalBarn(): Promise<RemoteResult> {
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const snap = await loadSnapshot()
  const barnId = snap.settings.barnId
  if (!barnId) return { ok: false, missing: false, message: "This barn isn't shared yet." }
  if (snap.settings.role === 'helper') return { ok: true }
  if (
    !shouldUploadWholeBarn({
      horses: snap.horses.length,
      people: snap.people.length,
      tasks: snap.tasks.length,
      events: snap.events.length,
      completions: snap.completions.length,
    })
  ) {
    return { ok: true }
  }
  const rows: Array<{ table: string; rows: Record<string, unknown>[] }> = [
    { table: 'animals', rows: snap.horses.map((row) => horseRow(barnId, row)) },
    { table: 'people', rows: snap.people.map((row) => personRow(barnId, row)) },
    { table: 'tasks', rows: snap.tasks.map((row) => taskRow(barnId, row)) },
    { table: 'events', rows: snap.events.map((row) => eventRow(barnId, row)) },
    { table: 'completions', rows: snap.completions.map((row) => completionRow(barnId, row)) },
    { table: 'chips', rows: snap.chips.map((row) => chipRow(barnId, row)) },
  ]
  for (const batch of rows) {
    if (batch.rows.length === 0) continue
    let { error } = await supabase.from(batch.table).upsert(batch.rows)
    if (error && batch.table === 'animals' && animalColumnFallback(error.message ?? '')) {
      console.error('An animal column is not in the barn yet. The detail stays on this phone.')
      error = (await supabase.from('animals').upsert(snap.horses.map((row) => horseRow(barnId, row)))).error
    }
    if (error && batch.table === 'completions' && /water_checked/i.test(error.message ?? '')) {
      includeWaterChecked = false
      error = (await supabase.from('completions').upsert(snap.completions.map((row) => completionRow(barnId, row)))).error
    }
    if (error) return fail(error, 'Could not save to the barn.')
  }
  const notices = await listNotices()
  const noticeRows = notices
    .filter((notice) => notice.kind !== 'who_fed')
    .map((notice) => ({
      id: notice.id,
      barn_id: barnId,
      kind: notice.kind,
      body: notice.body,
      task_id: notice.taskId,
      created_at: notice.createdAt,
    }))
  if (noticeRows.length > 0) await upsertNotices(noticeRows)
  await saveSettings({ ...snap.settings, lastSyncAt: new Date().toISOString() })
  schedulePushFlush(0)
  return { ok: true }
}

const PUSH_QUEUE = 'dyf-pending-push'
let pushFlushing = false
let pushFollowUp = false
let pushTimer = 0
let pushDelayMs = 0

export function queueBarnPush(completionId: string): void {
  if (!import.meta.env.VITE_VAPID_PUBLIC_KEY) return
  const ids = readPushQueue().filter((id) => id !== completionId)
  ids.push(completionId)
  writePushQueue(ids.slice(-20))
  schedulePushFlush(2000)
}

function schedulePushFlush(ms: number): void {
  if (pushFlushJoin(pushFlushing) === 'wait') {
    pushFollowUp = true
    return
  }
  if (pushTimer) return
  pushTimer = window.setTimeout(() => {
    pushTimer = 0
    void flushBarnPushes()
  }, ms)
}

async function flushBarnPushes(): Promise<void> {
  if (!import.meta.env.VITE_VAPID_PUBLIC_KEY || !supabase) return
  if (pushFlushJoin(pushFlushing) === 'wait') {
    pushFollowUp = true
    return
  }
  pushFlushing = true
  let retry = false
  try {
    const left: string[] = []
    for (const id of readPushQueue()) {
      const { data, error } = await supabase.functions.invoke('notify-barn', {
        body: { completionId: id, tzOffset: new Date().getTimezoneOffset() },
      })
      const again = Boolean(error) || Boolean(data && typeof data === 'object' && 'retry' in data && data.retry)
      if (again) {
        left.push(id)
        retry = true
      }
    }
    writePushQueue(left)
  } finally {
    pushFlushing = false
    const follow = pushFollowUp
    pushFollowUp = false
    if (retry) {
      pushDelayMs = nextNotifyDelay(pushDelayMs, true)
      schedulePushFlush(pushDelayMs)
    } else if (follow && readPushQueue().length > 0) {
      pushDelayMs = 0
      schedulePushFlush(PUSH_FLUSH_MIN_MS)
    } else {
      pushDelayMs = 0
    }
  }
}

type NoticeWrite = { id: string; barn_id: string; kind: string; body: string; task_id: string | null; created_at?: string }

/** Insert a new notice. An existing id is left as-is when an update would hit the old row policy. */
async function upsertNotices(rows: NoticeWrite[]): Promise<void> {
  if (!supabase || rows.length === 0) return
  const merged = await supabase.from('notices').upsert(rows, { onConflict: 'id' })
  if (!merged.error) return
  const blocked = merged.error.code === '42501' || /row-level security/i.test(merged.error.message ?? '')
  if (!blocked) {
    console.error('Could not save notices', merged.error.message)
    return
  }
  const inserted = await supabase.from('notices').upsert(rows, { onConflict: 'id', ignoreDuplicates: true })
  if (inserted.error) console.error('Could not save notices', inserted.error.message)
}

function readPushQueue(): string[] {
  try {
    const raw = localStorage.getItem(PUSH_QUEUE)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0) : []
  } catch {
    return []
  }
}

function writePushQueue(ids: string[]): void {
  try {
    localStorage.setItem(PUSH_QUEUE, JSON.stringify(ids))
  } catch {
    // A private browser can refuse storage. The in-app notice still shows.
  }
}

export const PUSH_CLAIM_FAILURE = "Couldn't turn on notifications. Try again."

/** Never surface a database error. The raw text stays in the console. */
export function pushClaimError(error: { message?: string; code?: string } | null): RemoteResult {
  console.error('claim_push_subscription', error)
  return { ok: false, missing: false, message: PUSH_CLAIM_FAILURE }
}

export async function savePushSubscription(subscription: PushSubscription): Promise<RemoteResult> {
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const snap = await loadSnapshot()
  if (!snap.settings.barnId) return { ok: false, missing: false, message: 'Sign in before turning on notices.' }
  const { data: session } = await supabase.auth.getSession()
  const userId = session.session?.user.id
  if (!userId) return { ok: false, missing: false, message: 'Sign in before turning on notices.' }
  const json = subscription.toJSON()
  const p256dh = json.keys?.p256dh
  const auth = json.keys?.auth
  if (!subscription.endpoint || !p256dh || !auth) {
    return { ok: false, missing: false, message: 'This phone could not turn on notices.' }
  }
  const { error } = await supabase.rpc('claim_push_subscription', {
    p_endpoint: subscription.endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_barn: snap.settings.barnId,
    p_device_label: deviceLabel(),
  })
  if (error) return pushClaimError(error)
  return { ok: true }
}

/** After a sign-in, the phone's existing push endpoint belongs to the person now signed in. */
export async function reclaimPushSubscription(): Promise<void> {
  // TODO: native push. Web push subscriptions are not claimed inside the store app.
  if (!showWebPushSetup(runningInStoreApp())) return
  if (!supabase || !import.meta.env.VITE_VAPID_PUBLIC_KEY) return
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  if (!('serviceWorker' in navigator)) return
  try {
    const registration = await navigator.serviceWorker.ready
    const existing = await registration.pushManager.getSubscription()
    if (!existing) return
    await savePushSubscription(existing)
  } catch (error) {
    console.error('claim_push_subscription', error)
  }
}

/** Stop notices on this phone. Other devices and other people keep theirs. */
export async function dropPushSubscription(endpoint: string): Promise<RemoteResult> {
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const { data: session } = await supabase.auth.getSession()
  const target = pushOffTarget({ endpoint, userId: session.session?.user.id })
  if (!target) return { ok: false, missing: false, message: 'Sign in before turning off notices.' }
  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', target.endpoint).eq('user_id', target.userId)
  if (error) {
    console.error('push_subscriptions', error)
    return { ok: false, missing: false, message: "Couldn't turn off notifications. Try again." }
  }
  return { ok: true }
}

function deviceLabel(): string {
  const ua = navigator.userAgent
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Android/.test(ua)) return 'Android'
  if (/Mac/.test(ua)) return 'Mac'
  if (/Windows/.test(ua)) return 'Windows'
  return 'Browser'
}

export async function removeMember(memberId: string): Promise<RemoteResult> {
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const { error } = await supabase.rpc('remove_member', { p_member: memberId })
  if (error) return fail(error, 'Could not remove that person.')
  return { ok: true }
}

export async function listMembers(): Promise<{ id: string; name: string; role: string; removed_at: string | null; ends_at: string | null; co_owner: boolean; user_id: string | null }[]> {
  if (!supabase) return []
  const snap = await loadSnapshot()
  if (!snap.settings.barnId) return []
  const withCo = await supabase
    .from('members')
    .select('id, name, role, removed_at, ends_at, co_owner, user_id')
    .eq('barn_id', snap.settings.barnId)
    .order('created_at')
  const withEnd = withCo.error && /co_owner/i.test(withCo.error.message ?? '')
    ? await supabase.from('members').select('id, name, role, removed_at, ends_at, user_id').eq('barn_id', snap.settings.barnId).order('created_at')
    : withCo
  const query = withEnd.error && /ends_at/i.test(withEnd.error.message ?? '')
    ? await supabase.from('members').select('id, name, role, removed_at, user_id').eq('barn_id', snap.settings.barnId).order('created_at')
    : withEnd
  return (query.data ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name ?? ''),
    role: String(row.role ?? ''),
    removed_at: row.removed_at ? String(row.removed_at) : null,
    ends_at: 'ends_at' in row && row.ends_at ? String(row.ends_at) : null,
    co_owner: 'co_owner' in row && row.co_owner === true,
    user_id: 'user_id' in row && row.user_id ? String(row.user_id) : null,
  }))
}

export async function setMemberAccess(input: {
  memberId: string
  role: 'helper' | 'sitter'
  endsAt: string | null
  coOwner: boolean
}): Promise<RemoteResult> {
  if (!supabase) return { ok: false, missing: false, message: "Sign-in isn't available right now." }
  const { error } = await supabase.rpc('set_member_access', {
    p_member: input.memberId,
    p_role: input.role,
    p_ends: input.endsAt,
    p_co_owner: input.coOwner,
  })
  if (error && (error.code === 'PGRST202' || error.code === '42883')) {
    return { ok: false, missing: false, message: 'Access changes need the latest barn update.' }
  }
  if (error) return fail(error, 'Could not change that access.')
  return { ok: true }
}

export async function createSitter(name: string, days: number, endDate: string | null): Promise<{ ok: true; token: string; expiresAt: string } | RemoteResult> {
  const snap = await loadSnapshot()
  const expiresAt = endDate
    ? new Date(`${endDate}T23:59:00`).toISOString()
    : new Date(Date.now() + Math.max(days, 1) * 86400000).toISOString()
  const localToken = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '')
  if (supabase && snap.settings.barnId) {
    const { data, error } = await supabase.rpc('create_sitter_link', {
      p_barn: snap.settings.barnId,
      p_name: name.trim(),
      p_days: days,
      p_end: endDate ? expiresAt : null,
    })
    if (!error && data) {
      const token = String(data)
      await saveSitterLink({
        id: crypto.randomUUID(),
        name: name.trim(),
        token,
        expiresAt,
        revokedAt: null,
        days,
        createdAt: new Date().toISOString(),
      })
      return { ok: true, token, expiresAt }
    }
    if (error && !missingTable(error)) return fail(error, 'Could not create the sitter link.')
  }
  await saveSitterLink({
    id: crypto.randomUUID(),
    name: name.trim(),
    token: localToken,
    expiresAt,
    revokedAt: null,
    days,
    createdAt: new Date().toISOString(),
  })
  return { ok: true, token: localToken, expiresAt }
}

export async function revokeSitter(id: string, remoteId?: string): Promise<RemoteResult> {
  const { listSitterLinks, saveSitterLink: save } = await import('./db')
  const links = await listSitterLinks()
  const link = links.find((item) => item.id === id)
  if (link) await save({ ...link, revokedAt: new Date().toISOString() })
  if (supabase && remoteId) {
    const { error } = await supabase.rpc('revoke_sitter_link', { p_link: remoteId })
    if (error) return fail(error, 'Could not turn the link off.')
  }
  return { ok: true }
}

export async function pullBarn(snap: Snapshot): Promise<RemoteResult> {
  if (!supabase || !snap.settings.barnId) return { ok: true }
  const barnId = snap.settings.barnId
  const { error } = await supabase.from('animals').select('id').eq('barn_id', barnId).limit(1)
  if (error) return fail(error, 'Could not refresh the barn.')
  return { ok: true }
}

export { SAVE_RETRY }

const EMPTY_WRITE_DENIED = 'The barn did not keep that change'
const EMPTY_WRITE_RETRY = 'Could not save that yet'

function localRowStamp(remote: unknown): { id: string; updatedAt: string | null } {
  if (!remote || typeof remote !== 'object') return { id: '', updatedAt: null }
  const row = remote as { id?: unknown; updated_at?: unknown }
  return {
    id: row.id == null ? '' : String(row.id),
    updatedAt: row.updated_at == null || row.updated_at === '' ? null : String(row.updated_at),
  }
}

/** Zero rows can be a newer server copy or a real refusal. Tell those apart before the outbox decides. */
async function writeRow(
  table: string,
  remote: unknown,
  barnId: string,
): Promise<{ error: { message: string; code?: string } | null }> {
  if (!supabase) return { error: { message: 'offline' } }
  const result = await supabase.from(table).upsert(remote as never).select('id')
  if (result.error || !Array.isArray(result.data) || result.data.length > 0) {
    return { error: result.error }
  }
  const { id, updatedAt } = localRowStamp(remote)
  const decision = await classifyEmptyWrite(table, id, updatedAt)
  if (decision === 'adopt') {
    const snap = await loadSnapshot()
    const pulled = await pullMissingBarn(barnId, snap.settings.deviceId, true)
    if (!pulled) return { error: { message: EMPTY_WRITE_RETRY } }
    return { error: null }
  }
  if (decision === 'deny') return { error: { message: EMPTY_WRITE_DENIED, code: '42501' } }
  return { error: { message: EMPTY_WRITE_RETRY } }
}

function noteTold(message: string): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('dyf-toast', { detail: { message, ms: 4000 } }))
}

const REMOTE_TABLE = {
  horses: 'animals',
  people: 'people',
  tasks: 'tasks',
  events: 'events',
  completions: 'completions',
  chips: 'chips',
  assignments: 'task_assignments',
} as const

/** A newer server row stays. The phone pulls it instead of uploading the older copy. */
async function keepServerIfNewer(table: string, id: string, localUpdatedAt: string | undefined, barnId: string): Promise<boolean> {
  if (!supabase || !localUpdatedAt) return false
  const { data, error } = await supabase.from(table).select('updated_at').eq('id', id).maybeSingle()
  if (error) throw error
  const serverStamp = data?.updated_at ? String(data.updated_at) : null
  if (!remoteCopyWins(localUpdatedAt, serverStamp)) return false
  const snap = await loadSnapshot()
  const pulled = await pullMissingBarn(barnId, snap.settings.deviceId)
  if (!pulled) throw new Error('Could not replace the older local copy')
  return true
}

async function pushOne(barnId: string, entry: OutboxEntry): Promise<void> {
  if (!supabase) throw new Error('offline')
  const client = supabase
  if (entry.entity === 'lowFeedReports') {
    const row = entry.payload as { barnId?: string; kind?: string; picks?: unknown; answers?: unknown; reportId?: string }
    const reportId = (row.reportId || entry.entityId || '').trim()
    const reportBarn = (row.barnId || barnId).trim()
    const kind = (row.kind || '').trim()
    if (!reportId || !reportBarn || !kind) return
    const status = await sendOnce(reportId, async () => {
      const { error } = await client.functions.invoke('low-feed', {
        body: lowFeedRequestBody({ reportId, barnId: reportBarn, kind, picks: row.picks ?? [], answers: row.answers }),
      })
      if (error) throw error
    })
    if (status === 'busy') throw new SyncSkip('Already sending this low-feed report.')
    if (status === 'sent' && kind === 'round_bale') noteTold(ROUND_BALE_SENT)
    else if (status === 'sent') noteTold(lowFeedSentMessage(lowFeedPicksFrom(row.picks)))
    return
  }
  if (entry.entity === 'lowFeedClears') {
    const id = String((entry.payload as { id?: string } | null)?.id || entry.entityId || '')
    if (!id) return
    const { error } = await client.rpc('clear_low_feed', { p_id: id })
    if (error) throw error
    return
  }
  if (entry.entity === 'waterResolves') {
    const row = entry.payload as { id?: string; barnId?: string; taskId?: string; body?: string }
    const id = String(row.id || entry.entityId || '')
    if (!id) return
    const { error } = await client.rpc('resolve_water_reminder', { p_id: id })
    if (error && /resolve_water_reminder|schema cache|could not find the function/i.test(error.message ?? '')) {
      const { error: updateError } = await client.from('water_reminders').update({ answered_at: new Date().toISOString() }).eq('id', id).is('answered_at', null)
      if (updateError) throw updateError
    } else if (error) {
      throw error
    }
    if (row.body && row.barnId) {
      await upsertNotices([
        {
          id: `water-off:${id}`,
          barn_id: row.barnId,
          kind: 'done',
          body: row.body,
          task_id: row.taskId ?? null,
        },
      ])
    }
    return
  }
  if (entry.entity === 'animalFeedings') {
    const row = entry.payload as NonNullable<Snapshot['animalFeedings']>[number]
    if (await keepServerIfNewer('animal_feedings', row.id, row.updatedAt, barnId)) return
    const { error } = await writeRow('animal_feedings', {
      id: row.id,
      barn_id: barnId,
      horse_id: row.horseId,
      task_id: row.taskId,
      grain: row.grain,
      hay: row.hay,
      supplements: row.supplements,
      medications: row.medications,
      created_at: row.createdAt,
      updated_at: row.updatedAt,
      deleted_at: row.deletedAt,
      device_id: row.deviceId,
    }, barnId)
    if (error && missingTable(error)) throw new SyncSkip('Per-feeding feed is not in the barn yet.')
    if (error) {
      const denied = isPermissionDenied(error)
      const wrapped = new Error(error.message) as Error & { denied?: boolean }
      wrapped.denied = denied
      throw wrapped
    }
    return
  }
  if (entry.entity === 'journalNotes') {
    const row = entry.payload as NonNullable<Snapshot['journalNotes']>[number]
    if (await keepServerIfNewer('journal_notes', row.id, row.updatedAt, barnId)) return
    let { error } = await writeRow('journal_notes', journalNoteRow(barnId, row), barnId)
    if (error && row.photos !== undefined && missingPhotosColumn(error)) {
      // Photos on notes are not turned on for this barn yet. The wording still saves.
      ;({ error } = await writeRow('journal_notes', journalNoteRow(barnId, { ...row, photos: undefined }), barnId))
    }
    if (error && missingTable(error)) throw new SyncSkip('Saved notes are not in the barn yet.')
    if (error) {
      const denied = isPermissionDenied(error) || /only change your own note|only add a note|not rewrite/i.test(error.message ?? '')
      const wrapped = new Error(error.message) as Error & { denied?: boolean }
      wrapped.denied = denied
      throw wrapped
    }
    return
  }
  if (entry.entity === 'pastures' || entry.entity === 'projects' || entry.entity === 'projectSignups') {
    const table = entry.entity === 'pastures' ? 'pastures' : entry.entity === 'projects' ? 'projects' : 'project_signups'
    const row = entry.payload as { id: string; updatedAt?: string }
    if (await keepServerIfNewer(table, row.id, row.updatedAt, barnId)) return
    const remote =
      entry.entity === 'pastures'
        ? pastureRow(barnId, entry.payload as NonNullable<Snapshot['pastures']>[number])
        : entry.entity === 'projects'
          ? projectRow(barnId, entry.payload as NonNullable<Snapshot['projects']>[number])
          : signupRow(barnId, entry.payload as NonNullable<Snapshot['projectSignups']>[number])
    const { error } = await writeRow(table, remote, barnId)
    if (error && missingTable(error)) throw new SyncSkip('Pastures and projects are not in the barn yet.')
    if (error) {
      const denied = isPermissionDenied(error) || /only the owner|only the person|not turned on|has all the people|is closed|stays as it was/i.test(error.message ?? '')
      const wrapped = new Error(error.message) as Error & { denied?: boolean }
      wrapped.denied = denied
      throw wrapped
    }
    return
  }
  if (entry.entity === 'animalGear' || entry.entity === 'mealItems') {
    const table = entry.entity === 'animalGear' ? 'animal_gear' : 'meal_items'
    const row = entry.payload as { id: string; updatedAt?: string; horseId: string; deletedAt?: string | null; createdAt: string; deviceId: string }
    if (await keepServerIfNewer(table, row.id, row.updatedAt, barnId)) return
    const remote = entry.entity === 'animalGear'
      ? gearRow(barnId, entry.payload as NonNullable<Snapshot['animalGear']>[number])
      : mealRow(barnId, entry.payload as NonNullable<Snapshot['mealItems']>[number])
    const { error } = await writeRow(table, remote, barnId)
    if (error && missingTable(error)) throw new SyncSkip('That care list is not in the barn yet.')
    if (error) {
      const denied = isPermissionDenied(error)
      const wrapped = new Error(error.message) as Error & { denied?: boolean }
      wrapped.denied = denied
      throw wrapped
    }
    return
  }
  if (entry.entity === 'feedLines') {
    const row = entry.payload as NonNullable<Snapshot['feedLines']>[number]
    if (await keepServerIfNewer('feed_lines', row.id, row.updatedAt, barnId)) return
    const { error } = await writeRow('feed_lines', feedLineRow(barnId, row), barnId)
    if (error && missingTable(error)) throw new SyncSkip('Feed lines are not in the barn yet.')
    if (error) {
      const denied = isPermissionDenied(error)
      const wrapped = new Error(error.message) as Error & { denied?: boolean }
      wrapped.denied = denied
      throw wrapped
    }
    return
  }
  const table = REMOTE_TABLE[entry.entity as keyof typeof REMOTE_TABLE]
  if (!table) return
  const payload = entry.payload as Snapshot['horses'][number] &
    Snapshot['people'][number] &
    Snapshot['tasks'][number] &
    Snapshot['events'][number] &
    Snapshot['completions'][number] &
    Snapshot['chips'][number]
  const remote =
    entry.entity === 'horses'
      ? horseRow(barnId, payload)
      : entry.entity === 'people'
        ? personRow(barnId, payload)
        : entry.entity === 'tasks'
          ? taskRow(barnId, payload)
          : entry.entity === 'events'
            ? eventRow(barnId, payload)
            : entry.entity === 'completions'
              ? completionRow(barnId, payload)
              : entry.entity === 'assignments'
                ? assignmentRow(barnId, payload as Snapshot['assignments'] extends (infer R)[] | undefined ? R : never)
                : chipRow(barnId, payload)
  if (await keepServerIfNewer(table, payload.id, payload.updatedAt, barnId)) return
  let { error } = await writeRow(table, remote, barnId)
  if (error && entry.entity === 'assignments' && /task_assignments|schema cache|does not exist/i.test(error.message ?? '')) {
    console.error('Day assignments are not in the barn yet. They stay on this phone.')
    return
  }
  if (error && entry.entity === 'tasks' && includeAssignee && /assignee_person_id|assignee_name/i.test(error.message ?? '')) {
    includeAssignee = false
    error = (await supabase.from(table).upsert(taskRow(barnId, payload) as never)).error
  }
  if (error && entry.entity === 'tasks' && includeChoreType && /chore_type/i.test(error.message ?? '')) {
    includeChoreType = false
    error = (await supabase.from(table).upsert(taskRow(barnId, payload) as never)).error
  }
  if (error && entry.entity === 'tasks' && includeTaskAudit && /created_by|deleted_by|skip_dates/i.test(error.message ?? '')) {
    includeTaskAudit = false
    error = (await supabase.from(table).upsert(taskRow(barnId, payload) as never)).error
  }
  if (error && entry.entity === 'completions' && includeCompletionResult && /result/i.test(error.message ?? '')) {
    includeCompletionResult = false
    error = (await supabase.from(table).upsert(completionRow(barnId, payload) as never)).error
  }
  if (error && entry.entity === 'completions' && includeWaterChecked && /water_checked/i.test(error.message ?? '')) {
    includeWaterChecked = false
    error = (await supabase.from(table).upsert(completionRow(barnId, payload) as never)).error
  }
  if (error && entry.entity === 'events' && includeEventRemind && /remind/i.test(error.message ?? '')) {
    includeEventRemind = false
    error = (await supabase.from(table).upsert(eventRow(barnId, payload) as never)).error
  }
  if (error && entry.entity === 'horses' && animalColumnFallback(error.message ?? '')) {
    console.error('An animal column is not in the barn yet. The detail stays on this phone.')
    error = (await supabase.from(table).upsert(horseRow(barnId, payload) as never)).error
  }
  if (error) {
    const denied = isPermissionDenied(error) || /only the barn owner can/i.test(error.message ?? '')
    const wrapped = new Error(error.message) as Error & { denied?: boolean }
    wrapped.denied = denied
    throw wrapped
  }
}

let holdWrites = false

/** A permission failure stops automatic retries until the person edits something. */
export function syncHold(): boolean {
  return holdWrites
}

export function clearSyncHold(): void {
  holdWrites = false
  clearPhotoUploadHold()
}

/** Pull the server copy, then upload queued edits. Failures stay in the outbox. */
export function quietSync(): Promise<boolean> {
  return runQuietSyncLocked(() => quietSyncBody())
}

async function quietSyncBody(): Promise<boolean> {
  if (!supabase) {
    await collapseDuplicateTasks()
    return true
  }
  const { data } = await supabase.auth.getSession()
  const snap = await loadSnapshot()
  const barnId = snap.settings.barnId
  if (!data.session || !barnId) {
    await collapseDuplicateTasks()
    return true
  }
  let pulled: { taskIds: string[]; chipIds: string[]; animalIds: string[]; peopleIds: string[] } | null = null
  try {
    pulled = await pullMissingBarn(barnId, snap.settings.deviceId)
  } catch (error) {
    console.error('Could not save a barn change', error)
  }
  try {
    await collapseDuplicateTasks(pulled?.taskIds, pulled?.chipIds, pulled?.animalIds, pulled?.peopleIds)
  } catch (error) {
    console.error('Could not save a barn change', error)
    return false
  }
  if (!pulled) {
    schedulePushFlush(nextNotifyDelay(pushDelayMs, true))
    return false
  }
  let photoRetry = false
  try {
    photoRetry = (await migrateLocalAnimalPhotos()) === 'retry'
    await migrateLocalNotePhotos()
    await migrateLocalFeedPhotos()
  } catch (error) {
    console.error('Could not save the animal photo', error)
    photoRetry = true
  }
  try {
    const entries = await listOutbox()
    const result = await confirmChanges(entries, (entry) => pushOne(barnId, entry))
    await removeOutboxEntries(result.confirmed)
    if (result.denied) holdWrites = true
    schedulePushFlush(0)
    if (photoRetry) return false
    return !result.failed
  } catch (error) {
    console.error('Could not save a barn change', error)
    schedulePushFlush(nextNotifyDelay(pushDelayMs, true))
    return false
  }
}

let includePhotoPath = true
let includeContacts = true
let includeFlockCount = true
let includePasture = true
let includeFeedByTime = true
let includePlace = true
let includeTaskAudit = true
let includeAssignee = true
let includeWaterChecked = true
let includeEventRemind = true
let includeChoreType = true
let includeCompletionResult = true

const CONTACT_COLUMNS = [
  ['vet_name', 'vetName'],
  ['vet_phone', 'vetPhone'],
  ['farrier_name', 'farrierName'],
  ['farrier_phone', 'farrierPhone'],
  ['dentist_name', 'dentistName'],
  ['dentist_phone', 'dentistPhone'],
] as const

function hasContactColumns(row: object): boolean {
  return CONTACT_COLUMNS.some(([column]) => column in row)
}

function contactFields(row: Record<string, unknown>): {
  vetName: string
  vetPhone: string
  farrierName: string
  farrierPhone: string
  dentistName: string
  dentistPhone: string
} {
  return {
    vetName: row.vet_name ? String(row.vet_name) : '',
    vetPhone: row.vet_phone ? String(row.vet_phone) : '',
    farrierName: row.farrier_name ? String(row.farrier_name) : '',
    farrierPhone: row.farrier_phone ? String(row.farrier_phone) : '',
    dentistName: row.dentist_name ? String(row.dentist_name) : '',
    dentistPhone: row.dentist_phone ? String(row.dentist_phone) : '',
  }
}

function animalColumnFallback(message: string): boolean {
  let retry = false
  if (includePhotoPath && photoColumnMissing(message)) {
    includePhotoPath = false
    retry = true
  }
  if (includeContacts && vetColumnMissing(message)) {
    includeContacts = false
    retry = true
  }
  if (includeFlockCount && /flock_count/i.test(message)) {
    includeFlockCount = false
    retry = true
  }
  if (includePasture && /pasture_id/i.test(message)) {
    includePasture = false
    retry = true
  }
  if (includeFeedByTime && /feed_by_time/i.test(message)) {
    includeFeedByTime = false
    retry = true
  }
  if (includePlace && /stall|turnout/i.test(message)) {
    includePlace = false
    retry = true
  }
  return retry
}

function horseRow(barnId: string, row: Snapshot['horses'][number]) {
  return {
    id: row.id,
    barn_id: barnId,
    name: row.name,
    type: row.type ?? 'horse',
    type_label: row.typeLabel ?? '',
    ...(includeFlockCount ? { flock_count: row.flockCount ?? null } : {}),
    color: row.color,
    notes: row.notes,
    feed: row.feed ?? '',
    supplements: row.supplements ?? '',
    ...(includeFeedByTime ? { feed_by_time: Boolean(row.feedByTime) } : {}),
    ...(includePlace ? { stall: row.stall ?? null, turnout: row.turnout ?? null } : {}),
    sitter_notes: row.sitterNotes ?? '',
    archived: row.archived,
    ...(includePasture && row.pastureId !== undefined ? { pasture_id: row.pastureId } : {}),
    ...(includePhotoPath ? { photo_path: row.photoPath ?? null } : {}),
    ...(includeContacts
      ? {
          vet_name: row.vetName?.trim() || null,
          vet_phone: row.vetPhone?.trim() || null,
          farrier_name: row.farrierName?.trim() || null,
          farrier_phone: row.farrierPhone?.trim() || null,
          dentist_name: row.dentistName?.trim() || null,
          dentist_phone: row.dentistPhone?.trim() || null,
        }
      : {}),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
  }
}

function pastureRow(barnId: string, row: NonNullable<Snapshot['pastures']>[number]) {
  return {
    id: row.id,
    barn_id: barnId,
    name: row.name,
    sort: row.sort,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
  }
}

function projectRow(barnId: string, row: NonNullable<Snapshot['projects']>[number]) {
  return {
    id: row.id,
    barn_id: barnId,
    title: row.title,
    details: row.details,
    due_date: row.dueDate,
    needed: row.needed,
    author_id: row.authorId,
    author_name: row.authorName,
    done_at: row.doneAt,
    done_by_id: row.doneById,
    done_by_name: row.doneByName,
    done_note: row.doneNote,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
  }
}

function signupRow(barnId: string, row: NonNullable<Snapshot['projectSignups']>[number]) {
  return {
    id: row.id,
    barn_id: barnId,
    project_id: row.projectId,
    user_id: row.userId,
    person_name: row.personName,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
  }
}

function journalNoteRow(barnId: string, row: NonNullable<Snapshot['journalNotes']>[number]) {
  return {
    id: row.id,
    barn_id: barnId,
    horse_id: row.horseId,
    note_date: row.noteDate,
    body: row.body,
    author_id: row.authorId,
    author_name: row.authorName,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
    ...(row.photos !== undefined ? { photos: row.photos } : {}),
  }
}

/** The journal_notes photos column is not in the barn yet (migration 20261214120000 not run). */
function missingPhotosColumn(error: { message?: string; code?: string }): boolean {
  return /photos/i.test(error.message ?? '') && (error.code === 'PGRST204' || /column|schema cache/i.test(error.message ?? ''))
}

function gearRow(barnId: string, row: NonNullable<Snapshot['animalGear']>[number]) {
  return {
    id: row.id,
    barn_id: barnId,
    horse_id: row.horseId,
    gear_type: row.gearType,
    name: row.name,
    color: row.color,
    when_to_use: row.whenToUse,
    where_stored: row.whereStored,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
  }
}

function mealRow(barnId: string, row: NonNullable<Snapshot['mealItems']>[number]) {
  return {
    id: row.id,
    barn_id: barnId,
    horse_id: row.horseId,
    task_id: row.taskId || null,
    line_id: row.lineId,
    name: row.name,
    amount: row.amount,
    unit: row.unit,
    prep: row.prep,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
  }
}

function feedLineRow(barnId: string, row: NonNullable<Snapshot['feedLines']>[number]) {
  const path = (slot: number) => row.photos.find((photo) => photo.slot === slot)?.path ?? null
  return {
    id: row.id,
    barn_id: barnId,
    horse_id: row.horseId,
    position: row.position,
    text: row.text,
    photo_0: path(0),
    photo_1: path(1),
    photo_2: path(2),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
  }
}

function personRow(barnId: string, row: Snapshot['people'][number]) {
  return {
    id: row.id,
    barn_id: barnId,
    name: row.name,
    role: row.role,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
  }
}

function taskRow(barnId: string, row: Snapshot['tasks'][number]) {
  return {
    id: row.id,
    barn_id: barnId,
    title: row.title,
    kind: row.kind,
    horse_ids: row.horseIds,
    time: row.time,
    start_date: row.startDate,
    repeat: row.repeat,
    pin_to_today_on: row.pinToTodayOn,
    show_on_calendar: row.showOnCalendar,
    alerts: row.alerts,
    med_days: row.medDays,
    dose: row.dose,
    notes: row.notes,
    ...(includeChoreType ? { chore_type: row.choreType ?? null } : {}),
    end_date: row.endDate ?? null,
    span_days: row.spanDays ?? null,
    ...(includeTaskAudit
      ? {
          created_by: row.createdBy ?? null,
          deleted_by: row.deletedBy ?? null,
          skip_dates: row.skipDates ?? [],
        }
      : {}),
    ...(includeAssignee
      ? {
          assignee_person_id: row.assigneePersonId ?? null,
          assignee_name: row.assigneeName ?? null,
        }
      : {}),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
  }
}

function assignmentRow(barnId: string, row: NonNullable<Snapshot['assignments']>[number]) {
  return {
    id: row.id,
    barn_id: barnId,
    task_id: row.taskId,
    date: row.date,
    person_id: row.personId,
    assignee_name: row.assigneeName,
    time: row.time,
    notes: row.notes,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
  }
}

function eventRow(barnId: string, row: Snapshot['events'][number]) {
  return {
    id: row.id,
    barn_id: barnId,
    title: row.title,
    type: row.type,
    date: row.date,
    time: row.time,
    horse_ids: row.horseIds,
    notes: row.notes,
    attended: row.attended,
    pin_to_today_on: row.pinToTodayOn ?? null,
    ...(includeEventRemind ? { remind: row.remind !== false } : {}),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
  }
}

function completionRow(barnId: string, row: Snapshot['completions'][number]) {
  return {
    id: row.id,
    barn_id: barnId,
    task_id: row.taskId,
    date: row.date,
    horse_ids: row.horseIds.filter((id) => id !== '*'),
    title_snapshot: row.titleSnapshot,
    kind_snapshot: row.kindSnapshot,
    horse_names: row.horseNamesSnapshot,
    water_filled: row.waterFilled,
    stalls_cleaned: row.stallsCleaned,
    ...(includeWaterChecked ? { water_checked: Boolean(row.waterChecked) } : {}),
    chips: row.chips,
    note: row.note,
    dose_logged: row.doseLogged,
    ...(includeCompletionResult ? { result: row.result ?? null } : {}),
    dose_snapshot: row.doseSnapshot,
    med_day: row.medDay,
    med_total: row.medTotal,
    person_name: row.personNameSnapshot,
    chip_horses: row.chipHorses ?? [],
    photo_path: row.photoPath ?? null,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
  }
}

function chipRow(barnId: string, row: Snapshot['chips'][number]) {
  return {
    id: row.id,
    barn_id: barnId,
    label: row.label,
    sort: row.sort,
    scope: row.scope ?? 'barn',
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    device_id: row.deviceId,
  }
}
