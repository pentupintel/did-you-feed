import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { listNotices } from './data/db'
import { displayNotice, noticeSheetRows, openChoreKeys, openNoticeId, visibleNoticeCount } from './domain/alerts'
import { roundBaleTail } from './domain/roundBale'
import { profileDisplayName, replaceOwnerUsername } from './domain/ownerAccount'
import { useAuthSession } from './state/useAuthSession'
import { dismissNotice, loadDismissedNotices } from './data/noticeDismiss'
import { dayWord, localDate } from './domain/dates'
import { buildToday, type OpenItem } from './domain/schedule'
import { CalendarScreen, DayDetail } from './screens/CalendarScreen'
import { HorseDetail, Horses } from './screens/Horses'
import { Onboarding } from './screens/Onboarding'
import { Profile } from './screens/Profile'
import { BarnSetup } from './screens/BarnSetup'
import { hideBarnWhileSwitching } from './domain/accountBarn'
import { appointmentTapHeld, rememberAppointmentTap } from './domain/appointmentReminders'
import { taskStartDate } from './domain/addTask'
import { entryScreen, hashOnAppOpen, holdForBarnLink } from './domain/gate'
import { isPasswordResetPath } from './domain/passwordReset'
import { keyboardIsOpen, shouldTreatAsReopen } from './domain/resume'
import { HelperInstall, Welcome } from './screens/SignIn'
import { ResetPassword } from './screens/ResetPassword'
import { DeleteAccountPage } from './screens/DeleteAccount'
import { isDeleteAccountPath } from './domain/legal'
import { signOut } from './data/remote'
import { readMemberBarn } from './domain/memberBarn'
import { useAppOpenTracking } from './data/useAppOpenTracking'
import { clearOldInviteLink, isOldInviteUrl, markOldInviteLink, oldInviteTarget, readOldInviteLink } from './domain/oldInviteLink'
import { readHeldRecoveryCode } from './domain/recoveryCode'
import { familyPasswordPrompt, loadEndedSitting } from './data/familyLogin'
import { passwordSkipRemembered, shouldOfferFamilyPassword } from './domain/familyPassword'
import { FamilyPassword } from './screens/FamilyPassword'
import { NativeOfflineGate } from './native/OfflineScreen'
import { offerHomeScreenInstall } from './native/shell'
import { runningInStoreApp } from './native/runtime'
import { HomeScreenPopup, browserInstallChoice, runningStandalone } from './ui/InstallApp'
import { SitterView } from './screens/SitterView'
import { Today } from './screens/Today'
import { ProjectDetail, ProjectForm, Projects } from './screens/Projects'
import { BarnProvider, useBarn } from './state/BarnContext'
import { checkoutReachable } from './domain/billing'
import { ApplePlanPreview } from './ui/ApplePlan'
import { BillingButton } from './ui/billing'
import { FeedbackButton } from './ui/Feedback'
import { WelcomeNotePopup } from './ui/WelcomeNote'
import { Sheet, Wordmark } from './ui/chrome'
import { NotePhoto } from './ui/NotePhoto'
import type { Snapshot } from './domain/types'
import { canEditAssign } from './domain/assign'
import { PausedBarn } from './screens/PausedBarn'
import { SittingEnded } from './screens/SittingEnded'
import { canEditAnimalCare, isLimitedMember } from './domain/memberAccess'
import { EventDetail } from './ui/EventDetail'
import { ForgotPasswordView, RecoveryCodePanel, SaveRecoveryCode } from './ui/RecoveryCode'
import { AddSheet, DoneSheet, UpcomingSheet, type AddSeed } from './ui/sheets'
import { RideSheet } from './ui/RideLog'
import { askWaterOff, WaterWatch } from './ui/WaterOff'
import { GotFeed } from './ui/GotFeed'
import { lowFeedKindFromTitle, type LowFeedKind } from './domain/lowFeedTask'

function previewPassword(): boolean {
  if (!import.meta.env.DEV) return false
  return new URLSearchParams(location.search).get('password') === '1'
}

function PasswordPreview() {
  const [open, setOpen] = useState(true)
  if (open) return <FamilyPassword userId="preview-user" onDone={() => setOpen(false)} />
  return (
    <main className="screen">
      <header className="today-head">
        <h1>Today</h1>
      </header>
      <p className="hint">You're in the app.</p>
    </main>
  )
}

