import { useEffect, useRef, useState } from 'react'
import { listSitterLinks } from '../data/db'
import { listFamilyLogins, listSitterLogins, saveFamilyLogin } from '../data/familyLogin'
import { dropPushSubscription, listMembers, removeMember, revokeSitter, savePushSubscription, sendMemberPasswordReset, setMemberAccess } from '../data/remote'
import { showWebPushSetup } from '../native/shell'
import { runningInStoreApp } from '../native/runtime'
import { barnPeople, passwordResetRoute, type BarnPerson } from '../domain/accessPeople'
import { PUSH_OFF_NOTE, pushToggleLabel } from '../domain/pushOff'
import { sitterUrl } from '../domain/share'
import { sitterRowRemoval } from '../domain/sitterForm'
import { canEditAnimalCare, canManageBarn } from '../domain/memberAccess'
import { accessChangeError } from '../domain/mealPlan'
import { familyPasswordOk } from '../domain/familyLogin'
import { memberDisplayName, visibleLoginLabel } from '../domain/ownerAccount'
import type { Settings } from '../domain/types'
import { SitterShare } from '../ui/share'
import { BackButton } from '../ui/chrome'
import { AddLogin } from './AddLogin'

export function AccessPanel({
  settings,
  ownerName = '',
  username = null,
  onChange,
}: {
  settings: Settings
  ownerName?: string
  username?: string | null
  onChange: () => void
}) {
  const [members, setMembers] = useState<Awaited<ReturnType<typeof listMembers>>>([])
  const [logins, setLogins] = useState<Awaited<ReturnType<typeof listFamilyLogins>>>([])
  const [sitterLogins, setSitterLogins] = useState<Awaited<ReturnType<typeof listSitterLogins>>>([])
  const [links, setLinks] = useState<Awaited<ReturnType<typeof listSitterLinks>>>([])
  const [toast, setToast] = useState('')
  const toastTimer = useRef<number | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [picked, setPicked] = useState('')

  function flash(text: string) {
    setToast(text)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 2200)
  }
  const owner = canEditAnimalCare(settings.role, settings.coOwner)
  const primary = canManageBarn(settings.role)

  async function refresh() {
    setMembers(await listMembers())
    setLinks(await listSitterLinks())
    if (settings.barnId) {
      setLogins(await listFamilyLogins(settings.barnId))
      setSitterLogins(await listSitterLogins(settings.barnId))
    }
  }

  useEffect(() => {
    void refresh()
  }, [])

  const openLinks = links.filter((link) => !link.revokedAt && new Date(link.expiresAt).getTime() > Date.now())
  const people = barnPeople({
    members: members.map((member) => ({ ...member, userId: member.user_id })),
    logins,
    sitters: sitterLogins,
  }).map((person) => ({
    ...person,
    name: memberDisplayName({
      memberName: person.name,
      role: person.role === 'Owner' ? 'owner' : person.role === 'Sitter' ? 'sitter' : 'helper',
      peopleName: ownerName,
      settingsName: ownerName,
      username,
    }),
  }))
  const chosen = people.find((person) => person.key === picked) ?? null

  if (!owner) {
    return <p className="hint">You can add and edit chores, animals, and the calendar. The owner manages access.</p>
  }

  return (
    <section>
      {primary ? (
        settings.barnId ? (
          <AddLogin barnId={settings.barnId} onAdded={() => { void refresh(); onChange() }} />
        ) : (
          <article className="clay pad">
            <h3 className="block-label">Add someone</h3>
            <p className="hint">The barn is still connecting.</p>
          </article>
        )
      ) : null}
      <h2 className="section-label">Access</h2>
      <p className="hint">Remove someone and they lose access right away.</p>
      {toast ? <p className="toast">{toast}</p> : null}

      <label className="field-wrap">
        <span>In this barn</span>
        <span className="person-picker">
          <select
            className="field"
            aria-label="In this barn"
            value={people.some((person) => person.key === picked) ? picked : ''}
            onChange={(event) => setPicked(event.target.value)}
          >
            <option value="">Choose a person</option>
            {people.map((person) => (
              <option key={person.key} value={person.key}>{person.name}, {person.role}</option>
            ))}
          </select>
        </span>
      </label>
      {chosen ? (
        <PersonPanel
          key={chosen.key}
          person={chosen}
          primary={primary}
          barnId={settings.barnId ?? null}
          onDone={(message) => {
            flash(message)
            void refresh()
            onChange()
          }}
          onRemoved={() => setPicked('')}
          onError={flash}
        />
      ) : null}
      {primary ? null : <p className="hint">The barn owner changes who can sign in. You can still edit care.</p>}
      {primary ? (
      <>
      {openLinks.length === 0 ? null : (
      <>
      <h3 className="block-label">Sitter links</h3>
      <p className="hint">Older links stay open until their own end date. New sitters use a login.</p>
      <div className="stack">
        {openLinks.map((link) => (
          <SitterLinkCard
            key={link.id}
            link={link}
            confirming={confirm === link.id}
            onConfirm={setConfirm}
            onDone={(message) => {
              flash(message)
              setConfirm(null)
              void refresh()
            }}
          />
        ))}
      </div>
      </>
      )}
      </>
      ) : null}
    </section>
  )
}

