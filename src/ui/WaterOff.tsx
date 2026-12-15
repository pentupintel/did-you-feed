import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { OpenItem } from '../domain/schedule'
import { WATER_QUESTION, isWaterTroughTask, shouldAutoOpenWaterPrompt, waterAnswerEffect, waterFollowupText, waterOnPromptTask, waterPromptStillDismissed, waterReminderBlockedByCompletion, waterUnansweredAdvance } from '../domain/water'
import { profileDisplayName } from '../domain/ownerAccount'
import { useBarn } from '../state/BarnContext'
import { BackButton } from './chrome'
import { useAuthSession } from '../state/useAuthSession'
import {
  advanceWaterReminder,
  cancelWaterReminders,
  listWaterReminders,
  markWaterReminderSent,
  onWaterReminders,
  pullWaterReminders,
  resolveWaterOff,
  scheduleWaterReminder,
} from '../data/waterReminders'
export interface WaterPrompt {
  item: OpenItem
  reminderId: string | null
  reminder: boolean
  step: number | null
  /** The feeding check-off is already saved. Yes must not write another one. */
  saved: boolean
}

let asker: ((item: OpenItem) => void) | null = null
let askSaved: ((item: OpenItem) => void) | null = null

export function askWaterOff(item: OpenItem): boolean {
  if (!isWaterTroughTask(item.task) || !asker) return false
  asker(item)
  return true
}

/** After a feeding check-off with Water filled. Same question, same reminder. */
export function askWaterLeftOn(item: OpenItem): boolean {
  if (!askSaved) return false
  askSaved(item)
  return true
}

export function WaterOff({
  prompt,
  onYes,
  onNo,
  onDismiss,
}: {
  prompt: WaterPrompt
  onYes: () => void
  onNo: () => void
  onDismiss: () => void
}) {
  return createPortal(
    <div className="water-off" role="dialog" aria-modal="true" aria-labelledby="water-q">
      <BackButton label="Back" onClick={onDismiss} />
      <button type="button" className="water-close" aria-label="Close" onClick={onDismiss}>
        ×
      </button>
      <h1 id="water-q" className={prompt.reminder ? 'water-follow' : undefined}>
        {prompt.reminder ? waterFollowupText(prompt.step ?? 1) : WATER_QUESTION}
      </h1>
      {prompt.reminder ? null : <p className="hint">{prompt.item.task.title}</p>}
      <button type="button" className="btn-red water-choice" onClick={onYes}>Yes</button>
      <button type="button" className="btn-clay water-choice" onClick={onNo}>No</button>
    </div>,
    document.body,
  )
}