function previewRecovery(): 'save' | 'code' | 'email' | 'profile' | null {
  if (!import.meta.env.DEV) return null
  const value = new URLSearchParams(location.search).get('recovery')
  if (value === 'save' || value === 'code' || value === 'email' || value === 'profile') return value
  return null
}

function RecoveryPreview({ which }: { which: 'save' | 'code' | 'email' | 'profile' }) {
  if (which === 'save') return <SaveRecoveryCode code="K7NP-4RHW-M3QX" purpose="signup" onSaved={() => undefined} />
  if (which === 'profile') {
    return (
      <div className="app">
        <div className="screen">
          <header className="page-head">
            <h1>Profile</h1>
          </header>
          <RecoveryCodePanel />
        </div>
      </div>
    )
  }
  return (
    <ForgotPasswordView
      login={which === 'email' ? 'caroline@barn.com' : 'caroline'}
      step={which === 'code' ? 'code' : 'start'}
      message={which === 'email' ? 'Check that email for a reset link.' : ''}
      ok={which === 'email'}
      busy={false}
      code={which === 'code' ? 'K7NP-4RHW-M3QX' : ''}
      password={which === 'code' ? 'long-enough' : ''}
      confirm={which === 'code' ? 'long-enough' : ''}
      onLogin={() => undefined}
      onCode={() => undefined}
      onPassword={() => undefined}
      onConfirm={() => undefined}
      onContinue={() => undefined}
      onReset={() => undefined}
      onBack={() => undefined}
    />
  )
}

function previewPause(): 'owner' | 'family' | null {
  if (!import.meta.env.DEV) return null
  const value = new URLSearchParams(location.search).get('paused')
  if (value === 'owner' || value === 'family') return value
  return null
}

type Route =
  | { name: 'today' }
  | { name: 'horses' }
  | { name: 'horse'; id: string }
  | { name: 'calendar' }
  | { name: 'day'; date: string }
  | { name: 'profile' }
  | { name: 'setup' }
  | { name: 'projects' }
  | { name: 'project'; id: string; mode: 'view' | 'edit' | 'new' }
  | { name: 'signin' }
  | { name: 'sitter'; token: string }

type SheetState =
  | { kind: 'done'; item: OpenItem }
  | { kind: 'upcoming' }
  | { kind: 'add'; seed: AddSeed }
  | { kind: 'event'; date?: string; eventId?: string }
  | { kind: 'event-detail'; eventId: string }
  | { kind: 'bell' }
  | { kind: 'ride'; horseId?: string; rideId?: string; date?: string }