function PersonPanel({
  person,
  primary,
  barnId,
  onDone,
  onRemoved,
  onError,
}: {
  person: BarnPerson
  primary: boolean
  barnId: string | null
  onDone: (message: string) => void
  onRemoved: () => void
  onError: (message: string) => void
}) {
  const [reset, setReset] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [endsOn, setEndsOn] = useState(person.endsOn ?? '')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const loginLabel = visibleLoginLabel(person)

  async function savePassword() {
    if (!familyPasswordOk(password)) {
      onError('Use at least 8 characters.')
      return
    }
    if (password !== confirmPassword) {
      onError("Those passwords don't match.")
      return
    }
    const route = passwordResetRoute(person)
    if (!barnId || route === 'none') {
      onError('Could not change that password.')
      return
    }
    setBusy(true)
    const result = route === 'member'
      ? await sendMemberPasswordReset(barnId, person.memberId ?? '', password)
      : await saveFamilyLogin({ action: 'reset', barnId, id: person.loginId ?? '', password })
    setBusy(false)
    if (!result.ok) {
      onError(result.message)
      return
    }
    setReset(false)
    setPassword('')
    setConfirmPassword('')
    setShowPassword(false)
    onDone('Password changed. Share it with them privately.')
  }

  async function setCoOwner(coOwner: boolean) {
    if (!person.memberId || busy) return
    setBusy(true)
    const result = await setMemberAccess({
      memberId: person.memberId,
      role: 'helper',
      endsAt: null,
      coOwner,
    })
    setBusy(false)
    if (!result.ok) onError(result.message)
    else onDone('Access saved.')
  }

  async function saveEnd(next: string) {
    const error = accessChangeError({ isPrimaryOwner: false, role: 'sitter', endsOn: next })
    if (error) {
      onError(error)
      return
    }
    setBusy(true)
    if (person.loginId && barnId) {
      const result = await saveFamilyLogin({ action: 'ends', barnId, id: person.loginId, endsOn: next || null })
      setBusy(false)
      if (!result.ok) onError(result.message)
      else onDone('Access saved.')
      return
    }
    if (!person.memberId) {
      setBusy(false)
      return
    }
    const result = await setMemberAccess({
      memberId: person.memberId,
      role: 'sitter',
      endsAt: next ? new Date(`${next}T23:59:00`).toISOString() : null,
      coOwner: false,
    })
    setBusy(false)
    if (!result.ok) onError(result.message)
    else onDone('Access saved.')
  }

  async function remove() {
    setBusy(true)
    if (person.loginId && barnId) {
      const result = await saveFamilyLogin({ action: 'remove', barnId, id: person.loginId })
      setBusy(false)
      if (!result.ok) onError(result.message)
      else {
        onRemoved()
        onDone(`${person.name} is removed.`)
      }
      return
    }
    if (!person.memberId) {
      setBusy(false)
      return
    }
    const result = await removeMember(person.memberId)
    setBusy(false)
    if (!result.ok) onError(result.message)
    else {
      onRemoved()
      onDone(`${person.name} is removed.`)
    }
  }

  return (
    <article className="access-person clay">
      <div className="access-person-body">
          {person.role === 'Owner' ? (
            <p className="hint">This is the barn owner. Billing and who can sign in stay with this person.</p>
          ) : null}
          {primary && person.memberId && person.role !== 'Owner' && person.role !== 'Sitter' ? (
            <div className="access-toggle" role="group" aria-label={`Access for ${person.name}`}>
              <button type="button" className={person.role === 'Helper' ? 'on' : undefined} disabled={busy} onClick={() => void setCoOwner(false)}>Helper</button>
              <button type="button" className={person.role === 'Co-owner' ? 'on' : undefined} disabled={busy} onClick={() => void setCoOwner(true)}>Co-owner</button>
            </div>
          ) : null}
          {person.role === 'Co-owner' ? <p className="hint">A co-owner can edit care. They cannot cancel billing.</p> : null}
          {loginLabel ? <p className="hint">Login · {loginLabel}</p> : null}
          {primary && person.role === 'Owner' ? (
            <button type="button" className="btn-quiet" onClick={() => { location.hash = '#/profile' }}>
              Reset password
            </button>
          ) : null}
          {primary && person.role !== 'Owner' && reset ? (
            <div className="stack">
              <BackButton
                label="Back"
                onClick={() => {
                  setReset(false)
                  setPassword('')
                  setConfirmPassword('')
                  setShowPassword(false)
                }}
              />
              <label className="field-wrap">
                <span>New password</span>
                <input
                  className="field"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  aria-label={`New password for ${person.name}`}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              <label className="field-wrap">
                <span>Confirm new password</span>
                <input
                  className="field"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  aria-label={`Confirm new password for ${person.name}`}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                />
              </label>
              <p className="hint">At least 8 characters.</p>
              <button type="button" className="btn-quiet" onClick={() => setShowPassword((shown) => !shown)}>
                {showPassword ? 'Hide' : 'Show'}
              </button>
              <button type="button" className="btn-clay" disabled={busy} onClick={() => void savePassword()}>
                Save
              </button>
            </div>
          ) : null}
          {primary && person.role !== 'Owner' && !reset ? (
            <button type="button" className="btn-quiet" onClick={() => setReset(true)}>Reset password</button>
          ) : null}
          {primary && person.role === 'Sitter' ? (
            <label className="field-wrap">
              <span>Access ends</span>
              <input className="field" type="date" aria-label={`End date for ${person.name}`} value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
              <button type="button" className="btn-clay" disabled={busy} onClick={() => void saveEnd(endsOn)}>Save end date</button>
              {person.endsOn ? (
                <button type="button" className="btn-quiet" disabled={busy} onClick={() => { setEndsOn(''); void saveEnd('') }}>Clear end date</button>
              ) : null}
            </label>
          ) : null}
          {primary && person.role !== 'Owner' && confirmRemove ? (
            <div className="stack">
              <p className="hint">Remove {person.name}? They lose access right away.</p>
              <button type="button" className="btn-red" disabled={busy} onClick={() => void remove()}>Remove</button>
              <BackButton label="Back" onClick={() => setConfirmRemove(false)} />
            </div>
          ) : null}
          {primary && person.role !== 'Owner' && !confirmRemove ? (
            <button type="button" className="btn-quiet" onClick={() => setConfirmRemove(true)}>Remove</button>
          ) : null}
      </div>
    </article>
  )
}

