// Someone marked a feeding done and confirmed which feed is low.
// Push every subscribed phone in the barn right away. This does not wait for the scheduled job.
// Inside 30 minutes, extra lines join the open alert and no second push is sent.
import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { pushAlertsOpen } from '../_shared/billingGate.ts'
import { endedSitterUserIds } from '../_shared/endedSitters.ts'
import { json, preflight, readBarnId } from '../_shared/owner.ts'
import {
  lowFeedAllowed,
  lowFeedPushText,
  mergeLowFeedPicks,
  readLowFeedRequests,
  resolveLowFeedPicks,
  type LowFeedPick,
} from '../../../src/domain/lowFeed.ts'
import { immediateLowFeedPush, lowFeedTaskTitle, readLowFeedKind, type LowFeedKind } from '../../../src/domain/lowFeedTask.ts'
import { reporterDisplayName, usernameFromAccountEmail } from '../../../src/domain/ownerAccount.ts'
import { pushNotificationTitle } from '../../../src/domain/pushTitle.ts'
import { pushTargets } from '../../../src/domain/pushTargets.ts'
import { lowFeedClaimAction } from '../../../src/domain/lowFeedDelivery.ts'
import { readRoundBaleAnswers, roundBaleAnswersText } from '../../../src/domain/roundBale.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY') ?? ''
const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
const subject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:barn@didyoufeed.local'

