// WHO FED?? push. The cron job calls this every five minutes with x-cron-secret.
// Trial reminders (7 days and 1 day before) are planned in src/domain/trialNotice.ts
// and are not sent here. schedule-alerts.sql is not approved to call them.
// SUPABASE_SERVICE_ROLE_KEY is injected into the function. It is not in the schedule SQL.
import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { pushAlertsOpen } from '../_shared/billingGate.ts'
import { cronSecretMatches } from '../_shared/cronSecret.ts'
import { alertsCutoff, planWhoFedPushes, type PushAnimal, type PushCompletion, type PushFeeding, type PushMark, type PushTask, type WhoFedPush } from '../_shared/whoFedPush.ts'
import { waterOpenPath, waterPushBody, waterPushRecipients, waterPushTag, waterReminderCancelledByCompletion, waterStartedLabel, type WaterReminderRow } from '../../../src/domain/water.ts'
import { planAppointmentReminders, type AppointmentReminderMark } from '../../../src/domain/appointmentReminders.ts'
import { pushNotificationTitle } from '../../../src/domain/pushTitle.ts'
import { endedSitterKeys } from '../../../src/domain/sitterLogin.ts'
import { planWaterFollowup, settleWaterPush, type WaterDispatchPlan } from '../../../src/domain/waterDispatch.ts'
import { lowFeedKindFromTitle, lowFeedNudgeDue, lowFeedNudgeRecipients } from '../../../src/domain/lowFeedTask.ts'
import { pushTargets } from '../../../src/domain/pushTargets.ts'
import { DISPATCH_ATTEMPT_CAP, DISPATCH_BATCH, DISPATCH_LEASE_MS } from '../../../src/domain/dispatchLease.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY') ?? ''
const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
const subject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:barn@didyoufeed.local'
const cronSecret = Deno.env.get('CRON_SECRET') ?? ''