function SitterLinkCard({
  link,
  confirming,
  onConfirm,
  onDone,
}: {
  link: { id: string; name: string; token: string; expiresAt: string }
  confirming: boolean
  onConfirm: (id: string) => void
  onDone: (message: string) => void
}) {
  const removal = sitterRowRemoval(link)
  return (
    <article className="clay pad">
      <h3 className="block-label">{link.name}</h3>
      <p className="hint">Until {new Date(link.expiresAt).toLocaleDateString()}. No account needed.</p>
      <SitterShare link={sitterUrl(location.origin, link.token)} name={link.name} />
      <div className="done-row">
        <span>
          <small>On the list</small>
        </span>
        <button
          type="button"
          className="btn-quiet"
          onClick={() => {
            if (!confirming) {
              onConfirm(removal.id)
              return
            }
            void revokeSitter(removal.id).then((result) => {
              onDone(result.ok ? removal.message : result.message)
            })
          }}
        >
          {confirming ? 'Tap again to remove' : 'Remove'}
        </button>
      </div>
    </article>
  )
}

export function PushPanel() {
  // TODO: native push (APNs on iPhone, FCM on Android). Ask with the system
  // permission dialog and save a device token. Web push does not work in the
  // store app: do not touch Notification, serviceWorker, or PushManager here.
  if (!showWebPushSetup(runningInStoreApp())) return <NativePushLater />
  return <WebPushPanel />
}

function NativePushLater() {
  return (
    <section>
      <h2 className="section-label">Notices on this phone</h2>
      <p className="status-chip">In the app</p>
      <p className="hint">
        Done notices and WHO FED?? already show in the app. Lock-screen alerts are not turned on in this version yet.
      </p>
    </section>
  )
}