export function WaterWatch() {
  const { snap, canWrite, complete } = useBarn()
  const session = useAuthSession()
  const [prompt, setPrompt] = useState<WaterPrompt | null>(null)
  const dismissed = useRef(new Map<string, number>())

  useEffect(() => onWaterReminders(() => {
    setPrompt((current) => {
      if (!current?.reminderId) return current
      const row = listWaterReminders().find((item) => item.id === current.reminderId)
      if (!row || row.answeredAt || row.deletedAt) return null
      return current
    })
  }), [])

  useEffect(() => {
    asker = (item) => setPrompt({ item, reminderId: null, reminder: false, step: null, saved: false })
    askSaved = (item) => setPrompt({ item, reminderId: null, reminder: false, step: null, saved: true })
    return () => {
      asker = null
      askSaved = null
    }
  }, [])

  useEffect(() => {
    const userId = session.userId
    if (!userId) return
    void pullWaterReminders(userId)
  }, [session.userId])

  useEffect(() => {
    if (!snap) return
    const openFromUrl = () => {
      const id = new URLSearchParams(location.search).get('water')
      if (!id) return
      const row = listWaterReminders().find((item) => item.id === id)
      const task = row?.taskId
        ? snap.tasks.find((item) => item.id === row.taskId && !item.deletedAt)
        : row
          ? waterOnPromptTask(row.date)
          : undefined
      if (!row || !task || row.answeredAt || row.deletedAt) return
      const done = snap.completions.some(
        (item) => !item.deletedAt && item.taskId === task.id && item.date === row.date,
      )
      setPrompt({
        item: {
          task,
          date: row.date,
          at: new Date(),
          openHorseIds: task.horseIds.length === 0 ? ['*'] : task.horseIds,
          when: 'today',
          med: null,
        },
        reminderId: row.id,
        reminder: true,
        step: row.step,
        saved: done,
      })
    }
    openFromUrl()
    window.addEventListener('popstate', openFromUrl)
    window.addEventListener('hashchange', openFromUrl)
    return () => {
      window.removeEventListener('popstate', openFromUrl)
      window.removeEventListener('hashchange', openFromUrl)
    }
  }, [snap])

  useEffect(() => {
    if (!snap || prompt) return
    const look = () => {
      if (document.visibilityState !== 'visible') return
      const now = new Date()
      for (const row of listWaterReminders()) {
        const next = waterUnansweredAdvance(row, now)
        if (next) advanceWaterReminder(row.id, next.step, next.dueAt)
      }
      const due = listWaterReminders().find((row) => {
        if (waterPromptStillDismissed(dismissed.current.get(row.id), row.step)) return false
        if (!shouldAutoOpenWaterPrompt(row, new Set(), new Date())) return false
        if (!row.taskId) return true
        return snap.tasks.some((item) => item.id === row.taskId && !item.deletedAt)
      })
      if (!due) return
      const task = due.taskId ? snap.tasks.find((item) => item.id === due.taskId && !item.deletedAt) : waterOnPromptTask(due.date)
      if (!task) return
      const done = due.taskId
        ? snap.completions.some((item) => !item.deletedAt && item.taskId === due.taskId && item.date === due.date)
        : false
      if (due.taskId && waterReminderBlockedByCompletion(task.title, done, task.choreType)) {
        cancelWaterReminders(due.taskId, due.date)
        return
      }
      if (!markWaterReminderSent(due.id, new Date())) return
      setPrompt({
        item: {
          task,
          date: due.date,
          at: new Date(),
          openHorseIds: task.horseIds.length === 0 ? ['*'] : task.horseIds,
          when: 'today',
          med: null,
        },
        reminderId: due.id,
        reminder: true,
        step: due.step,
        saved: done,
      })
    }
    look()
    const timer = window.setInterval(look, 15000)
    document.addEventListener('visibilitychange', look)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', look)
    }
  }, [snap, prompt])

  function clearWaterParam() {
    const url = new URL(location.href)
    if (!url.searchParams.has('water')) return
    url.searchParams.delete('water')
    history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }

  async function finish(answer: 'yes' | 'no' | 'dismiss') {
    if (!prompt) return
    const current = prompt
    clearWaterParam()
    if (answer === 'dismiss' && current.reminderId) dismissed.current.set(current.reminderId, current.step ?? 1)
    setPrompt(null)
    const now = new Date()
    if (answer === 'dismiss') return
    const effect = waterAnswerEffect(answer, now, current.reminder ? current.step : null)
    if (effect.complete) {
      if (current.reminderId) {
        const member = snap?.members?.find((row) => row.userId === session.userId && !row.removedAt)
        const ownerName = profileDisplayName({
          peopleName: snap?.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
          settingsName: snap?.settings.ownerName,
          username: session.username,
        })
        const who = member?.role === 'owner' ? ownerName : member?.name?.trim() || session.name?.trim() || ownerName || 'Someone'
        await resolveWaterOff(current.reminderId, who, now)
        return
      }
      if (!canWrite) return
      if (current.saved) return
      await complete(current.item.task.id, current.item.date, {
        horseIds: current.item.openHorseIds,
        waterFilled: false,
        stallsCleaned: false,
        chips: [],
        note: '',
      })
      return
    }
    if (!effect.schedule || effect.step == null || !effect.dueAt) return
    if (current.reminderId) {
      advanceWaterReminder(current.reminderId, effect.step, effect.dueAt)
      return
    }
    const barnId = snap?.settings.barnId
    const userId = session.userId
    if (!barnId || !userId || !canWrite) return
    const member = snap?.members?.find((row) => row.userId === userId && !row.removedAt)
    const ownerName = profileDisplayName({
      peopleName: snap?.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
      settingsName: snap?.settings.ownerName,
      username: session.username,
    })
    const startedBy = member?.role === 'owner' ? ownerName : member?.name?.trim() || session.name?.trim() || ownerName || 'Someone'
    scheduleWaterReminder({
      barnId,
      userId,
      taskId: current.item.task.id,
      date: current.item.date,
      now,
      step: effect.step,
      startedBy,
    })
  }

  if (!prompt) return null
  return (
    <WaterOff
      prompt={prompt}
      onYes={() => void finish('yes')}
      onNo={() => void finish('no')}
      onDismiss={() => void finish('dismiss')}
    />
  )
}