Deno.serve(async (req) => {
  if (req.method !== 'POST') return Response.json({ ok: false, error: 'POST required' }, { status: 405 })
  const header = req.headers.get('x-cron-secret') ?? ''
  if (!cronSecretMatches(header, cronSecret)) return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 })

  let dryRun = false
  try {
    const body = await req.json()
    dryRun = Boolean(body && typeof body === 'object' && body.dry_run === true)
  } catch {
    dryRun = false
  }

  if (!url || !serviceKey) return Response.json({ ok: false, error: 'Supabase is not configured' }, { status: 500 })
  if (!dryRun && (!vapidPublic || !vapidPrivate)) {
    return Response.json({ ok: false, error: 'VAPID keys are not set' }, { status: 500 })
  }

  const supabase = createClient(url, serviceKey)
  const now = new Date()
  const enforce = Deno.env.get('BILLING_ENFORCE') === 'true'
  const since = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

  const [barns, billing, subs, tasks, animalsFirst, feedingsFirst, completions, marks] = await Promise.all([
    supabase.from('barns').select('id, name, timezone, alerts_enabled_at, deleted_at').is('deleted_at', null),
    supabase.from('barn_billing').select('barn_id, status, current_period_end'),
    supabase.from('push_subscriptions').select('barn_id, user_id, endpoint, p256dh, auth, created_at'),
    supabase.from('tasks').select('id, barn_id, title, time, kind, alerts, deleted_at, start_date, end_date, span_days, med_days, repeat, horse_ids, skip_dates').is('deleted_at', null),
    supabase.from('animals').select('id, barn_id, name, archived, deleted_at, feed_by_time').is('deleted_at', null),
    supabase.from('animal_feedings').select('barn_id, horse_id, task_id, grain, deleted_at').is('deleted_at', null),
    supabase.from('completions').select('task_id, date, horse_ids, deleted_at, barn_id').gte('date', since).is('deleted_at', null),
    supabase.from('alert_marks').select('task_id, occurrence_date, alert_number, sent, last_at, barn_id').gte('occurrence_date', since),
  ])
  const waterDueQuery = `sent_at.is.null,sent_at.lte.${new Date(now.getTime() - 15 * 60 * 1000).toISOString()}`
  let water = await supabase
    .from('water_reminders')
    .select('id, barn_id, user_id, task_id, occurrence_date, due_at, step, sent_at, answered_at, deleted_at, claimed_at, push_attempts, created_at, started_by')
    .is('deleted_at', null)
    .is('answered_at', null)
    .or(waterDueQuery)
  let waterLease = true
  if (water.error && /started_by/i.test(water.error.message ?? '')) {
    water = await supabase
      .from('water_reminders')
      .select('id, barn_id, user_id, task_id, occurrence_date, due_at, step, sent_at, answered_at, deleted_at, claimed_at, push_attempts, created_at')
      .is('deleted_at', null)
      .is('answered_at', null)
      .or(waterDueQuery)
  }
  if (water.error && /claimed_at|push_attempts/i.test(water.error.message ?? '')) {
    waterLease = false
    water = await supabase
      .from('water_reminders')
      .select('id, barn_id, user_id, task_id, occurrence_date, due_at, step, sent_at, answered_at, deleted_at, created_at')
      .is('deleted_at', null)
      .is('answered_at', null)
      .or(waterDueQuery)
  }
  const waterMissing = Boolean(
    water.error && (
      water.error.code === '42P01' ||
      /does not exist/i.test(water.error.message ?? '') ||
      (/step/i.test(water.error.message ?? '') && /schema cache|could not find|column/i.test(water.error.message ?? ''))
    ),
  )
  let animals = animalsFirst
  if (animals.error && /feed_by_time/i.test(animals.error.message ?? '')) {
    animals = await supabase.from('animals').select('id, barn_id, name, archived, deleted_at').is('deleted_at', null)
  }
  const feedingsMissing = Boolean(
    feedingsFirst.error && (
      feedingsFirst.error.code === '42P01' ||
      /animal_feedings|does not exist/i.test(feedingsFirst.error.message ?? '')
    ),
  )
  const feedings = feedingsMissing ? { data: [], error: null } : feedingsFirst
  const failed = [barns.error, billing.error, subs.error, tasks.error, animals.error, feedings.error, completions.error, marks.error, waterMissing ? null : water.error].find(Boolean)
  if (failed) return Response.json({ ok: false, error: failed.message }, { status: 500 })

  type BarnRow = { id: string; name?: string | null; timezone: string | null; alerts_enabled_at: string | null; deleted_at: string | null }
  type BillRow = { barn_id: string; status: string | null; current_period_end: string | null }
  type SubRow = { barn_id: string; user_id: string; endpoint: string; p256dh: string; auth: string; created_at: string }
  type TaskRow = {
    id: string
    barn_id: string
    title: string | null
    time: string | null
    kind: string | null
    alerts: boolean | null
    deleted_at: string | null
    start_date: string
    end_date: string | null
    span_days: number | null
    med_days: number | null
    repeat: { type: string; days?: number[] } | null
    horse_ids: string[] | null
    skip_dates: string[] | null
  }
  type AnimalRow = { id: string; barn_id: string; name?: string | null; archived: boolean | null; deleted_at: string | null; feed_by_time?: boolean | null }
  type FeedingRow = { barn_id: string; horse_id: string; task_id: string; grain: string | null; deleted_at: string | null }
  type CompletionRow = { task_id: string; date: string; horse_ids: string[] | null; deleted_at: string | null; barn_id: string }
  type MarkRow = { task_id: string | null; occurrence_date: string | null; alert_number: number | null; sent: number | null; last_at: string | null; barn_id: string }

  const barnRows = (barns.data ?? []) as BarnRow[]
  const billRows = (billing.data ?? []) as BillRow[]
  let sitterRows = await supabase.from('members').select('barn_id, user_id, role, removed_at, ends_at').eq('role', 'sitter').is('removed_at', null)
  if (sitterRows.error && /ends_at|role/i.test(sitterRows.error.message ?? '')) sitterRows = { data: [], error: null }
  const endedSitters = endedSitterKeys((sitterRows.data ?? []) as { barn_id?: unknown; user_id?: unknown; role?: unknown; removed_at?: unknown; ends_at?: unknown }[], now)
  const subRows = ((subs.data ?? []) as SubRow[]).filter((sub) => !endedSitters.has(`${String(sub.barn_id)}:${String(sub.user_id)}`))
  const taskRows = (tasks.data ?? []) as TaskRow[]
  const animalRows = (animals.data ?? []) as AnimalRow[]
  const feedingRows = (feedings.data ?? []) as FeedingRow[]
  const completionRows = (completions.data ?? []) as CompletionRow[]
  const markRows = (marks.data ?? []) as MarkRow[]

  const billingByBarn = new Map(billRows.map((row) => [String(row.barn_id), row]))
  const planned: Array<WhoFedPush & { barnId: string }> = []
  const subsByBarn = new Map<string, { endpoint: string; p256dh: string; auth: string; created_at: string }[]>()
  for (const sub of subRows) {
    const barnId = String(sub.barn_id)
    const list = subsByBarn.get(barnId) ?? []
    list.push(sub)
    subsByBarn.set(barnId, list)
  }

  for (const barn of barnRows) {
    if (barn.deleted_at) continue
    const barnId = String(barn.id)
    const barnSubs = subsByBarn.get(barnId) ?? []
    if (barnSubs.length === 0) continue
    const bill = billingByBarn.get(barnId)
    const open = pushAlertsOpen({
      deleted: false,
      enforce,
      hasRow: Boolean(bill),
      status: bill?.status ?? null,
      currentPeriodEnd: bill?.current_period_end ?? null,
      now,
    })
    if (!open) continue
    const barnTasks: PushTask[] = taskRows
      .filter((row) => String(row.barn_id) === barnId)
      .map((row) => ({
        id: String(row.id),
        title: String(row.title ?? ''),
        kind: String(row.kind ?? ''),
        time: row.time ? String(row.time) : null,
        alerts: row.alerts !== false,
        deletedAt: row.deleted_at ?? null,
        startDate: String(row.start_date).slice(0, 10),
        endDate: row.end_date ? String(row.end_date).slice(0, 10) : null,
        spanDays: row.span_days ?? null,
        medDays: row.med_days ?? null,
        repeat: row.repeat && typeof row.repeat === 'object' ? row.repeat : { type: 'once' },
        horseIds: Array.isArray(row.horse_ids) ? row.horse_ids.map(String) : [],
        skipDates: Array.isArray(row.skip_dates) ? row.skip_dates.map((day) => String(day).slice(0, 10)) : [],
      }))
    const barnAnimals: PushAnimal[] = animalRows
      .filter((row) => String(row.barn_id) === barnId)
      .map((row) => ({
        id: String(row.id),
        deletedAt: row.deleted_at ?? null,
        archived: Boolean(row.archived),
        feedByTime: row.feed_by_time === true,
      }))
    const barnFeedings: PushFeeding[] = feedingRows
      .filter((row) => String(row.barn_id) === barnId)
      .map((row) => ({
        horseId: String(row.horse_id),
        taskId: String(row.task_id),
        grain: String(row.grain ?? ''),
        deletedAt: row.deleted_at ?? null,
      }))
    const barnCompletions: PushCompletion[] = completionRows
      .filter((row) => String(row.barn_id) === barnId)
      .map((row) => ({
        taskId: String(row.task_id),
        date: String(row.date).slice(0, 10),
        horseIds: Array.isArray(row.horse_ids) ? row.horse_ids.map(String) : [],
        deletedAt: row.deleted_at ?? null,
      }))
    const barnMarks: PushMark[] = markRows
      .filter((row) => String(row.barn_id) === barnId && row.task_id && row.occurrence_date && row.alert_number && Number(row.sent) > 0)
      .map((row) => ({
        taskId: String(row.task_id),
        date: String(row.occurrence_date).slice(0, 10),
        alertNumber: Number(row.alert_number),
        sentAt: String(row.last_at ?? ''),
      }))
    const cutoff = alertsCutoff(
      barn.alerts_enabled_at ? String(barn.alerts_enabled_at) : null,
      barnSubs.map((sub) => String(sub.created_at)),
    )
    for (const item of planWhoFedPushes({
      now,
      timeZone: barn.timezone || 'America/New_York',
      alertsEnabledAt: cutoff,
      tasks: barnTasks,
      animals: barnAnimals,
      completions: barnCompletions,
      marks: barnMarks,
      feedings: barnFeedings,
    })) {
      planned.push({ ...item, barnId })
    }
  }

  const waterRows = waterMissing ? [] : ((water.data ?? []) as Array<{
    id: string
    barn_id: string
    user_id: string
    task_id: string
    occurrence_date: string
    due_at: string
    step: number | null
    sent_at: string | null
    answered_at: string | null
    deleted_at: string | null
    claimed_at?: string | null
    push_attempts?: number | null
    created_at?: string | null
    started_by?: string | null
  }>)
  const waterDue = waterRows.flatMap((row): Array<{ reminder: WaterReminderRow; cancel: boolean; plan: WaterDispatchPlan | null; attempts: number }> => {
    const date = String(row.occurrence_date).slice(0, 10)
    const taskId = row.task_id ? String(row.task_id) : ''
    const completed = waterReminderCancelledByCompletion({
      taskId,
      barnId: String(row.barn_id),
      date,
      completions: completionRows.map((item) => ({
        barnId: String(item.barn_id),
        taskId: item.task_id ? String(item.task_id) : '',
        date: String(item.date).slice(0, 10),
        deletedAt: item.deleted_at ? String(item.deleted_at) : null,
      })),
    })
    const stored: WaterReminderRow = {
      id: String(row.id),
      barnId: String(row.barn_id),
      userId: String(row.user_id),
      taskId,
      date,
      dueAt: String(row.due_at),
      step: Number(row.step) || 1,
      sentAt: row.sent_at,
      answeredAt: row.answered_at,
      deletedAt: row.deleted_at,
    }
    if (completed) return [{ reminder: stored, cancel: true, plan: null, attempts: 0 }]
    const barn = barnRows.find((item) => String(item.id) === stored.barnId)
    const bill = billingByBarn.get(stored.barnId)
    const open = pushAlertsOpen({
      deleted: Boolean(barn?.deleted_at),
      enforce,
      hasRow: Boolean(bill),
      status: bill?.status ?? null,
      currentPeriodEnd: bill?.current_period_end ?? null,
      now,
    })
    if (!open) return []
    const attempts = Number(row.push_attempts) || 0
    const plan = planWaterFollowup(
      {
        step: stored.step,
        sentAt: stored.sentAt,
        dueAt: stored.dueAt,
        attempts,
        claimedAt: row.claimed_at ? String(row.claimed_at) : null,
        startedAt: row.created_at ? String(row.created_at) : null,
      },
      now,
      subRows.map((sub) => ({
        barnId: String(sub.barn_id),
        endpoint: String(sub.endpoint),
        userId: String(sub.user_id),
      })),
      { barnId: stored.barnId, userId: stored.userId },
    )
    if (plan.action === 'wait') return []
    const reminder: WaterReminderRow = { ...stored, step: plan.step, dueAt: plan.dueAt, sentAt: null }
    return [{ reminder, cancel: false, plan, attempts }]
  })

  const appointmentDue = await dueAppointmentReminders(supabase, {
    now,
    enforce,
    barnRows,
    billingByBarn,
    animalRows,
    subsByBarn,
  })

  if (dryRun) {
    return Response.json({
      ok: true,
      dry_run: true,
      sent: 0,
      alerts: planned.map((item) => ({
        barnId: item.barnId,
        taskId: item.taskId,
        date: item.date,
        alertNumber: item.alertNumber,
        due: item.due,
        title: item.title,
        body: item.body,
      })),
      water: waterDue.filter((item) => !item.cancel && item.plan).map((item) => item.reminder.id),
      appointments: appointmentDue.map((item) => ({ barnId: item.barnId, eventId: item.eventId, kind: item.kind, body: item.body })),
    })
  }

  webpush.setVapidDetails(subject, vapidPublic, vapidPrivate)
  const leaseBefore = new Date(now.getTime() - DISPATCH_LEASE_MS).toISOString()
  const deliveredCounts: number[] = []
  if (req.signal.aborted) return Response.json({ ok: false, error: 'aborted' }, { status: 499 })

  await Promise.all(
    planned.slice(0, DISPATCH_BATCH).map(async (item) => {
      if (req.signal.aborted) return
      const inserted = await supabase
        .from('alert_marks')
        .upsert(
          {
            id: item.markId,
            barn_id: item.barnId,
            task_id: item.taskId,
            occurrence_date: item.date,
            alert_number: item.alertNumber,
            sent: 0,
            last_at: now.toISOString(),
          },
          { onConflict: 'barn_id,task_id,occurrence_date,alert_number', ignoreDuplicates: true },
        )
        .select('id, sent')
      let owned = Boolean(inserted.data && inserted.data.length > 0 && Number(inserted.data[0].sent) === 0)
      if (!owned) {
        const reclaimed = await supabase
          .from('alert_marks')
          .update({ last_at: now.toISOString() })
          .eq('barn_id', item.barnId)
          .eq('task_id', item.taskId)
          .eq('occurrence_date', item.date)
          .eq('alert_number', item.alertNumber)
          .eq('sent', 0)
          .lt('last_at', leaseBefore)
          .select('id')
        owned = Boolean(reclaimed.data && reclaimed.data.length > 0)
      }
      if (!owned) return
      const count = await deliverPushes(
        supabase,
        pushTargets(subsByBarn.get(item.barnId) ?? []),
        JSON.stringify({ title: pushNotificationTitle(barnRows.find((row) => String(row.id) === item.barnId)?.name), body: item.body, tag: item.noticeId }),
      )
      if (count < 1) return
      await supabase.from('alert_marks').update({ sent: item.alertNumber, last_at: now.toISOString() }).eq('id', item.markId).eq('sent', 0)
      await supabase.from('notices').upsert({
        id: item.noticeId,
        barn_id: item.barnId,
        kind: 'who_fed',
        body: item.body,
        task_id: item.taskId,
      })
      deliveredCounts.push(count)
    }),
  )

  await Promise.all(
    waterDue.slice(0, DISPATCH_BATCH).map(async (item) => {
      if (req.signal.aborted) return
      if (item.cancel) {
        await supabase.from('water_reminders').update({ deleted_at: now.toISOString() }).eq('id', item.reminder.id).is('answered_at', null)
        return
      }
      if (item.reminder.answeredAt || item.reminder.deletedAt || !item.plan || item.plan.action === 'wait') return
      const plan = item.plan
      const waterRow = waterRows.find((row) => String(row.id) === item.reminder.id)
      const linkedTitle = taskRows.find((row) => String(row.id) === item.reminder.taskId)?.title
      const choreTitle = linkedTitle ? String(linkedTitle) : ''
      const fromChore = Boolean(item.reminder.taskId && choreTitle)
      const barnZone = barnRows.find((row) => String(row.id) === item.reminder.barnId)?.timezone || 'America/New_York'
      const payload = JSON.stringify({
        title: pushNotificationTitle(barnRows.find((row) => String(row.id) === item.reminder.barnId)?.name),
        body: waterPushBody({
          step: plan.step,
          taskTitle: choreTitle,
          fromChore,
          startedLabel: waterStartedLabel(waterRow?.created_at ? String(waterRow.created_at) : null, barnZone),
          startedBy: waterRow?.started_by ? String(waterRow.started_by) : '',
        }),
        tag: waterPushTag(item.reminder.id, plan.step),
        url: waterOpenPath(item.reminder.id),
      })
      const waterSubs = waterPushRecipients(
        subRows.map((sub) => ({
          barnId: String(sub.barn_id),
          endpoint: String(sub.endpoint),
          userId: String(sub.user_id),
          p256dh: sub.p256dh,
          auth: sub.auth,
        })),
        { barnId: item.reminder.barnId, userId: item.reminder.userId, step: plan.step },
      )
      const clock = {
        sent_at: plan.sentAt,
        step: plan.step,
        due_at: plan.dueAt,
        ...(waterLease ? { claimed_at: now.toISOString(), push_attempts: 0 } : {}),
      }
      if (plan.action === 'commit-then-send') {
        let claim = supabase
          .from('water_reminders')
          .update(clock)
          .eq('id', item.reminder.id)
          .is('deleted_at', null)
          .is('answered_at', null)
        claim = plan.expectedSentAt ? claim.eq('sent_at', plan.expectedSentAt) : claim.is('sent_at', null)
        if (waterLease) claim = claim.or(`claimed_at.is.null,claimed_at.lt.${leaseBefore}`)
        const { data: claimed, error: claimError } = await claim.select('id')
        if (claimError || !claimed || claimed.length === 0) return
        const result = await deliverWaterPushes(supabase, waterSubs, payload)
        if (result.accepted > 0) deliveredCounts.push(result.accepted)
        return
      }
      let claim = supabase
        .from('water_reminders')
        .update(waterLease ? { claimed_at: now.toISOString() } : { due_at: item.reminder.dueAt })
        .eq('id', item.reminder.id)
        .is('deleted_at', null)
        .is('answered_at', null)
        .is('sent_at', null)
      if (waterLease) claim = claim.or(`claimed_at.is.null,claimed_at.lt.${leaseBefore}`)
      const { data: claimed, error: claimError } = await claim.select('id')
      if (claimError || !claimed || claimed.length === 0) return
      const result = await deliverWaterPushes(supabase, waterSubs, payload)
      const settled = settleWaterPush({ delivered: result.accepted, failures: result.failures, attempts: item.attempts })
      let mark = supabase
        .from('water_reminders')
        .update(settled.commit ? clock : waterLease ? { push_attempts: settled.attempts } : { due_at: item.reminder.dueAt })
        .eq('id', item.reminder.id)
        .is('deleted_at', null)
        .is('answered_at', null)
        .is('sent_at', null)
      await mark
      if (settled.commit && result.accepted > 0) deliveredCounts.push(result.accepted)
    }),
  )

  let nudgeRows = await supabase
    .from('tasks')
    .select('id, barn_id, title, created_at, last_nudged_at, nudge_claimed_at, nudge_attempts, deleted_at')
    .is('deleted_at', null)
  if (nudgeRows.error && /nudge_claimed_at|nudge_attempts/i.test(nudgeRows.error.message ?? '')) {
    nudgeRows = await supabase.from('tasks').select('id, barn_id, title, created_at, last_nudged_at, deleted_at').is('deleted_at', null)
  }
  const nudgeMissing = Boolean(
    nudgeRows.error && /last_nudged_at/i.test(nudgeRows.error.message ?? ''),
  )
  if (!nudgeMissing && !nudgeRows.error) {
    const lowRows = (nudgeRows.data ?? []).filter((row: { title?: unknown }) => lowFeedKindFromTitle(String(row.title ?? '')))
    const lowIds = lowRows.map((row: { id?: unknown }) => String(row.id ?? '')).filter(Boolean)
    const doneIds = new Set<string>()
    if (lowIds.length > 0) {
      const done = await supabase
        .from('completions')
        .select('task_id, barn_id, deleted_at')
        .in('task_id', lowIds)
        .is('deleted_at', null)
      if (!done.error) {
        for (const item of done.data ?? []) {
          const doneRow = item as { task_id?: unknown; barn_id?: unknown; deleted_at?: unknown }
          if (!doneRow.deleted_at) doneIds.add(`${String(doneRow.barn_id)}:${String(doneRow.task_id)}`)
        }
      }
    }
    const pausedBarn = new Map<string, boolean>()
    for (const row of lowRows.slice(0, DISPATCH_BATCH)) {
      const barnId = String(row.barn_id ?? '')
      const taskId = String(row.id ?? '')
      if (!barnId || !taskId) continue
      if (!pausedBarn.has(barnId)) {
        const { data: paused } = await supabase.rpc('barn_is_paused', { bid: barnId })
        pausedBarn.set(barnId, paused === true)
      }
      const completed = doneIds.has(`${barnId}:${taskId}`)
      const due = lowFeedNudgeDue({
        title: String(row.title ?? ''),
        createdAt: String(row.created_at ?? ''),
        lastNudgedAt: row.last_nudged_at ? String(row.last_nudged_at) : null,
        deletedAt: row.deleted_at ? String(row.deleted_at) : null,
        completed,
        paused: pausedBarn.get(barnId) === true,
        now,
      })
      if (!due) continue
      const stamp = now.toISOString()
      const attempts = Number(row.nudge_attempts) || 0
      if (attempts >= DISPATCH_ATTEMPT_CAP) continue
      let claim = supabase
        .from('tasks')
        .update({ nudge_claimed_at: stamp, nudge_attempts: attempts + 1 })
        .eq('id', taskId)
        .eq('barn_id', barnId)
        .is('deleted_at', null)
        .or(`nudge_claimed_at.is.null,nudge_claimed_at.lt.${leaseBefore}`)
      claim = row.last_nudged_at ? claim.eq('last_nudged_at', row.last_nudged_at) : claim.is('last_nudged_at', null)
      const { data: claimed, error: claimError } = await claim.select('id')
      const missingLease = Boolean(claimError && /nudge_claimed_at|nudge_attempts/i.test(claimError.message ?? ''))
      if (!missingLease && (claimError || !claimed || claimed.length === 0)) continue
      const body = `${String(row.title ?? 'Low feed')} is still open.`
      const count = await deliverPushes(
        supabase,
        lowFeedNudgeRecipients(
          subRows.map((item) => ({ ...item, barnId: String(item.barn_id), endpoint: String(item.endpoint), userId: String(item.user_id) })),
          barnId,
        ),
        JSON.stringify({ title: pushNotificationTitle(barnRows.find((barn) => String(barn.id) === barnId)?.name), body, tag: `low-feed:${taskId}` }),
      )
      if (count < 1) continue
      let sentMark = supabase.from('tasks').update({ last_nudged_at: stamp }).eq('id', taskId).eq('barn_id', barnId).is('deleted_at', null)
      sentMark = row.last_nudged_at ? sentMark.eq('last_nudged_at', row.last_nudged_at) : sentMark.is('last_nudged_at', null)
      await sentMark
      deliveredCounts.push(count)
    }
  }

  for (const item of appointmentDue) {
    const inserted = await supabase.from('event_alert_marks').insert({
      id: item.markId,
      barn_id: item.barnId,
      event_id: item.eventId,
      kind: item.kind,
      event_date: item.eventDate,
      event_time: item.eventTime,
      sent_at: now.toISOString(),
    }).select('id')
    if (inserted.error) continue
    const count = await deliverPushes(
      supabase,
      pushTargets(subsByBarn.get(item.barnId) ?? []),
      JSON.stringify({ title: pushNotificationTitle(barnRows.find((row) => String(row.id) === item.barnId)?.name), body: item.body, tag: item.markId, url: item.url }),
    )
    if (count < 1) {
      await supabase.from('event_alert_marks').delete().eq('id', item.markId)
      continue
    }
    deliveredCounts.push(count)
  }

  const sent = deliveredCounts.reduce((sum, count) => sum + count, 0)
  return Response.json({ ok: true, dry_run: false, sent, alerts: planned.length })
})