Deno.serve(async (req) => {
  const early = preflight(req)
  if (early) return early
  if (req.method !== 'POST') return json(req, 405, { error: 'POST only.' })

  let body: { completionId?: unknown; picks?: unknown; kind?: unknown; barnId?: unknown; reportId?: unknown; answers?: unknown }
  try {
    body = await req.json()
  } catch {
    return json(req, 400, { error: 'Missing the feeding.' })
  }
  const completionId = typeof body.completionId === 'string' ? body.completionId : ''
  const kind = readLowFeedKind(body.kind)
  const requested = readLowFeedRequests(body.picks)
  const reportId = readReportId(body.reportId)
  if (reportId) return publishReport(req, reportId, kind, readBarnId(body.barnId), requested, kind === 'round_bale' ? readRoundBaleAnswers(body.answers) : [])
  if (!completionId && requested.length > 0) return publishFeedPicks(req, readBarnId(body.barnId), requested)
  if (kind && !completionId) return alertFeedType(req, kind, readBarnId(body.barnId))
  if (!completionId) return json(req, 400, { error: 'Missing the feeding.' })
  if (requested.length === 0) return json(req, 400, { error: 'Pick at least one feed.' })
  if (!url || !serviceKey) return json(req, 500, { error: 'Could not send the low-feed notice.' })

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return json(req, 401, { error: 'Sign in first.' })
  const admin = createClient(url, serviceKey)
  const { data: userData, error: userError } = await admin.auth.getUser(token)
  const userId = userData.user?.id
  if (userError || !userId) return json(req, 401, { error: 'Sign in first.' })

  const { data: completion, error: completionError } = await admin
    .from('completions')
    .select('id, barn_id, kind_snapshot, person_name, deleted_at, created_at')
    .eq('id', completionId)
    .maybeSingle()
  if (completionError) return json(req, 500, { error: 'Could not send the low-feed notice.' })
  if (!completion || completion.deleted_at) return json(req, 400, { error: 'That feeding is not done.' })
  if (completion.kind_snapshot !== 'feeding') return json(req, 400, { error: 'Low feed is only for a feeding.' })

  const barnId = String(completion.barn_id)
  const { data: member, error: memberError } = await admin
    .from('members')
    .select('id, name, role, removed_at')
    .eq('barn_id', barnId)
    .eq('user_id', userId)
    .is('removed_at', null)
    .maybeSingle()
  if (memberError) return json(req, 500, { error: 'Could not send the low-feed notice.' })
  if (!member) return json(req, 403, { error: 'Only a barn member can report low feed.' })
  const reporter = await reporterLabel(admin, barnId, userData.user, member, completion.person_name)

  const [{ data: paused }, { data: barn }, { data: billing }, horses, lines] = await Promise.all([
    admin.rpc('barn_is_paused', { bid: barnId }),
    admin.from('barns').select('name, deleted_at').eq('id', barnId).maybeSingle(),
    admin.from('barn_billing').select('status, current_period_end').eq('barn_id', barnId).maybeSingle(),
    admin.from('animals').select('id, name, deleted_at').eq('barn_id', barnId),
    admin.from('feed_lines').select('id, horse_id, text, deleted_at').eq('barn_id', barnId),
  ])
  if (paused === true || barn?.deleted_at) return json(req, 403, { error: 'This barn is view only.' })
  const open = pushAlertsOpen({
    deleted: false,
    enforce: Deno.env.get('BILLING_ENFORCE') === 'true',
    hasRow: Boolean(billing),
    status: billing?.status ?? null,
    currentPeriodEnd: billing?.current_period_end ?? null,
    now: new Date(),
  })
  if (!open) return json(req, 403, { error: 'This barn is view only.' })
  if (horses.error) return json(req, 500, { error: 'Could not send the low-feed notice.' })
  const linesMissing = Boolean(lines.error && (lines.error.code === '42P01' || lines.error.code === 'PGRST205'))
  if (lines.error && !linesMissing) return json(req, 500, { error: 'Could not send the low-feed notice.' })

  const picks = resolveLowFeedPicks(
    requested,
    (horses.data ?? []).map((row: { id: string; name: string | null; deleted_at: string | null }) => ({
      id: String(row.id),
      name: String(row.name ?? ''),
      deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    })),
    linesMissing
      ? []
      : (lines.data ?? []).map((row: { id: string; horse_id: string; text: string | null; deleted_at: string | null }) => ({
          id: String(row.id),
          horseId: String(row.horse_id),
          text: String(row.text ?? ''),
          deletedAt: row.deleted_at ? String(row.deleted_at) : null,
        })),
    linesMissing,
  )
  if (picks.length === 0) return json(req, 400, { error: 'Pick at least one feed.' })

  const now = new Date()
  const { data: openRows, error: openError } = await admin
    .from('low_feed_reports')
    .select('id, picks, pushed_at, created_at, reporter_name')
    .eq('barn_id', barnId)
    .is('cleared_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
  if (openError && openError.code !== '42P01' && openError.code !== 'PGRST205') {
    return json(req, 500, { error: 'Could not send the low-feed notice.' })
  }
  const current = openRows?.[0]
  const currentPicks = Array.isArray(current?.picks) ? (current.picks as LowFeedPick[]) : []
  const pushedAt = current?.pushed_at ? String(current.pushed_at) : current?.created_at ? String(current.created_at) : null
  if (current && !lowFeedAllowed(pushedAt, now)) {
    const merged = mergeLowFeedPicks(currentPicks, picks)
    const text = lowFeedPushText(merged)
    const { error: updateError } = await admin.from('low_feed_reports').update({ picks: merged }).eq('id', current.id)
    if (updateError) return json(req, 500, { error: 'Could not save the low-feed notice.' })
    return json(req, 200, {
      ok: true,
      id: current.id,
      reporterName: String(current.reporter_name ?? reporter),
      createdAt: current.created_at,
      pushed: false,
      body: text,
      picks: merged,
      sent: 0,
    })
  }

  const text = lowFeedPushText(picks)
  if (current) {
    await admin.from('low_feed_reports').update({ cleared_at: now.toISOString() }).eq('barn_id', barnId).is('cleared_at', null)
  }
  const { data: saved, error: saveError } = await admin
    .from('low_feed_reports')
    .insert({
      barn_id: barnId,
      user_id: userId,
      reporter_name: reporter,
      picks,
      pushed_at: now.toISOString(),
    })
    .select('id, created_at')
    .single()
  if (saveError || !saved) return json(req, 500, { error: 'Could not save the low-feed notice.' })

  const sent = await pushToBarn(admin, barnId, userId, { title: pushNotificationTitle(barn?.name), body: text, tag: `low-feed:${barnId}` })

  return json(req, 200, {
    ok: true,
    id: saved.id,
    reporterName: reporter,
    createdAt: saved.created_at,
    pushed: true,
    body: text,
    picks,
    sent,
  })
})

function kindOnReport(picks: unknown): LowFeedKind | null {
  if (!Array.isArray(picks)) return null
  for (const item of picks) {
    if (!item || typeof item !== 'object') continue
    const kind = readLowFeedKind((item as { kind?: unknown }).kind)
    if (kind) return kind
  }
  return null
}

/** A new Low on horse/pig/chicken feed task. One push, then the 30-minute quiet period. */
async function alertFeedType(req: Request, kind: LowFeedKind, barnId: string | null): Promise<Response> {
  if (!barnId) return json(req, 400, { error: 'Missing the barn.' })
  if (!url || !serviceKey) return json(req, 500, { error: 'Could not send the low-feed notice.' })
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return json(req, 401, { error: 'Sign in first.' })
  const admin = createClient(url, serviceKey)
  const { data: userData, error: userError } = await admin.auth.getUser(token)
  const userId = userData.user?.id
  if (userError || !userId) return json(req, 401, { error: 'Sign in first.' })

  const { data: member, error: memberError } = await admin
    .from('members')
    .select('id, name, role, removed_at')
    .eq('barn_id', barnId)
    .eq('user_id', userId)
    .is('removed_at', null)
    .maybeSingle()
  if (memberError) return json(req, 500, { error: 'Could not send the low-feed notice.' })
  if (!member) return json(req, 403, { error: 'Only a barn member can report low feed.' })
  const reporter = await reporterLabel(admin, barnId, userData.user, member)

  const [{ data: paused }, { data: barn }, { data: billing }] = await Promise.all([
    admin.rpc('barn_is_paused', { bid: barnId }),
    admin.from('barns').select('name, deleted_at').eq('id', barnId).maybeSingle(),
    admin.from('barn_billing').select('status, current_period_end').eq('barn_id', barnId).maybeSingle(),
  ])
  if (paused === true || barn?.deleted_at) return json(req, 403, { error: 'This barn is view only.' })
  const alertsOpen = pushAlertsOpen({
    deleted: false,
    enforce: Deno.env.get('BILLING_ENFORCE') === 'true',
    hasRow: Boolean(billing),
    status: billing?.status ?? null,
    currentPeriodEnd: billing?.current_period_end ?? null,
    now: new Date(),
  })
  if (!alertsOpen) return json(req, 403, { error: 'This barn is view only.' })

  const now = new Date()
  const { data: recent, error: recentError } = await admin
    .from('low_feed_reports')
    .select('picks, pushed_at, created_at')
    .eq('barn_id', barnId)
    .order('created_at', { ascending: false })
    .limit(40)
  if (recentError && recentError.code !== '42P01' && recentError.code !== 'PGRST205') {
    return json(req, 500, { error: 'Could not send the low-feed notice.' })
  }
  const previous = (recent ?? []).find((row: { picks?: unknown }) => kindOnReport(row.picks) === kind) as
    | { pushed_at?: string | null; created_at?: string | null }
    | undefined
  const lastPushedAt = previous?.pushed_at ? String(previous.pushed_at) : previous?.created_at ? String(previous.created_at) : null
  const decision = immediateLowFeedPush({
    created: true,
    kind,
    reporterName: reporter,
    lastPushedAt,
    now,
  })
  if (!decision.push) return json(req, 200, { ok: true, pushed: false, title: decision.title, body: decision.body, sent: 0 })

  const { error: saveError } = await admin.from('low_feed_reports').insert({
    barn_id: barnId,
    user_id: userId,
    reporter_name: reporter,
    picks: [{ kind, label: decision.title }],
    pushed_at: now.toISOString(),
    cleared_at: now.toISOString(),
  })
  if (saveError && saveError.code !== '42P01' && saveError.code !== 'PGRST205') {
    return json(req, 500, { error: 'Could not save the low-feed notice.' })
  }

  const sent = await pushToBarn(admin, barnId, userId, {
    title: pushNotificationTitle(barn?.name),
    body: decision.body,
    tag: `low-feed-type:${barnId}:${kind}`,
  })

  return json(req, 200, { ok: true, pushed: true, title: decision.title, body: decision.body, sent })
}

/** A low-feed notice with no check-off. The report table has no completion column. */
async function publishFeedPicks(
  req: Request,
  barnId: string | null,
  requested: ReturnType<typeof readLowFeedRequests>,
): Promise<Response> {
  if (!barnId) return json(req, 400, { error: 'Missing the barn.' })
  if (requested.length === 0) return json(req, 400, { error: 'Pick at least one feed.' })
  if (!url || !serviceKey) return json(req, 500, { error: 'Could not send the low-feed notice.' })
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return json(req, 401, { error: 'Sign in first.' })
  const admin = createClient(url, serviceKey)
  const { data: userData, error: userError } = await admin.auth.getUser(token)
  const userId = userData.user?.id
  if (userError || !userId) return json(req, 401, { error: 'Sign in first.' })
  const { data: member, error: memberError } = await admin
    .from('members')
    .select('id, name, role, removed_at')
    .eq('barn_id', barnId)
    .eq('user_id', userId)
    .is('removed_at', null)
    .maybeSingle()
  if (memberError) return json(req, 500, { error: 'Could not send the low-feed notice.' })
  if (!member) return json(req, 403, { error: 'Only a barn member can report low feed.' })
  const reporter = await reporterLabel(admin, barnId, userData.user, member)
  const [{ data: paused }, { data: barn }, { data: billing }, horses, lines] = await Promise.all([
    admin.rpc('barn_is_paused', { bid: barnId }),
    admin.from('barns').select('name, deleted_at').eq('id', barnId).maybeSingle(),
    admin.from('barn_billing').select('status, current_period_end').eq('barn_id', barnId).maybeSingle(),
    admin.from('animals').select('id, name, deleted_at').eq('barn_id', barnId),
    admin.from('feed_lines').select('id, horse_id, text, deleted_at').eq('barn_id', barnId),
  ])
  if (paused === true || barn?.deleted_at) return json(req, 403, { error: 'This barn is view only.' })
  const open = pushAlertsOpen({
    deleted: false,
    enforce: Deno.env.get('BILLING_ENFORCE') === 'true',
    hasRow: Boolean(billing),
    status: billing?.status ?? null,
    currentPeriodEnd: billing?.current_period_end ?? null,
    now: new Date(),
  })
  if (!open) return json(req, 403, { error: 'This barn is view only.' })
  if (horses.error) return json(req, 500, { error: 'Could not send the low-feed notice.' })
  const linesMissing = Boolean(lines.error && (lines.error.code === '42P01' || lines.error.code === 'PGRST205'))
  if (lines.error && !linesMissing) return json(req, 500, { error: 'Could not send the low-feed notice.' })
  const picks = resolveLowFeedPicks(
    requested,
    (horses.data ?? []).map((row: { id: string; name: string | null; deleted_at: string | null }) => ({
      id: String(row.id),
      name: String(row.name ?? ''),
      deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    })),
    linesMissing
      ? []
      : (lines.data ?? []).map((row: { id: string; horse_id: string; text: string | null; deleted_at: string | null }) => ({
          id: String(row.id),
          horseId: String(row.horse_id),
          text: String(row.text ?? ''),
          deletedAt: row.deleted_at ? String(row.deleted_at) : null,
        })),
    linesMissing,
  )
  if (picks.length === 0) return json(req, 400, { error: 'Pick at least one feed.' })
  const now = new Date()
  const { data: openRows, error: openError } = await admin
    .from('low_feed_reports')
    .select('id, picks, pushed_at, created_at, reporter_name')
    .eq('barn_id', barnId)
    .is('cleared_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
  if (openError && openError.code !== '42P01' && openError.code !== 'PGRST205') {
    return json(req, 500, { error: 'Could not send the low-feed notice.' })
  }
  const current = openRows?.[0]
  const currentPicks = Array.isArray(current?.picks) ? (current.picks as LowFeedPick[]) : []
  const pushedAt = current?.pushed_at ? String(current.pushed_at) : current?.created_at ? String(current.created_at) : null
  if (current && !lowFeedAllowed(pushedAt, now)) {
    const merged = mergeLowFeedPicks(currentPicks, picks)
    const text = lowFeedPushText(merged)
    const { error: updateError } = await admin.from('low_feed_reports').update({ picks: merged }).eq('id', current.id)
    if (updateError) return json(req, 500, { error: 'Could not save the low-feed notice.' })
    return json(req, 200, {
      ok: true,
      id: current.id,
      reporterName: String(current.reporter_name ?? reporter),
      createdAt: current.created_at,
      pushed: false,
      body: text,
      picks: merged,
      sent: 0,
    })
  }
  const text = lowFeedPushText(picks)
  if (current) {
    await admin.from('low_feed_reports').update({ cleared_at: now.toISOString() }).eq('barn_id', barnId).is('cleared_at', null)
  }
  const { data: saved, error: saveError } = await admin
    .from('low_feed_reports')
    .insert({ barn_id: barnId, user_id: userId, reporter_name: reporter, picks, pushed_at: now.toISOString() })
    .select('id, created_at')
    .single()
  if (saveError || !saved) return json(req, 500, { error: 'Could not save the low-feed notice.' })
  const sent = await pushToBarn(admin, barnId, userId, { title: pushNotificationTitle(barn?.name), body: text, tag: `low-feed:${barnId}` })
  return json(req, 200, { ok: true, id: saved.id, reporterName: reporter, createdAt: saved.created_at, pushed: true, body: text, picks, sent })
}

function readReportId(value: unknown): string {
  if (typeof value !== 'string') return ''
  const id = value.trim().toLowerCase()
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id) ? id : ''
}

function claimMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  const message = error.message ?? ''
  return error.code === '42883' || error.code === 'PGRST202' || /claim_low_feed_report|could not find the function|schema cache/i.test(message)
}