function parseHash(hash: string): Route {
  const parts = hash.replace(/^#/, '').split('/').filter(Boolean)
  if (parts[0] === 'horses' && parts[1]) return { name: 'horse', id: decodeURIComponent(parts[1]) }
  if (parts[0] === 'horses') return { name: 'horses' }
  if (parts[0] === 'calendar' && /^\d{4}-\d{2}-\d{2}$/.test(parts[1] ?? '')) {
    return { name: 'day', date: parts[1] ?? localBlank() }
  }
  if (parts[0] === 'calendar') return { name: 'calendar' }
  if (parts[0] === 'projects' && parts[1] === 'new') return { name: 'project', id: '', mode: 'new' }
  if (parts[0] === 'projects' && parts[1]) return { name: 'project', id: decodeURIComponent(parts[1]), mode: parts[2] === 'edit' ? 'edit' : 'view' }
  if (parts[0] === 'projects') return { name: 'projects' }
  if (parts[0] === 'profile') return { name: 'profile' }
  if (parts[0] === 'setup') return { name: 'setup' }
  if (parts[0] === 'signin') return { name: 'signin' }
  if (parts[0] === 'sitter' && parts[1]) return { name: 'sitter', token: decodeURIComponent(parts[1]) }
  return { name: 'today' }
}

function localBlank(): string {
  return '1970-01-01'
}

function readSheet(): SheetState | null {
  const state = history.state as { dyfSheet?: SheetState } | null
  return state?.dyfSheet ?? null
}

function previewApple(): 'subscribe' | 'manage' | null {
  if (!import.meta.env.DEV) return null
  const value = new URLSearchParams(location.search).get('apple')
  if (value === 'subscribe' || value === 'manage') return value
  return null
}

export default function App() {
  const applePreview = previewApple()
  if (applePreview) return <ApplePlanPreview which={applePreview} />
  const recovery = previewRecovery()
  if (recovery) return <RecoveryPreview which={recovery} />
  if (previewPassword()) return <PasswordPreview />
  // Public page for Google Play and anyone who cannot sign in. No barn is loaded for it.
  if (isDeleteAccountPath(location.pathname)) return <DeleteAccountPage />
  const preview = previewPause()
  if (preview) {
    return <PausedBarn owner={preview === 'owner'} barnId={null} onBilling={preview === 'owner' ? () => undefined : undefined} />
  }
  return (
    <BarnProvider>
      <Shell />
      <NativeOfflineGate />
    </BarnProvider>
  )
}

function honorAppointmentTap(): void {
  rememberAppointmentTap(location.search, location.hash)
  const params = new URLSearchParams(location.search.replace(/^\?/, ''))
  if (params.get('reminder') !== '1') return
  const url = new URL(location.href)
  url.searchParams.delete('reminder')
  history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`)
}

/**
 * Old invite links (#/join/CODE, /join/CODE, ?join=CODE) never open an invite or join screen.
 * They land on sign-in, with one line saying invite links are gone. Someone already signed in goes on to Today.
 */
function captureOpeningHash(): string {
  const url = { pathname: location.pathname, search: location.search, hash: location.hash }
  if (isOldInviteUrl(url)) {
    markOldInviteLink()
    const target = oldInviteTarget(false)
    history.replaceState(history.state, '', `${location.origin}/${target}`)
    return target
  }
  return location.hash
}

function Shell() {
  const { snap, error, reload, linkPending } = useBarn()
  const session = useAuthSession()
  const [hash, setHash] = useState(() => captureOpeningHash())
  const [oldInvite, setOldInvite] = useState(readOldInviteLink)
  const [recoveryHold, setRecoveryHold] = useState(() => Boolean(readHeldRecoveryCode()))
  const [familyPassword, setFamilyPassword] = useState(false)
  const [endedSitting, setEndedSitting] = useState<{ barn: string; endedOn: string } | null>(null)
  const [resetting, setResetting] = useState(() => isPasswordResetPath(location.pathname))
  useEffect(() => {
    const refresh = () => {
      if (isOldInviteUrl({ pathname: location.pathname, search: location.search, hash: location.hash })) {
        markOldInviteLink()
        history.replaceState(history.state, '', `${location.origin}/${oldInviteTarget(false)}`)
        setOldInvite(true)
      }
      setHash(location.hash)
      setRecoveryHold(Boolean(readHeldRecoveryCode()))
    }
    window.addEventListener('hashchange', refresh)
    window.addEventListener('dyf-recovery-hold', refresh)
    return () => {
      window.removeEventListener('hashchange', refresh)
      window.removeEventListener('dyf-recovery-hold', refresh)
    }
  }, [])
  useEffect(() => {
    if (!oldInvite || session.status !== 'in') return
    clearOldInviteLink()
    setOldInvite(false)
    location.hash = oldInviteTarget(true)
  }, [oldInvite, session.status])
  useEffect(() => {
    if (session.status !== 'in') {
      setFamilyPassword(false)
      setEndedSitting(null)
      return
    }
    let stop = false
    const skipped = passwordSkipRemembered(localStorage, session.userId)
    void familyPasswordPrompt().then((needed) => {
      if (!stop) setFamilyPassword(shouldOfferFamilyPassword({ serverSaysPrompt: needed, skipped }))
    })
    void loadEndedSitting().then((ended) => {
      if (!stop) setEndedSitting(ended)
    })
    return () => {
      stop = true
    }
  }, [session.status, session.userId])
  // Build 127: quiet app-open record. No UI; does nothing until signed in with a barn.
  // Placed before every early return so hooks always run in the same order.
  const openTrackBarnId = snap?.settings.barnId ?? (snap?.settings.role === 'owner' ? null : readMemberBarn())
  const openTrackHold =
    hideBarnWhileSwitching({ sessionUserId: session.userId, localUserId: snap?.settings.userId ?? null }) ||
    holdForBarnLink({
      signedIn: session.status === 'in',
      onboarded: Boolean(snap?.settings.onboarded),
      barnId: openTrackBarnId,
      linkPending,
    })
  useAppOpenTracking({
    signedIn: session.status === 'in',
    userId: session.userId,
    barnId: openTrackHold ? null : openTrackBarnId,
  })
  if (resetting) {
    return (
      <ResetPassword
        onFinished={() => {
          history.replaceState(null, '', `${location.origin}/#/today`)
          setResetting(false)
        }}
        onSignIn={(forgot) => {
          if (forgot) {
            try {
              sessionStorage.setItem('dyf-open-forgot', '1')
            } catch {
              /* The sign-in screen still opens. */
            }
          }
          void signOut().finally(() => {
            history.replaceState(null, '', `${location.origin}/#/signin`)
            setResetting(false)
          })
        }}
      />
    )
  }
  const special = parseHash(hash)
  const signedIn = session.status === 'in'
  const memberBarnId = snap?.settings.role === 'owner' ? null : readMemberBarn()
  const joined = isLimitedMember(snap?.settings.role) || Boolean(memberBarnId)
  const screen = entryScreen({
    route: special.name === 'sitter' ? 'sitter' : 'app',
    signedIn,
    onboarded: Boolean(snap?.settings.onboarded),
    barnId: snap?.settings.barnId ?? memberBarnId,
    role: snap?.settings.role === 'sitter' ? 'sitter' : snap?.settings.role === 'owner' ? 'owner' : joined ? 'helper' : null,
    memberBarnId,
    showInstall: joined && offerHomeScreenInstall({
      nativePlatform: runningInStoreApp(),
      standalone: runningStandalone(),
      choice: browserInstallChoice(),
    }),
    familyPassword,
    recoveryHold,
  })
  if (endedSitting) return <SittingEnded barn={endedSitting.barn} endedOn={endedSitting.endedOn} />
  if (screen === 'sitter' && special.name === 'sitter') return <SitterGate token={special.token} />
  if (error && !snap) {
    return (
      <main className="ob">
        <div className="ob-scroll">
          <Wordmark large />
          <p className="lede">{error}</p>
        </div>
        <div className="action-bar">
          <button type="button" className="btn-red" onClick={() => void reload()}>
            Try again
          </button>
        </div>
      </main>
    )
  }
  const switching = hideBarnWhileSwitching({
    sessionUserId: session.userId,
    localUserId: snap?.settings.userId ?? null,
  })
  const holdSetup = holdForBarnLink({
    signedIn,
    onboarded: Boolean(snap?.settings.onboarded),
    barnId: snap?.settings.barnId ?? memberBarnId,
    linkPending,
  })
  if (session.status === 'loading' || !snap || switching || holdSetup) {
    return (
      <main className="ob">
        <Wordmark large />
      </main>
    )
  }
  if (screen === 'welcome') return <Welcome />
  if (screen === 'password') {
    return <FamilyPassword userId={session.userId} onDone={() => setFamilyPassword(false)} />
  }
  if (screen === 'install') return <HelperInstall />
  if (screen === 'setup') return <Onboarding />
  return <Main />
}

