import { useEffect, useState } from 'react'
import { changeMyPassword, readRecoveryEmail, saveRecoveryEmail } from '../data/remote'
import { changePasswordProblem, recoveryEmailProblem } from '../domain/accountSecurity'
import { Sheet } from '../ui/chrome'

/** Same sheet for everyone who is signed in. Back is always on screen. */
export function ChangePasswordSheet({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [current, setCurrent] = useState('')
  const [askCurrent, setAskCurrent] = useState(false)
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [tried, setTried] = useState(false)
  const [message, setMessage] = useState('')
  const [done, setDone] = useState(false)

  const problem = changePasswordProblem({ password, confirm })
  const mismatch = confirm.length > 0 && password !== confirm ? "Those passwords don't match." : null
  const passwordHint =
    password.length > 0 && password.length < 8 ? 'Use at least 8 characters.' : tried && !password ? 'Use at least 8 characters.' : null

  async function save() {
    setTried(true)
    if (problem || busy) return
    if (askCurrent && !current) {
      setMessage('Type your current password.')
      return
    }
    setBusy(true)
    setMessage('')
    const result = await changeMyPassword({ password, ...(askCurrent ? { current } : {}) })
    setBusy(false)
    if (result.ok) {
      setDone(true)
      return
    }
    if (result.kind === 'reauth') setAskCurrent(true)
    setMessage(result.message)
  }

  return (
    <Sheet title="Change password" onClose={onClose}>
      {done ? (
        <div className="stack">
          <p className="hint">Your password is changed. Use it the next time you sign in.</p>
          <button type="button" className="btn-red" onClick={onClose}>Done</button>
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          {askCurrent ? (
            <label className="field-wrap">
              <span>Current password</span>
              <input
                className="field"
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(event) => setCurrent(event.target.value)}
              />
            </label>
          ) : null}
          <label className="field-wrap">
            <span>New password</span>
            <input
              className="field"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            {passwordHint ? <span className="hint warn">{passwordHint}</span> : null}
          </label>
          <label className="field-wrap">
            <span>Confirm new password</span>
            <input
              className="field"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />
            {mismatch ? <span className="hint warn">{mismatch}</span> : null}
          </label>
          <button type="button" className="btn-quiet" onClick={() => setShow((value) => !value)}>
            {show ? 'Hide password' : 'Show password'}
          </button>
          {message ? <p className="hint warn">{message}</p> : null}
          <button type="submit" className="btn-red" disabled={busy}>
            {busy ? 'Saving…' : 'Save password'}
          </button>
        </form>
      )}
    </Sheet>
  )
}

/** For accounts that sign in with a username. The sign-in name stays the same. */
export function AddEmailSheet({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const [saved, setSaved] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [done, setDone] = useState(false)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let live = true
    void readRecoveryEmail().then((value) => {
      if (!live) return
      setSaved(value)
      setLoaded(true)
    })
    return () => {
      live = false
    }
  }, [])

  async function save() {
    const problem = recoveryEmailProblem(email)
    if (problem) {
      setMessage(problem)
      return
    }
    setBusy(true)
    setMessage('')
    const result = await saveRecoveryEmail(email)
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setSaved(email.trim().toLowerCase())
    setDone(true)
    onSaved?.()
  }

  return (
    <Sheet title={saved ? 'Your email' : 'Add your email'} onClose={onClose}>
      {done ? (
        <div className="stack">
          <p className="hint">Saved. If you forget your password, use Forgot password on the sign-in page with your username. The reset link goes to this email.</p>
          <button type="button" className="btn-red" onClick={onClose}>Done</button>
        </div>
      ) : (
        <form
          className="stack"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (!busy) void save()
          }}
        >
          <p className="hint">
            Add an email so you can reset your own password. You still sign in with your username.
          </p>
          {loaded && saved ? <p className="hint">Email on file: <strong>{saved}</strong></p> : null}
          <label className="field-wrap">
            <span>{saved ? 'New email' : 'Email'}</span>
            <input
              className="field"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          {message ? <p className="hint warn">{message}</p> : null}
          <button type="submit" className="btn-red" disabled={busy}>
            {busy ? 'Saving…' : saved ? 'Save new email' : 'Save email'}
          </button>
        </form>
      )}
    </Sheet>
  )
}