/** One report id, one insert, one push. A repeat is a no-op. The 30-minute quiet check runs under the claim. */
async function publishReport(
  req: Request,
  reportId: string,
  kind: LowFeedKind | null,
  barnId: string | null,
  requested: ReturnType<typeof readLowFeedRequests>,
  answers: ReturnType<typeof readRoundBaleAnswers> = [],
): Promise<Response> {
  if (!barnId) return json(req, 400, { error: 'Missing the barn.' })
  if (!kind && requested.length === 0) return json(req, 400, { error: 'Pick at least one feed.' })
  if (!url || !serviceKey) return json(req, 500, { error: 'Could not send the low-feed notice.' })
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return json(req, 401, { error: 'Sign in first.' })
  const admin = createClient(url, serviceKey)
  const { data: userData, error: userError } = await admin.auth.getUser(token)
  const userId = userData.user?.id
  if (userError || !userId) return json(req, 401, { error: 'Sign in first.' })
  const { data: member, error: memberError } = await admin
    .from('members')
    .select('id, name, role, removed_at')
    .eq('barn_id', barnId)
    .eq('user_id', userId)
    .is('removed_at', null)
    .maybeSingle()
  if (memberError) return json(req, 500, { error: 'Could not send the low-feed notice.' })
  if (!member) return json(req, 403, { error: 'Only a barn member can report low feed.' })
  const [{ data: paused }, { data: barn }, { data: billing }] = await Promise.all([
    admin.rpc('barn_is_paused', { bid: barnId }),
    admin.from('barns').select('name, deleted_at').eq('id', barnId).maybeSingle(),
    admin.from('barn_billing').select('status, current_period_end').eq('barn_id', barnId).maybeSingle(),
  ])
  if (paused === true || barn?.deleted_at) return json(req, 403, { error: 'This barn is view only.' })
  const now = new Date()
  const open = pushAlertsOpen({
    deleted: false,
    enforce: Deno.env.get('BILLING_ENFORCE') === 'true',
    hasRow: Boolean(billing),
    status: billing?.status ?? null,
    currentPeriodEnd: billing?.current_period_end ?? null,
    now,
  })
  if (!open) return json(req, 403, { error: 'This barn is view only.' })
  let realPicks: LowFeedPick[] = []
  if (requested.length > 0) {
    const [horses, lines] = await Promise.all([
      admin.from('animals').select('id, name, deleted_at').eq('barn_id', barnId),
      admin.from('feed_lines').select('id, horse_id, text, deleted_at').eq('barn_id', barnId),
    ])
    if (horses.error) return json(req, 500, { error: 'Could not send the low-feed notice.' })
    const linesMissing = Boolean(lines.error && (lines.error.code === '42P01' || lines.error.code === 'PGRST205'))
    if (lines.error && !linesMissing) return json(req, 500, { error: 'Could not send the low-feed notice.' })
    realPicks = resolveLowFeedPicks(
      requested,
      (horses.data ?? []).map((row: { id: string; name: string | null; deleted_at: string | null }) => ({
        id: String(row.id),
        name: String(row.name ?? ''),
        deletedAt: row.deleted_at ? String(row.deleted_at) : null,
      })),
      linesMissing
        ? []
        : (lines.data ?? []).map((row: { id: string; horse_id: string; text: string | null; deleted_at: string | null }) => ({
            id: String(row.id),
            horseId: String(row.horse_id),
            text: String(row.text ?? ''),
            deletedAt: row.deleted_at ? String(row.deleted_at) : null,
          })),
      linesMissing,
    )
    if (realPicks.length === 0 && !kind) return json(req, 400, { error: 'Pick at least one feed.' })
  }
  const reporter = await reporterLabel(admin, barnId, userData.user, member)
  const stored = [
    ...(kind ? [{ kind, label: lowFeedTaskTitle(kind), ...(answers.length > 0 ? { answers } : {}) }] : []),
    ...realPicks,
  ]
  const claim = await claimLowFeedReport(admin, {
    reportId,
    barnId,
    userId,
    reporter,
    picks: stored,
    now,
  })
  if (claim.status === 'quiet' && claim.id && realPicks.length > 0) {
    const { data: openRow } = await admin.from('low_feed_reports').select('id, picks, cleared_at').eq('id', claim.id).maybeSingle()
    if (openRow && !openRow.cleared_at) {
      const merged = [
        ...(kind ? [{ kind, label: lowFeedTaskTitle(kind) }] : []),
        ...mergeLowFeedPicks(
          (Array.isArray(openRow.picks) ? openRow.picks : []).filter(
            (item: { horseId?: unknown }) => item && typeof item === 'object' && typeof item.horseId === 'string',
          ) as LowFeedPick[],
          realPicks,
        ),
      ]
      await admin.from('low_feed_reports').update({ picks: merged }).eq('id', openRow.id)
    }
  }
  if (claim.status === 'error') return json(req, 500, { error: 'Could not save the low-feed notice.' })
  if (claim.status !== 'push') {
    return json(req, 200, { ok: true, id: claim.id || reportId, reporterName: reporter, pushed: false, sent: 0 })
  }
  if (realPicks.length === 0) {
    await admin.from('low_feed_reports').update({ cleared_at: now.toISOString() }).eq('id', reportId)
  }
  const text = kind
    ? immediateLowFeedPush({ created: true, kind, reporterName: reporter, lastPushedAt: null, now, answersText: roundBaleAnswersText(answers) }).body
    : lowFeedPushText(realPicks) || 'Feed is low'
  const title = kind ? lowFeedTaskTitle(kind) : 'Low feed'
  const sent = await pushToBarn(admin, barnId, userId, { title, body: text, tag: `low-feed:${barnId}:${reportId}` })
  return json(req, 200, {
    ok: true,
    id: reportId,
    reporterName: reporter,
    pushed: true,
    title,
    body: text,
    picks: realPicks,
    sent,
  })
}