function SitterGate({ token }: { token: string }) {
  const { paused } = useBarn()
  if (paused) return <PausedBarn owner={false} barnId={null} />
  return <SitterView token={token} />
}

function Main() {
  const auth = useAuthSession()
  const { snap, canWrite, paused, billingStatus, setAttended, features } = useBarn()
  const existingMember = Boolean(snap?.settings.barnId || snap?.settings.onboarded)
  const [route, setRoute] = useState<Route>(() => parseHash(hashOnAppOpen(location.hash, existingMember)))
  const [calendarDay, setCalendarDay] = useState<string | null>(null)
  const [sheet, setSheet] = useState<SheetState | null>(() => readSheet())
  const [gotFeed, setGotFeed] = useState<{ kind: LowFeedKind | null; taskId: string | null; date: string } | null>(null)
  const [offline, setOffline] = useState(() => !navigator.onLine)
  const memberRef = useRef(existingMember)
  memberRef.current = existingMember

  useEffect(() => {
    honorAppointmentTap()
    const landing = hashOnAppOpen(location.hash, existingMember, appointmentTapHeld())
    if (location.hash !== landing) {
      const next = new URL(location.href)
      next.hash = landing
      location.replace(`${next.pathname}${next.search}${next.hash}`)
    }
    const onHash = () => setRoute(parseHash(location.hash))
    const onPop = () => setSheet(readSheet())
    const on = () => setOffline(false)
    const off = () => setOffline(true)
    let hiddenAt: number | null = null
    let hiddenDuringEdit = false
    const editing = () =>
      keyboardIsOpen({
        activeTag: document.activeElement?.tagName ?? null,
        innerHeight: window.innerHeight,
        viewportHeight: window.visualViewport?.height ?? null,
      })
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        hiddenDuringEdit = editing()
        return
      }
      if (document.visibilityState !== 'visible' || hiddenAt == null) return
      const elapsed = Date.now() - hiddenAt
      const duringEdit = hiddenDuringEdit
      hiddenAt = null
      if (!shouldTreatAsReopen({ hiddenForMs: elapsed, hiddenDuringEdit: duringEdit, keyboardStillOpen: editing() })) return
      setGotFeed(null)
      if (readSheet()) {
        const state = { ...(history.state as object) }
        delete (state as { dyfSheet?: SheetState }).dyfSheet
        history.replaceState(state, '')
        setSheet(null)
      }
      honorAppointmentTap()
      const again = hashOnAppOpen(location.hash, memberRef.current, appointmentTapHeld())
      if (location.hash !== again) {
        const url = new URL(location.href)
        url.hash = again
        location.replace(`${url.pathname}${url.search}${url.hash}`)
      }
    }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('popstate', onPop)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  const owner = !isLimitedMember(snap?.settings.role)
  if (paused && snap) {
    if (owner && route.name === 'profile') {
      return (
        <div className="app">
          <Profile onSignIn={() => { location.hash = '#/signin' }} />
        </div>
      )
    }
    return (
      <PausedBarn
        owner={owner}
        barnId={snap.settings.barnId ?? null}
        onBilling={owner ? () => go('#/profile') : undefined}
        onSignedOut={() => {
          location.hash = ''
          setRoute({ name: 'today' })
        }}
      />
    )
  }

  function go(hash: string) {
    if (location.hash === hash) {
      setRoute(parseHash(hash))
      return
    }
    location.hash = hash
  }

  function openGotFeed(item?: OpenItem) {
    if (!canWrite) return
    setGotFeed({
      kind: item ? lowFeedKindFromTitle(item.task.title) : null,
      taskId: item?.task.id ?? null,
      date: item?.date ?? localDate(),
    })
  }

  function openDone(item: OpenItem) {
    if (lowFeedKindFromTitle(item.task.title)) {
      openGotFeed(item)
      return
    }
    if (!askWaterOff(item)) openSheet({ kind: 'done', item })
  }

  function openSheet(next: SheetState) {
    if (!canWrite && (next.kind === 'done' || next.kind === 'add')) return
    history.pushState({ dyfSheet: next }, '')
    setSheet(next)
  }

  function closeSheet() {
    if (readSheet()) history.back()
    else setSheet(null)
  }

  const tab =
    route.name === 'horses' || route.name === 'horse'
      ? 'horses'
      : route.name === 'calendar' || route.name === 'day'
        ? 'calendar'
        : route.name === 'projects' || route.name === 'project'
          ? 'projects'
        : route.name === 'profile'
          ? 'profile'
          : route.name === 'setup'
            ? 'setup'
            : 'today'

  return (
    <div className="app">
      <header className="topbar">
        <Wordmark />
        <FeedbackButton />
        <button type="button" className="bell" onClick={() => openSheet({ kind: 'bell' })} aria-label="Notices">
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3a6 6 0 0 0-6 6v3.2c0 .6-.3 1.2-.7 1.6L4 15.5V17h16v-1.5l-1.3-1.7c-.4-.4-.7-1-.7-1.6V9a6 6 0 0 0-6-6z" fill="#990A14" />
            <path d="M9 17a3 3 0 0 0 6 0" stroke="#990A14" strokeWidth="1.7" fill="none" />
          </svg>
          {snap ? <BellCount snap={snap} /> : null}
        </button>
      </header>
      {offline ? <p className="offline">Offline. Your barn is still here.</p> : null}
      {!canWrite && snap?.settings.barnId ? (
        <div className="billing-banner">
          <p>This barn is view only until billing is updated. You can still look through the history.</p>
          {isLimitedMember(snap.settings.role) ? (
            <p>The owner can update billing.</p>
          ) : checkoutReachable(new Date(), billingStatus) ? (
            <BillingButton barnId={snap.settings.barnId} label="Fix billing" />
          ) : null}
        </div>
      ) : null}
      {route.name === 'today' ? (
        <Today
          onDone={openDone}
          onGotFeed={openGotFeed}
          onEdit={(item) => openSheet({ kind: 'add', seed: { taskId: item.task.id, date: item.date } })}
          onUpcoming={() => openSheet({ kind: 'upcoming' })}
          onAdd={() => openSheet({ kind: 'add', seed: {} })}
          onEditEvent={(id) => openSheet({ kind: 'event-detail', eventId: id })}
          onLogRide={() => openSheet({ kind: 'ride' })}
        />
      ) : null}
      {route.name === 'horses' ? <Horses onOpen={(id) => go(`#/horses/${encodeURIComponent(id)}`)} /> : null}
      {route.name === 'horse' ? (
        <HorseDetail
          key={route.id}
          id={route.id}
          onBack={() => go('#/horses')}
          onLogRide={() => openSheet({ kind: 'ride', horseId: route.id })}
          onEditRide={(rideId) => openSheet({ kind: 'ride', rideId })}
        />
      ) : null}
      {route.name === 'calendar' ? (
        <CalendarScreen
          selected={calendarDay}
          onOpenDay={(date) => {
            setCalendarDay(date)
            go(`#/calendar/${date}`)
          }}
          onOpenTask={openDone}
          onOpenEvent={(id) => openSheet({ kind: 'event-detail', eventId: id })}
          onOpenRide={(rideId, date) => openSheet({ kind: 'ride', rideId, date })}
          onAdd={() => openSheet({ kind: 'add', seed: { date: taskStartDate(calendarDay, localDate()) } })}
        />
      ) : null}
      {route.name === 'day' ? (
        <DayDetail
          date={route.date}
          onBack={() => go('#/calendar')}
          onDone={openDone}
          onAdd={() => openSheet({ kind: 'add', seed: { date: route.date } })}
          onEditEvent={(id) => openSheet({ kind: 'event-detail', eventId: id })}
          onEditTask={(item) => openSheet({ kind: 'add', seed: { taskId: item.task.id, date: item.date } })}
          onEditRide={(rideId) => openSheet({ kind: 'ride', rideId, date: route.date })}
        />
      ) : null}
      {features.projects && route.name === 'projects' ? <Projects onOpen={(id) => go(`#/projects/${encodeURIComponent(id)}`)} onNew={() => go('#/projects/new')} /> : null}
      {features.projects && route.name === 'project' && route.mode === 'view' ? (
        <ProjectDetail key={route.id} id={route.id} onBack={() => go('#/projects')} onEdit={() => go(`#/projects/${encodeURIComponent(route.id)}/edit`)} />
      ) : null}
      {features.projects && route.name === 'project' && route.mode !== 'view' ? (
        <ProjectForm
          key={route.id || 'new'}
          id={route.mode === 'edit' ? route.id : undefined}
          onBack={() => go(route.mode === 'edit' ? `#/projects/${encodeURIComponent(route.id)}` : '#/projects')}
          onSaved={(savedId) => go(route.mode === 'edit' ? `#/projects/${encodeURIComponent(savedId)}` : '#/projects')}
        />
      ) : null}
      {route.name === 'profile' ? <Profile onSignIn={() => { location.hash = '#/signin' }} /> : null}
      {route.name === 'setup' ? <BarnSetup onBack={() => go('#/today')} /> : null}

      <HomeScreenPopup signedIn={auth.status === 'in'} />
      <WelcomeNotePopup />
      {createPortal(
        <nav className={tabsClass(canEditAnimalCare(snap?.settings.role, snap?.settings.coOwner), features.projects)} aria-label="Sections">
          <Tab label="Today" on={tab === 'today'} onClick={() => go('#/today')} icon="today" />
          <Tab label="Horses" on={tab === 'horses'} onClick={() => go('#/horses')} icon="horses" />
          <Tab label="Calendar" on={tab === 'calendar'} onClick={() => go('#/calendar')} icon="calendar" />
          {features.projects ? <Tab label="Projects" on={tab === 'projects'} onClick={() => go('#/projects')} icon="projects" /> : null}
          {canEditAnimalCare(snap?.settings.role, snap?.settings.coOwner) ? (
            <Tab label="Setup" on={tab === 'setup'} onClick={() => go('#/setup')} icon="setup" />
          ) : null}
          <Tab label="Profile" on={tab === 'profile'} onClick={() => go('#/profile')} icon="profile" />
        </nav>,
        document.body,
      )}

      {sheet?.kind === 'event-detail' ? (
        <EventDetail
          event={snap?.events.find((item) => item.id === sheet.eventId && !item.deletedAt) ?? {
            id: sheet.eventId,
            title: 'Appointment',
            type: 'other',
            date: localDate(),
            time: null,
            horseIds: [],
            notes: '',
            attended: false,
            createdAt: '',
            updatedAt: '',
            deletedAt: null,
            syncStatus: 'local',
            deviceId: '',
          }}
          horses={snap?.horses ?? []}
          onBack={closeSheet}
          onEdit={() => openSheet({ kind: 'add', seed: { eventId: sheet.eventId } })}
          onAttended={(attended) => {
            void setAttended(sheet.eventId, attended)
          }}
        />
      ) : null}
      {sheet?.kind === 'done' ? (
        <DoneSheet
          item={sheet.item}
          onClose={closeSheet}
          onEdit={
            canEditAssign(snap?.settings.role, snap?.settings.coOwner) && sheet.item.date >= localDate()
              ? () => openSheet({ kind: 'add', seed: { taskId: sheet.item.task.id, date: sheet.item.date } })
              : undefined
          }
        />
      ) : null}
      {sheet?.kind === 'upcoming' ? (
        <UpcomingSheet
          onClose={closeSheet}
          onAdd={() => openSheet({ kind: 'add', seed: {} })}
          onOpenTask={(item) => openSheet({ kind: 'done', item })}
          onEditTask={(item) => openSheet({ kind: 'add', seed: { taskId: item.task.id, date: item.date } })}
          onEditEvent={(eventId) => openSheet({ kind: 'event-detail', eventId })}
        />
      ) : null}
      {sheet?.kind === 'add' ? <AddSheet seed={sheet.seed} onClose={closeSheet} /> : null}
      {sheet?.kind === 'ride' ? (
        <RideSheet horseId={sheet.horseId} rideId={sheet.rideId} date={sheet.date} onClose={closeSheet} />
      ) : null}
      <WaterWatch />
      {sheet?.kind === 'bell' && snap ? <Notices snap={snap} onClose={closeSheet} onDone={openDone} /> : null}
      {gotFeed ? (
        <GotFeed kind={gotFeed.kind} taskId={gotFeed.taskId} date={gotFeed.date} onClose={() => setGotFeed(null)} />
      ) : null}
      <UndoToast />
    </div>
  )
}