function WebPushPanel() {
  const [standalone, setStandalone] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [enabled, setEnabled] = useState(false)
  const pushReady = Boolean(import.meta.env.VITE_VAPID_PUBLIC_KEY)
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

  useEffect(() => {
    const display = window.matchMedia('(display-mode: standalone)').matches
    const installed = display || ('standalone' in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone))
    setStandalone(installed)
    // Android Chrome can hold a working subscription in a normal tab, so only iPhone needs the installed app.
    if (!pushReady || (ios && !installed) || !('serviceWorker' in navigator)) return
    void navigator.serviceWorker.ready.then(async (registration) => {
      const existing = await registration.pushManager.getSubscription()
      if (existing && Notification.permission === 'granted') {
        setEnabled(true)
        setNote('This phone will get a notice when someone else marks a chore done.')
      }
    })
  }, [])

  async function turnOff() {
    if (!('serviceWorker' in navigator)) {
      setNote('This browser cannot show phone notices yet.')
      return
    }
    setBusy(true)
    try {
      const registration = await navigator.serviceWorker.ready
      const existing = await registration.pushManager.getSubscription()
      if (!existing) {
        setEnabled(false)
        setNote(PUSH_OFF_NOTE)
        setBusy(false)
        return
      }
      const dropped = await dropPushSubscription(existing.endpoint)
      if (!dropped.ok) {
        setNote(dropped.message)
        setBusy(false)
        return
      }
      const gone = await existing.unsubscribe()
      if (!gone) {
        await savePushSubscription(existing)
        setNote("Couldn't turn off notifications. Try again.")
        setBusy(false)
        return
      }
      setEnabled(false)
      setNote(PUSH_OFF_NOTE)
    } catch {
      setNote("Couldn't turn off notifications. Try again.")
    }
    setBusy(false)
  }

  async function allow() {
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      setNote('This browser cannot show phone notices yet.')
      return
    }
    const key = import.meta.env.VITE_VAPID_PUBLIC_KEY
    if (!key) return
    setBusy(true)
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') {
      setNote('Notices stay off until you allow them. On an iPhone, that permission only sticks in the Home Screen app.')
      setBusy(false)
      return
    }
    try {
      const registration = await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key) as BufferSource,
      })
      const saved = await savePushSubscription(subscription)
      if (saved.ok) setEnabled(true)
      setNote(saved.ok ? 'This phone will get a notice when someone else marks a chore done.' : saved.message)
    } catch {
      setNote('This phone could not turn on notices. Open the app from the Home Screen icon and try again.')
    }
    setBusy(false)
  }

  if (!pushReady) return null

  return (
    <section>
      <h2 className="section-label">Notices on this phone</h2>
      <p className="status-chip">{typeof Notification !== 'undefined' && Notification.permission === 'granted' && enabled ? 'Notices on' : !standalone && ios ? 'Not installed' : 'Notices off'}</p>
      <p className="hint">
        Done notices and WHO FED?? already show in the app. A phone notice is separate, and it can arrive with the app closed.
      </p>
      {pushReady && ios && !standalone ? (
        <div className="hint">
          <p>On an iPhone, notices only work in the installed app, not in the Safari tab.</p>
          <ol>
            <li>Tap Share in Safari.</li>
            <li>Tap Add to Home Screen.</li>
            <li>Open Did You Feed? from the icon, then tap Turn on notifications.</li>
          </ol>
        </div>
      ) : null}
      {pushReady && (!ios || standalone) ? (
        <button type="button" className="btn-red" disabled={busy} onClick={() => void (enabled ? turnOff() : allow())}>
          {pushToggleLabel(enabled)}
        </button>
      ) : null}
      {enabled ? (
        <button
          type="button"
          className="btn-quiet"
          onClick={() => {
            if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
              setNote('Turn notices on before sending a test.')
              return
            }
            // Android Chrome does not allow new Notification(). Go through the service worker, as real pushes do.
            void navigator.serviceWorker.ready
              .then((registration) =>
                registration.showNotification('Did You Feed?', {
                  body: 'This is a test notice on this phone.',
                  icon: '/icons/icon-192.png',
                  tag: 'dyf-test',
                }),
              )
              .then(() => setNote('Sent a test notice on this phone.'))
              .catch(() => setNote("This phone wouldn't show the test notice. Check Android notification settings for Chrome / Did You Feed?."))
          }}
        >
          Send me a test
        </button>
      ) : null}
      {note ? <p className="hint">{note}</p> : null}
    </section>
  )
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const normalized = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(normalized)
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}