async function dueAppointmentReminders(
  admin: ReturnType<typeof createClient>,
  input: {
    now: Date
    enforce: boolean
    barnRows: Array<{ id: string; timezone: string | null; alerts_enabled_at: string | null; deleted_at: string | null }>
    billingByBarn: Map<string, { status: string | null; current_period_end: string | null }>
    animalRows: Array<{ id: string; barn_id: string; name?: string | null; archived: boolean | null; deleted_at: string | null }>
    subsByBarn: Map<string, unknown[]>
  },
): Promise<Array<ReturnType<typeof planAppointmentReminders>[number] & { barnId: string }>> {
  let events = await admin.from('events').select('id, barn_id, title, type, date, time, horse_ids, deleted_at, remind').is('deleted_at', null)
  if (events.error && /remind/i.test(events.error.message ?? '')) {
    events = await admin.from('events').select('id, barn_id, title, type, date, time, horse_ids, deleted_at').is('deleted_at', null)
  }
  if (events.error) return []
  const marks = await admin.from('event_alert_marks').select('barn_id, event_id, kind, event_date, event_time')
  if (marks.error) return []
  const sent = ((marks.data ?? []) as Array<{ barn_id: string; event_id: string; kind: string; event_date: string; event_time: string | null }>).map(
    (row): AppointmentReminderMark => ({
      eventId: String(row.event_id),
      kind: row.kind === '24hour' ? '24hour' : '3day',
      eventDate: String(row.event_date).slice(0, 10),
      eventTime: row.event_time ? String(row.event_time) : '',
    }),
  )
  const names = new Map(
    input.animalRows
      .filter((row) => !row.deleted_at && !row.archived)
      .map((row) => [String(row.id), String(row.name ?? '').trim()]),
  )
  const due: Array<ReturnType<typeof planAppointmentReminders>[number] & { barnId: string }> = []
  for (const barn of input.barnRows) {
    if (barn.deleted_at) continue
    const barnId = String(barn.id)
    if ((input.subsByBarn.get(barnId) ?? []).length === 0) continue
    const bill = input.billingByBarn.get(barnId)
    const open = pushAlertsOpen({
      deleted: false,
      enforce: input.enforce,
      hasRow: Boolean(bill),
      status: bill?.status ?? null,
      currentPeriodEnd: bill?.current_period_end ?? null,
      now: input.now,
    })
    if (!open) continue
    const rows = ((events.data ?? []) as Array<Record<string, unknown>>).filter((row) => String(row.barn_id) === barnId)
    const planned = planAppointmentReminders({
      now: input.now,
      timeZone: barn.timezone || 'America/New_York',
      sent: sent.filter((mark) => rows.some((row) => String(row.id) === mark.eventId)),
      events: rows.map((row) => ({
        id: String(row.id),
        name: String(row.title ?? '').trim() || eventTypeName(String(row.type ?? '')),
        date: String(row.date).slice(0, 10),
        time: row.time ? String(row.time) : null,
        animals: (Array.isArray(row.horse_ids) ? row.horse_ids : []).map((id) => names.get(String(id)) ?? '').filter(Boolean),
        deletedAt: row.deleted_at ? String(row.deleted_at) : null,
        remind: row.remind === false ? false : true,
      })),
    })
    for (const item of planned) due.push({ ...item, barnId })
  }
  return due
}

function eventTypeName(type: string): string {
  if (type === 'vet') return 'Vet'
  if (type === 'farrier') return 'Farrier'
  if (type === 'dentist') return 'Dentist'
  if (type === 'show') return 'Show'
  return 'Appointment'
}

async function deliverPushes(
  admin: ReturnType<typeof createClient>,
  subs: { endpoint: string; p256dh: string; auth: string }[],
  payload: string,
): Promise<number> {
  const results = await Promise.allSettled(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload,
        )
        return true
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) {
          await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
        }
        return false
      }
    }),
  )
  return results.filter((result) => result.status === 'fulfilled' && result.value).length
}

async function deliverWaterPushes(
  admin: ReturnType<typeof createClient>,
  subs: { endpoint: string; p256dh: string; auth: string }[],
  payload: string,
): Promise<{ accepted: number; failures: Array<'permanent' | 'transient'> }> {
  const failures: Array<'permanent' | 'transient'> = []
  let accepted = 0
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload,
        )
        accepted += 1
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) {
          await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
          failures.push('permanent')
          return
        }
        failures.push('transient')
      }
    }),
  )
  return { accepted, failures }
}