function UndoToast() {
  const [toast, setToast] = useState<{ message: string; undo?: () => void } | null>(null)
  useEffect(() => {
    let timer = 0
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<{ message: string; undo?: () => void; ms?: number }>).detail
      if (!detail?.message) return
      setToast(detail)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setToast(null), detail.ms ?? 5000)
    }
    window.addEventListener('dyf-toast', onToast)
    return () => {
      window.removeEventListener('dyf-toast', onToast)
      window.clearTimeout(timer)
    }
  }, [])
  if (!toast) return null
  return (
    <div className="undo-toast" role="status" aria-live="polite">
      <span>{toast.message}</span>
      <button
        type="button"
        onClick={() => {
          toast.undo?.()
          setToast(null)
        }}
      >
        {toast.undo ? 'Undo' : 'Dismiss'}
      </button>
    </div>
  )
}

function BellCount({ snap }: { snap: Snapshot }) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let stop = false
    const run = () => {
      void listNotices().then((rows) => {
        if (stop) return
        const now = new Date()
        const lists = buildToday(snap, now)
        setCount(
          visibleNoticeCount({
            notices: rows,
            overdue: lists.overdue.map((item) => ({
              id: openNoticeId(item.task.id, item.date),
              dueAt: item.at,
            })),
            dismissed: loadDismissedNotices(),
            now,
            openKeys: openChoreKeys(lists),
          }),
        )
      })
    }
    run()
    window.addEventListener('dyf-notice-dismiss', run)
    return () => {
      stop = true
      window.removeEventListener('dyf-notice-dismiss', run)
    }
  }, [snap])
  if (count === 0) return null
  return <span className="badge">{count}</span>
}