async function claimLowFeedReport(
  admin: ReturnType<typeof createClient>,
  input: { reportId: string; barnId: string; userId: string; reporter: string; picks: unknown; now: Date },
): Promise<{ status: 'duplicate' | 'quiet' | 'push' | 'error'; id: string | null }> {
  const { data, error } = await admin.rpc('claim_low_feed_report', {
    p_id: input.reportId,
    p_barn: input.barnId,
    p_user: input.userId,
    p_name: input.reporter,
    p_picks: input.picks,
    p_quiet_seconds: 30 * 60,
  })
  if (!error && data && typeof data === 'object') {
    const status = (data as { status?: unknown }).status
    const id = (data as { id?: unknown }).id
    if (status === 'duplicate' || status === 'quiet' || status === 'push') {
      return { status, id: typeof id === 'string' ? id : input.reportId }
    }
  }
  if (error && !claimMissing(error)) return { status: 'error', id: input.reportId }
  return claimLowFeedReportFallback(admin, input)
}

async function claimLowFeedReportFallback(
  admin: ReturnType<typeof createClient>,
  input: { reportId: string; barnId: string; userId: string; reporter: string; picks: unknown; now: Date },
): Promise<{ status: 'duplicate' | 'quiet' | 'push' | 'error'; id: string | null }> {
  const { data: rows, error } = await admin
    .from('low_feed_reports')
    .select('id, pushed_at')
    .eq('barn_id', input.barnId)
    .order('pushed_at', { ascending: false })
    .limit(20)
  if (error) return { status: 'error', id: input.reportId }
  const known: { id: string; pushedAt: string | null }[] = (rows ?? []).map((row: { id: string; pushed_at: string | null }) => ({
    id: String(row.id),
    pushedAt: row.pushed_at ? String(row.pushed_at) : null,
  }))
  const action = lowFeedClaimAction({ reportId: input.reportId, now: input.now, rows: known })
  if (action === 'duplicate') return { status: 'duplicate', id: input.reportId }
  if (action === 'quiet') {
    const open = known.find((row) => row.id !== input.reportId && row.pushedAt)
    return { status: 'quiet', id: open?.id ?? null }
  }
  const { error: insertError } = await admin.from('low_feed_reports').insert({
    id: input.reportId,
    barn_id: input.barnId,
    user_id: input.userId,
    reporter_name: input.reporter || 'Someone',
    picks: input.picks,
    pushed_at: input.now.toISOString(),
  })
  if (insertError?.code === '23505') return { status: 'duplicate', id: input.reportId }
  if (insertError) return { status: 'error', id: input.reportId }
  return { status: 'push', id: input.reportId }
}

