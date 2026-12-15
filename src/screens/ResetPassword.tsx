import { useEffect, useState } from 'react'
import { familyPasswordOk } from '../domain/familyLogin'
import { isPasswordResetPath, readRecoveryArrival, type RecoveryArrival } from '../domain/passwordReset'
import { supabase } from '../data/supabase'
import { BackButton, Wordmark } from '../ui/chrome'

const opens = new Map<string, Promise<{ ok: true } | { ok: false; message: string }>>()

function arrivalKey(arrival: RecoveryArrival): string {
  if (arrival.kind === 'code') return `code:${arrival.code}`
  if (arrival.kind === 'otp') return `otp:${arrival.tokenHash}`
  if (arrival.kind === 'error') return `error:${arrival.message}`
  return 'missing'
}

async function settle(arrival: RecoveryArrival): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!supabase) return { ok: false, message: "Sign-in isn't available right now." }
  if (arrival.kind === 'error') return { ok: false, message: arrival.message }
  if (arrival.kind === 'missing') {
    const { data } = await supabase.auth.getSession()
    if (data.session) return { ok: true }
    return { ok: false, message: "That reset link doesn't work. Send a new one." }
  }
  if (arrival.kind === 'code') {
    const { error } = await supabase.auth.exchangeCodeForSession(arrival.code)
    if (error) return { ok: false, message: "That reset link doesn't work. Send a new one." }
    return { ok: true }
  }
  const { error } = await supabase.auth.verifyOtp({ token_hash: arrival.tokenHash, type: 'recovery' })
  if (error) return { ok: false, message: "That reset link doesn't work. Send a new one." }
  return { ok: true }
}

function openOnce(arrival: RecoveryArrival): Promise<{ ok: true } | { ok: false; message: string }> {
  const key = arrivalKey(arrival)
  const existing = opens.get(key)
  if (existing) return existing
  const pending = settle(arrival)
  opens.set(key, pending)
  return pending
}

export function ResetPassword({ onFinished, onSignIn }: { onFinished: () => void; onSignIn: (forgot: boolean) => void }) {
  const [phase, setPhase] = useState<'checking' | 'form' | 'error' | 'done'>('checking')
  const [message, setMessage] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const arrival = readRecoveryArrival({ search: location.search, hash: location.hash })
    let live = true
    void openOnce(arrival).then((result) => {
      if (!live) return
      if (!result.ok) {
        setPhase('error')
        setMessage(result.message)
        return
      }
      if (isPasswordResetPath(location.pathname)) {
        history.replaceState(history.state, '', `${location.origin}/reset-password`)
      }
      setPhase('form')
    })
    return () => {
      live = false
    }
  }, [])

  async function save() {
    if (!familyPasswordOk(password)) {
      setMessage('Use at least 8 characters.')
      return
    }
    if (password !== confirm) {
      setMessage("Those passwords don't match.")
      return
    }
    if (!supabase) {
      setMessage("Sign-in isn't available right now.")
      return
    }
    setBusy(true)
    setMessage('')
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) {
      setMessage('Could not update the password.')
      return
    }
    setPhase('done')
    setMessage('Password updated.')
    window.setTimeout(() => onFinished(), 700)
  }

  return (
    <main className="ob">
      <form
        className="ob-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (busy || phase !== 'form') return
          void save()
        }}
      >
        <div className="ob-scroll">
          <BackButton label="Sign in" onClick={() => onSignIn(false)} />
          <Wordmark large />
          <h1>New password</h1>
          {phase === 'checking' ? <p className="hint">Checking that link…</p> : null}
          {phase === 'form' || phase === 'done' ? (
            <>
              <label className="field-wrap">
                <span>New password</span>
                <input
                  className="field"
                  type={show ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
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
              </label>
              <p className="hint">At least 8 characters.</p>
              <button type="button" className="btn-quiet" onClick={() => setShow((value) => !value)}>
                {show ? 'Hide' : 'Show'}
              </button>
            </>
          ) : null}
          {message ? <p className={phase === 'error' ? 'hint warn' : 'hint'}>{message}</p> : null}
          {phase === 'form' ? (
            <button type="submit" className="btn-red signin-submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          ) : null}
          {phase === 'error' ? (
            <button type="button" className="btn-red" onClick={() => onSignIn(true)}>
              Send a new link
            </button>
          ) : null}
        </div>
      </form>
    </main>
  )
}