function Notices({
  snap,
  onClose,
  onDone,
}: {
  snap: Snapshot
  onClose: () => void
  onDone: (item: OpenItem) => void
}) {
  const session = useAuthSession()
  const now = new Date()
  const today = localDate(now)
  const lists = buildToday(snap, now)
  const display = profileDisplayName({
    peopleName: snap.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
    settingsName: snap.settings.ownerName,
    username: session.username,
  })
  const [notes, setNotes] = useState<{ id: string; body: string; createdAt: string; taskId: string | null; kind: string }[]>([])
  const [dismissed, setDismissed] = useState<Set<string>>(() => loadDismissedNotices())
  useEffect(() => {
    const refresh = () => setDismissed(loadDismissedNotices())
    window.addEventListener('dyf-notice-dismiss', refresh)
    return () => window.removeEventListener('dyf-notice-dismiss', refresh)
  }, [])
  useEffect(() => {
    void listNotices().then((rows) =>
      setNotes(rows.map((row) => ({ id: row.id, body: row.body, createdAt: row.createdAt, taskId: row.taskId, kind: row.kind }))),
    )
  }, [snap])
  const sheetRows = noticeSheetRows({
    notices: notes,
    overdue: lists.overdue.map((item) => ({
      ...item,
      id: openNoticeId(item.task.id, item.date),
      dueAt: item.at,
    })),
    dismissed,
    now,
    openKeys: openChoreKeys(lists),
  })
  const shown = sheetRows.notes
  const openRows = sheetRows.open
  return (
    <Sheet title="Notices" onClose={onClose}>
      <p className="sheet-sub">WHO FED?? and Still open leave this list on their own once the chore is checked off. A phone notice is separate, and it can arrive with the app closed.</p>
      {shown.length + openRows.length === 0 ? <p className="hint notice-clear">Nothing needs attention.</p> : null}
      <div className="stack">
        {shown.map((note) => (
          <div key={note.id} className="notice-row">
            <p className="card">{replaceOwnerUsername(displayNotice(note, today), display, session.username)}</p>
            {(() => {
              const shot = snap.completions.find(
                (item) => item.taskId === note.taskId && !item.deletedAt && (item.photoDataUrl || item.photoPath) && item.note && note.body.includes(item.note),
              )
              return shot ? <NotePhoto photoPath={shot.photoPath} photoDataUrl={shot.photoDataUrl} /> : null
            })()}
            <button type="button" className="btn-quiet" aria-label="Dismiss" onClick={() => dismissNotice(note.id)}>
              Dismiss
            </button>
          </div>
        ))}
        {openRows.map((item) => (
          <div key={`${item.task.id}:${item.date}`} className="notice-row">
            <button type="button" className="up-row" onClick={() => onDone(item)}>
              <span>
                <strong>{item.task.title}</strong>
                <small>Still open · {dayWord(item.date, today)}</small>
                {roundBaleTail(item.task) ? <small className="round-bale-answers">{roundBaleTail(item.task).slice(2, -1)}</small> : null}
              </span>
            </button>
            <button
              type="button"
              className="btn-quiet"
              aria-label={`Dismiss ${item.task.title}`}
              onClick={() => dismissNotice(openNoticeId(item.task.id, item.date))}
            >
              Dismiss
            </button>
          </div>
        ))}
      </div>
    </Sheet>
  )
}

