import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  addChip as addChipRow,
  clearLocalBarn,
  collapseDuplicateTasks,
  completeTask,
  setCompletionPhoto,
  installDemo,
  loadSnapshot,
  onLocalChange,
  newId,
  resetBarn,
  saveChip,
  saveEvent,
  saveHorse,
  saveAnimalFeeding as persistAnimalFeeding,
  saveAnimalGear as persistAnimalGear,
  saveMealItem as persistMealItem,
  saveJournalNote as persistJournalNote,
  savePasture as persistPasture,
  saveProject as persistProject,
  saveProjectSignup as persistProjectSignup,
  saveFeedLine as persistFeedLine,
  saveOnboarding,
  saveMembers,
  savePerson,
  saveSettings,
  saveAssignment,
  saveTask,
  setEventAttended,
  softDelete,
  type CompleteInput,
  type OnboardInput,
} from '../data/db'
import { whoFedDue } from '../domain/alerts'
import { localDate } from '../domain/dates'
import { keyboardIsOpen } from '../domain/resume'
import { isWaterTroughTask } from '../domain/water'
import { cancelWaterReminders, markWaterAnswered, pendingWaterReminder } from '../data/waterReminders'
import { shareNotePhoto } from '../data/notePhoto'
import { billingAccess, billingPhaseForBarn, coveredBillingMemory, showFreeMonthCard, type BillingCardPhase } from '../domain/billing'
import { canEditAnimalCare, canManageBarn } from '../domain/memberAccess'
import { feedingChangeBlocked } from '../domain/careRefusal'
import { completionActorName } from '../domain/ownerAccount'
import { listAlertMarks, listNotices, saveAlertMark, saveNotice } from '../data/db'
import { billingEnforce, checkoutReturnPending, clearCheckoutReturn, loadBarnBilling, loadBarnPauseFlag, readCachedBilling, writeCachedBilling } from '../data/billing'
import { barnIsPaused } from '../domain/pausedBarn'
import { shouldLinkBarn } from '../data/linkBarn'
import { clearBrowserBarnResidue, connectBarn, queueBarnPush, reclaimPushSubscription } from '../data/remote'
import { startQuietSync } from '../data/sync'
import { supabase, supabaseConfigured } from '../data/supabase'
import { pullRides, saveRide as persistRide } from '../data/rides'
import { useAuthSession } from './useAuthSession'
import { journalChangeAllowed } from '../domain/journalNotes'
import { canManagePastures } from '../domain/pastures'
import { projectChangeAllowed, signupChangeAllowed } from '../domain/projects'
import { useBarnFeatures } from '../data/barnFeatures'
import type { BarnFeatures } from '../domain/barnFeatures'
import type { AnimalFeeding, AnimalGear, BarnEvent, FeedLine, Horse, JournalNote, MealItem, NoteChip, Pasture, Person, Project, ProjectSignup, Ride, Settings, Snapshot, Task, TaskAssignment } from '../domain/types'

interface BarnApi {
  snap: Snapshot | null
  error: string | null
  reload: () => Promise<void>
  finishOnboarding: (input: OnboardInput) => Promise<void>
  loadDemo: () => Promise<void>
  startOver: () => Promise<void>
  updateProfile: (patch: { barnName?: string; ownerName?: string }) => Promise<void>
  saveHorse: (horse: Horse) => Promise<void>
  saveFeedLine: (row: FeedLine) => Promise<void>
  saveAnimalFeeding: (row: AnimalFeeding) => Promise<void>
  saveAnimalGear: (row: AnimalGear) => Promise<void>
  saveMealItem: (row: MealItem) => Promise<void>
  saveJournalNote: (row: JournalNote) => Promise<void>
  savePasture: (row: Pasture) => Promise<void>
  saveProject: (row: Project) => Promise<void>
  saveProjectSignup: (row: ProjectSignup) => Promise<void>
  /** Per-barn switches. Read only. Only the admin tools change them. */
  features: BarnFeatures
  saveRide: (row: Ride) => Promise<void>
  removeRide: (id: string) => Promise<void>
  addPerson: (name: string) => Promise<void>
  removePerson: (id: string) => Promise<void>
  saveTask: (task: Task) => Promise<void>
  saveAssignment: (row: TaskAssignment) => Promise<void>
  removeTask: (id: string) => Promise<void>
  saveEvent: (event: BarnEvent) => Promise<void>
  removeEvent: (id: string) => Promise<void>
  setAttended: (id: string, attended: boolean) => Promise<void>
  complete: (taskId: string, date: string, input: CompleteInput) => Promise<{ id: string; photoError: string | null } | null>
  undoCompletion: (id: string) => Promise<void>
  addChip: (label: string) => Promise<void>
  renameChip: (chip: NoteChip, label: string) => Promise<void>
  removeChip: (id: string) => Promise<void>
  moveChip: (id: string, dir: -1 | 1) => Promise<void>
  settings: Settings | null
  canWrite: boolean
  needsCheckout: boolean
  billingStatus: string | null
  billingHasRow: boolean
  billingPeriodEnd: string | null
  billingReady: boolean
  paused: boolean
  linkPending: boolean
}

