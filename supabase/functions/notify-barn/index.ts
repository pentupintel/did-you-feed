// Someone marked a chore done. The app calls this with that person's JWT.
// Supabase injects SUPABASE_SERVICE_ROLE_KEY into the function. It is not in SQL,
// and it is not sent to the browser. The key is only used here to read the other
// members' notice subscriptions, which row policies hide from the caller.
import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { pushAlertsOpen } from '../_shared/billingGate.ts'
import { endedSitterUserIds } from '../_shared/endedSitters.ts'
import { reporterDisplayName, usernameFromAccountEmail } from '../../../src/domain/ownerAccount.ts'
import { pushNotificationTitle } from '../../../src/domain/pushTitle.ts'
import { pushTargets } from '../../../src/domain/pushTargets.ts'
import { json, preflight } from '../_shared/owner.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY') ?? ''
const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
const subject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:barn@didyoufeed.local'

Deno.serve(async (req) => {
  const early = preflight(req)
  if (early) return early
  const send = (body: unknown) => json(req, 200, body)
  if (req.method !== 'POST') return send({ ok: false, drop: true })
  if (!url || !serviceKey) return send({ ok: false, retry: true })

  const header = req.headers.get('Authorization') ?? ''
  const token = header.replace(/^Bearer\s+/i, '').trim()
  if (!token) return send({ ok: false, drop: true })

  let body: { completionId?: unknown; tzOffset?: unknown }
  try {
    body = await req.json()
  } catch {
    return send({ ok: false, drop: true })
  }
  const completionId = typeof body.completionId === 'string' ? body.completionId : ''
  if (!completionId) return send({ ok: false, drop: true })

  const admin = createClient(url, serviceKey)
  const { data: userData, error: userError } = await admin.auth.getUser(token)
  const userId = userData.user?.id
  if (userError || !userId) return send({ ok: false, drop: true })

  const { data: completion, error: completionError } = await admin
    .from('completions')
    .select('id, barn_id, task_id, title_snapshot, kind_snapshot, horse_names, person_name, created_at, deleted_at')
    .eq('id', completionId)
    .maybeSingle()
  if (completionError) return send({ ok: false, retry: true })
  if (!completion || completion.deleted_at) return send({ ok: false, retry: true })
  if (completion.task_id) {
    const { data: task, error: taskError } = await admin
      .from('tasks')
      .select('deleted_at')
      .eq('id', completion.task_id)
      .maybeSingle()
    if (taskError) return send({ ok: false, retry: true })
    if (task?.deleted_at) return send({ ok: true, sent: 0 })
  }

  const { data: member, error: memberError } = await admin
    .from('members')
    .select('id, name, role')
    .eq('barn_id', completion.barn_id)
    .eq('user_id', userId)
    .is('removed_at', null)
    .maybeSingle()
  if (memberError) return send({ ok: false, retry: true })
  if (!member) return send({ ok: false, drop: true })

  const { data: barn, error: barnError } = await admin
    .from('barns')
    .select('name, timezone, deleted_at')
    .eq('id', completion.barn_id)
    .maybeSingle()
  if (barnError) return send({ ok: false, retry: true })
  const { data: billing, error: billingError } = await admin
    .from('barn_billing')
    .select('status, current_period_end')
    .eq('barn_id', completion.barn_id)
    .maybeSingle()
  if (billingError) return send({ ok: false, retry: true })
  const open = pushAlertsOpen({
    deleted: Boolean(barn?.deleted_at),
    enforce: Deno.env.get('BILLING_ENFORCE') === 'true',
    hasRow: Boolean(billing),
    status: billing?.status ?? null,
    currentPeriodEnd: billing?.current_period_end ?? null,
    now: new Date(),
  })
  if (!open) return send({ ok: true, sent: 0 })

  if (!vapidPublic || !vapidPrivate) return send({ ok: false, retry: true })

  const { data: subs, error: subError } = await admin
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth, user_id')
    .eq('barn_id', completion.barn_id)
  if (subError) return send({ ok: false, retry: true })
  const rows: { endpoint: string; p256dh: string; auth: string; userId: string | null }[] = (subs ?? []).map(
    (sub: { endpoint?: unknown; p256dh?: unknown; auth?: unknown; user_id?: unknown }) => ({
      endpoint: String(sub.endpoint ?? ''),
      p256dh: String(sub.p256dh ?? ''),
      auth: String(sub.auth ?? ''),
      userId: sub.user_id ? String(sub.user_id) : null,
    }),
  )
  const ended = await endedSitterUserIds(admin, String(completion.barn_id), new Date())
  const targets = pushTargets(rows.filter((row) => !row.userId || !ended.has(row.userId)), { excludeUserId: userId })

  const noticeId = `push:${completion.id}`
  const clock =
    clockInZone(String(completion.created_at), barn?.timezone || 'America/New_York') ||
    clockInOffset(String(completion.created_at), numberOffset(body.tzOffset))
  const who = await reporterLabel(admin, String(completion.barn_id), userData.user, member, completion.person_name)
  const text = donePushLine({
    personName: who || completion.person_name,
    kind: String(completion.kind_snapshot ?? ''),
    title: String(completion.title_snapshot ?? ''),
    horseNames: Array.isArray(completion.horse_names) ? completion.horse_names.map(String) : [],
    clock,
  })
  const { error: claimError } = await admin.from('notices').insert({
    id: noticeId,
    barn_id: completion.barn_id,
    kind: 'done',
    body: text,
    task_id: completion.task_id,
  })
  if (claimError?.code === '23505') return send({ ok: true, sent: 0 })
  if (claimError) return send({ ok: false, retry: true })

  webpush.setVapidDetails(subject, vapidPublic, vapidPrivate)

  let sent = 0
  for (const sub of targets) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify({
          title: pushNotificationTitle(barn?.name),
          body: text,
          tag: noticeId,
        }),
      )
      sent += 1
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) {
        await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
      }
    }
  }

  return send({ ok: true, sent })
})

function clockInZone(iso: string, timeZone: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
      .format(date)
      .replace(/\u202f/g, ' ')
  } catch {
    return ''
  }
}

function numberOffset(value: unknown): number {
  const offset = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(offset)) return 0
  return Math.max(-14 * 60, Math.min(14 * 60, offset))
}

function clockInOffset(iso: string, tzOffsetMinutes: number): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const local = new Date(date.getTime() - tzOffsetMinutes * 60_000)
  let hours = local.getUTCHours()
  const minutes = String(local.getUTCMinutes()).padStart(2, '0')
  const suffix = hours >= 12 ? 'PM' : 'AM'
  hours = hours % 12
  if (hours === 0) hours = 12
  return `${hours}:${minutes} ${suffix}`
}

async function reporterLabel(
  admin: ReturnType<typeof createClient>,
  barnId: string,
  user: { email?: string | null; user_metadata?: Record<string, unknown> | null } | null | undefined,
  member: { name?: string | null; role?: string | null },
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

function donePushLine(input: {
  personName: string | null
  kind: string
  title: string
  horseNames: string[]
  clock: string
}): string {
  const who = input.personName?.trim() || 'Someone'
  const horses = input.horseNames.map((name) => name.trim()).filter((name) => name && name !== 'Whole barn')
  if (input.kind === 'feeding') {
    const what = horses.length === 0 ? 'the horses' : horses.join(', ')
    return `${who} fed ${what} ✓ — ${input.clock}`
  }
  const title = input.title.trim() || 'a chore'
  return `${who} finished ${title} ✓ — ${input.clock}`
}