function Tab({
  label,
  on,
  onClick,
  icon,
}: {
  label: string
  on: boolean
  onClick: () => void
  icon: 'today' | 'horses' | 'calendar' | 'profile' | 'setup' | 'projects'
}) {
  return (
    <button type="button" className={on ? 'tab on' : 'tab'} aria-current={on ? 'page' : undefined} onClick={onClick}>
      <TabIcon name={icon} />
      {label}
    </button>
  )
}

function tabsClass(setup: boolean, projects: boolean): string {
  const count = 4 + (setup ? 1 : 0) + (projects ? 1 : 0)
  return count === 4 ? 'tabs' : `tabs tabs-${count}`
}

function TabIcon({ name }: { name: 'today' | 'horses' | 'calendar' | 'profile' | 'setup' | 'projects' }) {
  if (name === 'projects') {
    return (
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <rect x="7" y="6" width="18" height="21" rx="3" fill="none" stroke="currentColor" strokeWidth="2.4" />
        <path d="M12 6V4.5h8V6M12 14l2 2 4-4M12 21h8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }
  if (name === 'horses') return <span className="tab-horse" aria-hidden="true" />
  if (name === 'today') {
    return (
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="6" fill="none" stroke="currentColor" strokeWidth="2.4" />
        <path d="M16 6v3M16 23v3M6 16h3M23 16h3" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    )
  }
  if (name === 'setup') {
    return (
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <path d="M6 22V12l10-6 10 6v10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M13 22v-6h6v6" fill="none" stroke="currentColor" strokeWidth="2.4" />
      </svg>
    )
  }
  if (name === 'calendar') {
    return (
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <rect x="6" y="8" width="20" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="2.4" />
        <path d="M6 13h20M12 6v4M20 6v4" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <path d="M8 25c1.5-4 4.2-6 8-6s6.5 2 8 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}