type AuthUser = { email?: string | null; user_metadata?: Record<string, unknown> | null }
type MemberName = { name?: string | null; role?: string | null }

async function reporterLabel(
  admin: ReturnType<typeof createClient>,
  barnId: string,
  user: AuthUser | null | undefined,
  member: MemberName,
  fallbackName?: string | null,
): Promise<string> {
  const meta = user?.user_metadata ?? {}
  const metaUsername = typeof meta.username === 'string' ? meta.username : ''
  const metaName = typeof meta.name === 'string' ? meta.name : ''
  const username = usernameFromAccountEmail(user?.email) || metaUsername
  let peopleName = ''
  if (member.role === 'owner') {
    const { data, error } = await admin
      .from('people')
      .select('name')
      .eq('barn_id', barnId)
      .eq('role', 'owner')
      .is('deleted_at', null)
      .limit(1)
    if (!error) {
      const row = (data ?? [])[0] as { name?: string | null } | undefined
      peopleName = typeof row?.name === 'string' ? row.name : ''
    }
  }
  const memberName = typeof member.name === 'string' && member.name.trim() ? member.name : fallbackName
  return reporterDisplayName({
    memberName,
    role: typeof member.role === 'string' ? member.role : null,
    peopleName,
    profileName: metaName,
    username,
  })
}

async function pushToBarn(
  admin: ReturnType<typeof createClient>,
  barnId: string,
  reporterUserId: string,
  message: { title: string; body: string; tag: string },
): Promise<number> {
  if (!vapidPublic || !vapidPrivate) return 0
  const { data: subs } = await admin
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth, user_id')
    .eq('barn_id', barnId)
  const rows: { endpoint: string; p256dh: string; auth: string; userId: string | null }[] = (subs ?? []).map(
    (sub: { endpoint: string; p256dh: string; auth: string; user_id: string | null }) => ({
      endpoint: String(sub.endpoint ?? ''),
      p256dh: String(sub.p256dh ?? ''),
      auth: String(sub.auth ?? ''),
      userId: sub.user_id ? String(sub.user_id) : null,
    }),
  )
  const ended = await endedSitterUserIds(admin, barnId, new Date())
  const targets = pushTargets(rows.filter((row) => !row.userId || !ended.has(row.userId)), { excludeUserId: reporterUserId })
  webpush.setVapidDetails(subject, vapidPublic, vapidPrivate)
  let sent = 0
  for (const sub of targets) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(message),
      )
      sent += 1
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) {
        await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
      }
    }
  }
  return sent
}
