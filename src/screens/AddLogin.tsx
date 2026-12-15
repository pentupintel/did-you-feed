import { useState } from 'react'
import { saveFamilyLogin } from '../data/familyLogin'
import { usernameLoginError } from '../domain/familyLogin'
import { LOGIN_EMAIL_SUBJECT, loginShareMessage, mailtoHref, smsLoginHref } from '../domain/share'
import { BackButton, Sheet } from '../ui/chrome'
import { plainTextField } from '../ui/plainField'

type Kind = 'helper' | 'sitter'

/** The one way to add a person. The owner picks a username and password and tells them. */
export function AddLogin({ barnId, onAdded }: { barnId: string; onAdded?: () => void }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<Kind>('helper')
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [endsOn, setEndsOn] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<{ name: string; username: string; password: string } | null>(null)
  const [copied, setCopied] = useState(false)

  function close() {
    setOpen(false)
    setMessage('')
    setMade(null)
    setCopied(false)
  }

  async function copyMessage(text: string) {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const area = document.createElement('textarea')
      area.value = text
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      area.remove()
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  async function add() {
    if (busy) return
    const problem = usernameLoginError({ name, username, password })
    if (problem) {
      setMessage(problem)
      return
    }
    if (kind === 'sitter' && endsOn && !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) {
      setMessage('Pick a date, or leave it empty.')
      return
    }
    setBusy(true)
    setMessage('')
    const result = await saveFamilyLogin({
      action: 'create',
      barnId,
      name: name.trim(),
      login: username.trim(),
      password,
      ...(kind === 'sitter' ? { kind: 'sitter' as const, endsOn: endsOn || null } : {}),
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setMade({ name: name.trim(), username: username.trim().toLowerCase(), password })
    setName('')
    setUsername('')
    setPassword('')
    setShowPassword(false)
    setEndsOn('')
    onAdded?.()
  }

  return (
    <article className="clay pad add-login">
      <h3 className="block-label">Add someone</h3>
      {!open ? (
        <>
          <div className="add-steps">
            <h4>How to add a helper</h4>
            <ol>
              <li>Tap Create login and pick a username and password.</li>
              <li>Tap Text it or Email it to send it to them.</li>
              <li>They open the link, sign in, and land on Today.</li>
            </ol>
          </div>
          <button type="button" className="btn-red" onClick={() => setOpen(true)}>
            Create login
          </button>
        </>
      ) : (
        <div className="stack">
          <BackButton label="Back" onClick={close} />
          <div className="access-toggle" role="group" aria-label="What they can do">
            <button type="button" className={kind === 'helper' ? 'on' : undefined} onClick={() => setKind('helper')}>Helper</button>
            <button type="button" className={kind === 'sitter' ? 'on' : undefined} onClick={() => setKind('sitter')}>Sitter</button>
          </div>
          <p className="hint">
            {kind === 'helper'
              ? 'A helper checks off chores and sees Today every day.'
              : 'A sitter gets the same Today list. Their access can end on a date you pick.'}
          </p>
          <label className="field-wrap">
            <span>Name</span>
            <input className="field" {...plainTextField} name="login-name" value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="field-wrap">
            <span>Username</span>
            <input
              className="field"
              value={username}
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="keegan"
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
          <p className="hint">Each username is for one person. No two logins can share it.</p>
          <label className="field-wrap">
            <span>Password</span>
            <input
              className="field"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <button type="button" className="btn-quiet" onClick={() => setShowPassword((shown) => !shown)}>
            {showPassword ? 'Hide password' : 'Show password'}
          </button>
          {kind === 'sitter' ? (
            <label className="field-wrap">
              <span>End date (optional)</span>
              <input className="field" type="date" value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
            </label>
          ) : null}
          {message ? <p className="hint warn">{message}</p> : null}
          <button type="button" className="btn-red" disabled={busy} onClick={() => void add()}>
            {busy ? 'Adding…' : 'Create login'}
          </button>
        </div>
      )}
      {made ? <LoginCreated made={made} copied={copied} onCopy={(text) => void copyMessage(text)} onClose={close} onAnother={() => { setMade(null); setCopied(false) }} /> : null}
    </article>
  )
}

function LoginCreated({
  made,
  copied,
  onCopy,
  onClose,
  onAnother,
}: {
  made: { name: string; username: string; password: string }
  copied: boolean
  onCopy: (text: string) => void
  onClose: () => void
  onAnother: () => void
}) {
  const text = loginShareMessage(made)
  return (
    <Sheet title="Login created" onClose={onClose}>
      <p className="sheet-sub">{made.name} can sign in now. Send them this.</p>
      <div className="clay pad login-made">
        <p className="hint">Username</p>
        <p><strong>{made.username}</strong></p>
        <p className="hint">Password</p>
        <p><strong>{made.password}</strong></p>
        <p className="hint">This is the only time the password shows here.</p>
      </div>
      <div className="share-grid">
        <button type="button" className="btn-red span-2" onClick={() => { window.location.href = smsLoginHref(text) }}>
          Text it
        </button>
        <button type="button" className="btn-clay" onClick={() => { window.location.href = mailtoHref(LOGIN_EMAIL_SUBJECT, text) }}>
          Email it
        </button>
        <button type="button" className="btn-clay" onClick={() => onCopy(text)}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p className="hint">They can change their password and add an email in Profile. With an email they can reset a forgotten password themselves. Without one, reset it for them from Access.</p>
      <button type="button" className="btn-quiet" onClick={onAnother}>Create another login</button>
    </Sheet>
  )
}