const BarnContext = createContext<BarnApi | null>(null)

export function BarnProvider({ children }: { children: ReactNode }) {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const session = useAuthSession()
  const [billing, setBilling] = useState<{
    barnId: string
    phase: BillingCardPhase
    hasRow: boolean
    status: string | null
    currentPeriodEnd: string | null
  } | null>(null)
  const [linkPending, setLinkPending] = useState(true)
  const [pauseOn, setPauseOn] = useState(false)
  const queue = useRef(Promise.resolve())

  const reload = useCallback(async () => {
    setSnap(await loadSnapshot())
    setError(null)
  }, [])

  useEffect(() => {
    let stop = false
    const unsub = onLocalChange(() => {
      if (stop) return
      void loadSnapshot()
        .then((next) => {
          if (!stop) setSnap(next)
        })
        .catch(() => undefined)
    })
    void (async () => {
      try {
        await collapseDuplicateTasks()
        if (!stop) setSnap(await loadSnapshot())
      } catch {
        if (!stop) setError('Could not open the barn.')
      }
    })()
    startQuietSync()
    return () => {
      stop = true
      unsub()
    }
  }, [])

  useEffect(() => {
    const client = supabase
    if (!client) return
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setLinkPending(false)
        window.setTimeout(() => {
          void (async () => {
            const { data: current } = await client.auth.getSession()
            if (current.session) return
            await clearLocalBarn()
            clearBrowserBarnResidue()
            setSnap(await loadSnapshot())
          })()
        }, 0)
        return
      }
      if (session && shouldLinkBarn(event)) {
        setLinkPending(true)
        window.setTimeout(() => {
          void (async () => {
            try {
              const current = await loadSnapshot()
              await connectBarn({ allowCreate: current.settings.onboarded })
              setSnap(await loadSnapshot())
              void reclaimPushSubscription()
            } finally {
              setLinkPending(false)
            }
          })()
        }, 0)
      } else if (!session) {
        setLinkPending(false)
      }
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!snap) return
    let stop = false
    const tick = async () => {
      const marks = await listAlertMarks()
      const due = whoFedDue(snap, new Date(), marks)
      for (const item of due) {
        if (stop) return
        const existing = (await listNotices()).some((notice) => notice.id === item.id)
        if (!existing) {
          await saveNotice({
            id: item.id,
            barnId: snap.settings.barnId ?? null,
            kind: 'who_fed',
            body: item.body,
            taskId: item.taskId,
            createdAt: new Date().toISOString(),
            read: false,
          })
        }
        await saveAlertMark(item.mark)
      }
      if (snap.settings.barnId && supabase) {
        const { quietSync } = await import('../data/remote')
        const ok = await quietSync()
        if (!ok) console.error('Could not save a barn change')
      }
      if (!stop && due.length > 0) setSnap(await loadSnapshot())
    }
    void tick()
    const timer = window.setInterval(() => void tick(), 60_000)
    const onOnline = () => void tick()
    window.addEventListener('online', onOnline)
    return () => {
      stop = true
      window.clearInterval(timer)
      window.removeEventListener('online', onOnline)
    }
  }, [snap])

  useEffect(() => {
    const barnId = snap?.settings.barnId
    if (session.status === 'loading') return
    if (!barnId || !supabaseConfigured) return
    let stop = false
    let polls = 0
    const cached = readCachedBilling(session.userId, barnId)
    const covered = coveredBillingMemory(
      cached ? { userId: session.userId ?? '', barnId, hasRow: cached.hasRow, status: cached.status } : null,
      session.userId,
      barnId,
    )
    if (covered) {
      setBilling((current) =>
        current?.barnId === barnId && current.phase === 'ready'
          ? current
          : { barnId, phase: 'ready', hasRow: true, status: covered.status, currentPeriodEnd: null },
      )
    }
    const pull = () => {
      void loadBarnBilling(barnId).then((row) => {
        if (stop) return
        if (row.readError) {
          setBilling({ barnId, phase: 'error', hasRow: false, status: null, currentPeriodEnd: null })
          return
        }
        setBilling({
          barnId,
          phase: 'ready',
          hasRow: row.hasRow,
          status: row.status,
          currentPeriodEnd: row.currentPeriodEnd,
        })
        writeCachedBilling(session.userId, barnId, row)
      })
    }
    pull()
    const timer = window.setInterval(() => {
      if (!checkoutReturnPending()) return
      polls += 1
      pull()
      if (polls >= 8) {
        clearCheckoutReturn()
        window.clearInterval(timer)
      }
    }, 2000)
    const editing = () =>
      keyboardIsOpen({
        activeTag: document.activeElement?.tagName ?? null,
        innerHeight: window.innerHeight,
        viewportHeight: window.visualViewport?.height ?? null,
      })
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !editing()) pull()
    }
    const onFocus = () => {
      if (!editing()) pull()
    }
    window.addEventListener('focus', onFocus)
    window.addEventListener('pageshow', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stop = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('pageshow', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [snap?.settings.barnId, session.status, session.userId])

  useEffect(() => {
    let stop = false
    void loadBarnPauseFlag().then((on) => {
      if (!stop) setPauseOn(on)
    })
    return () => {
      stop = true
    }
  }, [snap?.settings.barnId])

  const barnId = snap?.settings.barnId ?? null
  const phase = billingPhaseForBarn({
    barnId,
    sessionKnown: session.status !== 'loading',
    record: billing,
  })
  const forThisBarn = billing?.barnId === barnId ? billing : null
  const paused = barnIsPaused({
    enabled: pauseOn,
    now: new Date(),
    phase,
    hasRow: Boolean(forThisBarn?.hasRow),
    status: forThisBarn?.status,
    currentPeriodEnd: forThisBarn?.currentPeriodEnd ?? null,
  })
  const canWrite =
    !paused &&
    (phase === 'unknown' ||
      phase === 'loading' ||
      billingAccess({
        status: forThisBarn?.status,
        hasRow: Boolean(forThisBarn?.hasRow),
        enforce: billingEnforce,
      }) === 'full')
  const needsCheckout = showFreeMonthCard({
    phase,
    configured: supabaseConfigured,
    barnId,
    manages: canEditAnimalCare(snap?.settings.role, snap?.settings.coOwner),
    hasRow: Boolean(forThisBarn?.hasRow),
    status: forThisBarn?.status,
  })

  useEffect(() => {
    const id = snap?.settings.barnId
    if (!id) return
    void pullRides(id).then(async (changed) => {
      if (changed) setSnap(await loadSnapshot())
    })
  }, [snap?.settings.barnId])

  const run = useCallback(async (fn: () => Promise<void>) => {
    const job = queue.current.then(fn, fn)
    queue.current = job.then(
      () => undefined,
      () => undefined,
    )
    await job
    setSnap(await loadSnapshot())
  }, [])

  const runWrite = useCallback(
    async (fn: () => Promise<void>) => {
      if (!canWrite) return
      await run(fn)
    },
    [run, canWrite],
  )

  const features = useBarnFeatures(snap?.settings.barnId)

  const api = useMemo<BarnApi>(() => {
    return {
      snap,
      error,
      reload,
      settings: snap?.settings ?? null,
      canWrite,
      needsCheckout,
      billingStatus: billing?.status ?? null,
      billingHasRow: Boolean(forThisBarn?.hasRow),
      billingPeriodEnd: forThisBarn?.currentPeriodEnd ?? null,
      billingReady: phase === 'ready',
      paused,
      linkPending,
      finishOnboarding: (input) => run(() => saveOnboarding(input)),
      loadDemo: () => runWrite(() => installDemo()),
      startOver: () => runWrite(() => resetBarn()),
      updateProfile: (patch) =>
        run(async () => {
          const current = await loadSnapshot()
          const ownerName = patch.ownerName?.trim() ?? current.settings.ownerName
          const barnName = patch.barnName?.trim() ?? current.settings.barnName
          await saveSettings({ ...current.settings, ownerName, barnName })
          if (!patch.ownerName) return
          const person =
            current.people.find((row) => row.id === current.settings.ownerPersonId && !row.deletedAt) ??
            current.people.find((row) => !row.deletedAt && row.role === 'owner')
          if (person) await savePerson({ ...person, name: ownerName })
          const members = current.members ?? []
          const mine = members.find(
            (row) => !row.removedAt && (row.role === 'owner' || (current.settings.userId && row.userId === current.settings.userId)),
          )
          if (mine && mine.name !== ownerName) {
            await saveMembers(members.map((row) => (row.id === mine.id ? { ...row, name: ownerName } : row)))
            if (supabase) {
              const { error } = await supabase.from('members').update({ name: ownerName }).eq('id', mine.id)
              if (error) console.error('Could not rename the owner on the barn', error.message)
            }
          }
        }),
      saveHorse: (horse) =>
        runWrite(async () => {
          const current = await loadSnapshot()
          const prior = current.horses.find((row) => row.id === horse.id)
          const hiding = Boolean(horse.deletedAt) || Boolean(horse.archived && !prior?.archived)
          if (hiding && !canEditAnimalCare(current.settings.role, current.settings.coOwner)) return
          await saveHorse(horse)
        }),
      saveFeedLine: (row) => runWrite(() => persistFeedLine(row)),
      saveAnimalFeeding: (row) => runWrite(() => persistAnimalFeeding(row)),
      saveAnimalGear: (row) => runWrite(() => persistAnimalGear(row)),
      saveMealItem: (row) => runWrite(() => persistMealItem(row)),
      saveJournalNote: (row) =>
        runWrite(async () => {
          const current = await loadSnapshot()
          if (!journalChangeAllowed({
            prior: (current.journalNotes ?? []).find((note) => note.id === row.id) ?? null,
            next: row,
            userId: session.userId,
            role: current.settings.role,
            coOwner: current.settings.coOwner,
            canWrite,
          })) return
          await persistJournalNote(row)
        }),
      features,
      savePasture: (row) =>
        runWrite(async () => {
          const current = await loadSnapshot()
          if (!canWrite || !features.pastures || !canManagePastures(current.settings.role, current.settings.coOwner)) return
          await persistPasture(row)
        }),
      saveProject: (row) =>
        runWrite(async () => {
          const current = await loadSnapshot()
          if (!features.projects) return
          if (!projectChangeAllowed({
            prior: (current.projects ?? []).find((item) => item.id === row.id) ?? null,
            next: row,
            who: { role: current.settings.role, coOwner: current.settings.coOwner, userId: session.userId },
            signups: current.projectSignups,
            canWrite,
          })) return
          await persistProject(row)
        }),
      saveProjectSignup: (row) =>
        runWrite(async () => {
          const current = await loadSnapshot()
          if (!features.projects) return
          if (!signupChangeAllowed({
            prior: (current.projectSignups ?? []).find((item) => item.id === row.id) ?? null,
            next: row,
            project: (current.projects ?? []).find((item) => item.id === row.projectId),
            signups: current.projectSignups,
            userId: session.userId,
            canWrite,
          })) return
          await persistProjectSignup(row)
        }),
      saveRide: (row) => runWrite(() => persistRide(row)),
      removeRide: (id) =>
        runWrite(async () => {
          const current = await loadSnapshot()
          if (!canEditAnimalCare(current.settings.role, current.settings.coOwner)) return
          const row = (current.rides ?? []).find((ride) => ride.id === id)
          if (!row) return
          const stamp = new Date().toISOString()
          await persistRide({ ...row, deletedAt: stamp, updatedAt: stamp })
        }),
      addPerson: (name) =>
        runWrite(async () => {
          const current = await loadSnapshot()
          const clean = name.trim()
          if (!clean) return
          const now = new Date().toISOString()
          const person: Person = {
            id: newId(),
            name: clean,
            role: 'helper',
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
            syncStatus: 'local',
            deviceId: current.settings.deviceId,
          }
          await savePerson(person)
        }),
      removePerson: (id) =>
        runWrite(async () => {
          const current = await loadSnapshot()
          if (!canManageBarn(current.settings.role)) return
          await softDelete('people', id)
        }),
      saveTask: (task) =>
        runWrite(async () => {
          const current = await loadSnapshot()
          const prior = current.tasks.find((row) => row.id === task.id)
          if (
            feedingChangeBlocked({
              role: current.settings.role,
              coOwner: current.settings.coOwner,
              previousKind: prior?.kind,
              nextKind: task.kind,
            })
          ) {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('dyf-toast', {
                  detail: { message: 'Only an owner or co-owner can change a feeding. It was not saved.', ms: 5000 },
                }),
              )
            }
            return
          }
          await saveTask(task)
        }),
      saveAssignment: (row) => runWrite(() => saveAssignment(row)),
      removeTask: (id) =>
        runWrite(async () => {
          const current = await loadSnapshot()
          if (!canEditAnimalCare(current.settings.role, current.settings.coOwner)) return
          const task = current.tasks.find((row) => row.id === id)
          await softDelete('tasks', id)
          if (task && isWaterTroughTask(task)) cancelWaterReminders(task.id, localDate())
        }),
      saveEvent: (event) => runWrite(() => saveEvent(event)),
      removeEvent: (id) =>
        runWrite(async () => {
          const current = await loadSnapshot()
          if (!canEditAnimalCare(current.settings.role, current.settings.coOwner)) return
          await softDelete('events', id)
        }),
      setAttended: (id, attended) => runWrite(() => setEventAttended(id, attended)),
      complete: async (taskId, date, input) => {
        let result: { id: string; photoError: string | null } | null = null
        await runWrite(async () => {
          let next = input
          let settled = false
          const current = await loadSnapshot()
          const task = current.tasks.find((item) => item.id === taskId && !item.deletedAt)
          const pending = pendingWaterReminder(taskId, date)
          const actor =
            input.personName?.trim() ||
            completionActorName({
              members: current.members ?? [],
              userId: session.userId,
              peopleName: current.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
              settingsName: current.settings.ownerName,
              username: session.username,
              sessionName: session.name,
            })
          if (actor) next = { ...next, personName: actor }
          if (pending && task && isWaterTroughTask(task)) {
            const who = actor || 'Someone'
            const marked = await markWaterAnswered(pending.id, who)
            if (marked) {
              next = { ...next, note: marked.body, personName: who }
              settled = true
            }
          }
          const row = await completeTask(taskId, date, next)
          if (!row) return
          if (isWaterTroughTask({ title: row.titleSnapshot, choreType: task?.choreType }) && !settled) cancelWaterReminders(taskId, date)
          let photoError: string | null = null
          if (row.photoDataUrl) {
            const shared = await shareNotePhoto(row.id, row.photoDataUrl)
            await setCompletionPhoto(row.id, { photoDataUrl: shared.dataUrl, photoPath: shared.photoPath })
            photoError = shared.error
          }
          queueBarnPush(row.id)
          result = { id: row.id, photoError }
        })
        return result
      },
      undoCompletion: (id) => runWrite(() => softDelete('completions', id)),
      addChip: (label) => runWrite(() => addChipRow(label)),
      renameChip: (chip, label) =>
        runWrite(async () => {
          const clean = label.trim()
          if (!clean) return
          await saveChip({ ...chip, label: clean })
        }),
      removeChip: (id) =>
        runWrite(async () => {
          const current = await loadSnapshot()
          if (!canEditAnimalCare(current.settings.role, current.settings.coOwner)) return
          await softDelete('chips', id)
        }),
      moveChip: (id, dir) =>
        runWrite(async () => {
          const current = await loadSnapshot()
          const chips = current.chips
            .filter((c) => !c.deletedAt)
            .sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label))
          const index = chips.findIndex((c) => c.id === id)
          const nextIndex = index + dir
          if (index < 0 || nextIndex < 0 || nextIndex >= chips.length) return
          const reordered = chips.slice()
          const [row] = reordered.splice(index, 1)
          if (!row) return
          reordered.splice(nextIndex, 0, row)
          for (let n = 0; n < reordered.length; n++) {
            const chip = reordered[n]
            if (chip && chip.sort !== n) await saveChip({ ...chip, sort: n })
          }
        }),
    }
  }, [snap, error, reload, run, runWrite, canWrite, needsCheckout, billing, linkPending, paused, session.userId, features])

  return <BarnContext.Provider value={api}>{children}</BarnContext.Provider>
}

export function useBarn(): BarnApi {
  const value = useContext(BarnContext)
  if (!value) throw new Error('The barn screen is outside its provider.')
  return value
}
