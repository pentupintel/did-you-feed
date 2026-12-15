import { useState } from 'react'
import { passwordProblem } from '../domain/ownerAccount'
import { recoverySupportMailto } from '../domain/recoveryCode'
import { mintRecoveryCode } from '../data/remote'
import { BackButton, Wordmark } from './chrome'

export function SaveRecoveryCode({
  code,
  purpose,
  onSaved,
  embedded = false,
}: {
  code: string
  purpose: 'signup' | 'reset' | 'profile'
  onSaved: () => void
  embedded?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const note =
    purpose === 'reset'
      ? 'Your password is changed. Save this new code. The old one no longer works. Write it down or take a screenshot. It is the only way to reset your password without an email.'
      : purpose === 'profile'
        ? 'This new code replaces the old one. Write it down or take a screenshot. It is the only way to reset your password without an email.'
        : 'Write this code down or take a screenshot. It is the only way to reset your password without an email.'
  const body = (
    <>
      <div className={embedded ? 'stack' : 'ob-scroll'}>
        {embedded ? null : <Wordmark large />}
        <h1>Save this code</h1>
        <p className="recovery-code">{code}</p>
        <button
          type="button"
          className="btn-clay"
          onClick={() => {
            void navigator.clipboard
              .writeText(code)
              .then(() => {
                setCopied(true)
                window.setTimeout(() => setCopied(false), 2000)
              })
              .catch(() => setCopied(false))
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
        <p className="hint">{note}</p>
      </div>
      {embedded ? (
        <button type="button" className="btn-red" onClick={onSaved}>
          I saved it
        </button>
      ) : (
        <div className="action-bar">
          <button type="button" className="btn-red" onClick={onSaved}>
            I saved it
          </button>
        </div>
      )}
    </>
  )
  if (embedded) return <section className="clay pad">{body}</section>
  return <main className="ob">{body}</main>
}

export function ForgotPasswordView({
  login,
  step,
  message,
  ok,
  busy,
  code,
  password,
  confirm,
  onLogin,
  onCode,
  onPassword,
  onConfirm,
  onContinue,
  onReset,
  onBack,
}: {
  login: string
  step: 'start' | 'code'
  message: string
  ok: boolean
  busy: boolean
  code: string
  password: string
  confirm: string
  onLogin: (value: string) => void
  onCode: (value: string) => void
  onPassword: (value: string) => void
  onConfirm: (value: string) => void
  onContinue: () => void
  onReset: () => void
  onBack: () => void
}) {
  const [tried, setTried] = useState(false)
  const loginMessage = tried && !login.trim() ? 'Enter the email or username on the account.' : null
  const codeMessage = step === 'code' && tried && !code.trim() ? 'Enter your recovery code.' : null
  const passwordMessage = step === 'code' ? passwordProblem(password, tried ? 'ask' : 'ignore') : null
  const confirmMessage =
    step === 'code' && (confirm.length > 0 || tried)
      ? !confirm
        ? tried
          ? 'Type the password again.'
          : null
        : password !== confirm
          ? "Those passwords don't match."
          : passwordProblem(confirm)
      : null
  return (
    <main className="ob">
      <form
        className="ob-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (busy) return
          setTried(true)
          if (step === 'code') {
            if (!code.trim() || passwordProblem(password, 'ask') || !confirm || password !== confirm) return
            onReset()
            return
          }
          if (!login.trim()) return
          onContinue()
        }}
      >
      <div className="ob-scroll">
        <Wordmark large />
        <h1>Forgot password</h1>
        <p className="hint">Use the email or username on the account.</p>
        <label className="field-wrap">
          <span>Email or username</span>
          <input
            className="field"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={login}
            readOnly={step === 'code'}
            onChange={(event) => onLogin(event.target.value)}
          />
          {loginMessage ? <p className="hint warn">{loginMessage}</p> : null}
        </label>
        {step === 'code' ? (
          <>
            <label className="field-wrap">
              <span>Recovery code</span>
              <input
                className="field"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                value={code}
                onChange={(event) => onCode(event.target.value)}
              />
              {codeMessage ? <p className="hint warn">{codeMessage}</p> : null}
            </label>
            <label className="field-wrap">
              <span>New password</span>
              <input
                className="field"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => onPassword(event.target.value)}
              />
              {passwordMessage ? <p className="hint warn">{passwordMessage}</p> : null}
            </label>
            <label className="field-wrap">
              <span>Confirm password</span>
              <input
                className="field"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => onConfirm(event.target.value)}
              />
              {confirmMessage ? <p className="hint warn">{confirmMessage}</p> : null}
            </label>
          </>
        ) : null}
        {message ? <p className={ok ? 'hint' : 'hint warn'}>{message}</p> : null}
        {step === 'code' ? (
          <button type="submit" className="btn-red signin-submit" disabled={busy}>
            {busy ? 'Checking…' : 'Reset'}
          </button>
        ) : (
          <button type="submit" className="btn-red signin-submit" disabled={busy}>
            {busy ? 'Checking…' : 'Continue'}
          </button>
        )}
        {step === 'code' ? (
          <a className="recovery-link" href={recoverySupportMailto()}>
            If you forgot your code, email us for a password reset
          </a>
        ) : null}
        <BackButton label="Back" onClick={onBack} />
      </div>
      </form>
    </main>
  )
}

export function RecoveryCodePanel() {
  const [code, setCode] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  if (code) {
    return <SaveRecoveryCode code={code} purpose="profile" embedded onSaved={() => setCode(null)} />
  }

  return (
    <section className="clay pad">
      <h2 className="section-label">Recovery code</h2>
      <p className="hint">This account has no email. A recovery code is how a forgotten password is reset.</p>
      <button
        type="button"
        className="btn-clay"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          setMessage('')
          void mintRecoveryCode().then((result) => {
            setBusy(false)
            if (!result.ok) setMessage(result.message)
            else setCode(result.code)
          })
        }}
      >
        {busy ? 'Making a code…' : 'Make a new code'}
      </button>
      <p className="hint">Making a new code turns the old one off.</p>
      {message ? <p className="hint warn">{message}</p> : null}
    </section>
  )
}
