import { useEffect, useRef, useState } from 'react'
import { installPlatform, installSkipNote } from '../domain/install'
import { sourceEventProps } from '../domain/signupSource'
import { readFirstTouch } from '../data/signupSource'
import { trackEvent } from '../data/analytics'
import { OLD_INVITE_LINE, clearOldInviteLink, readOldInviteLink } from '../domain/oldInviteLink'
import { resolveFamilyUsername } from '../data/familyLogin'
import { forgotPasswordPlan, optionalEmailProblem, ownerUsernameEmail, passwordProblem, usernameProblem } from '../domain/ownerAccount'
import { connectBarn, finishOwnerSignIn, requestPasswordReset, resetPassword, resetWithRecoveryCode, resolveOwnerUsername, signIn, signUpOwner } from '../data/remote'
import { clearHeldRecoveryCode, holdRecoveryCode, readHeldRecoveryCode } from '../domain/recoveryCode'
import { ForgotPasswordView, SaveRecoveryCode } from '../ui/RecoveryCode'
import { RESET_NO_EMAIL, RESET_SENT } from '../domain/accountSecurity'
import { useBarn } from '../state/BarnContext'
import { runningInStoreApp } from '../native/runtime'
import { InstallGuide, currentInAppBrowser, saveInstallChoice, useInstallPrompt } from '../ui/InstallApp'
import { BackButton, Wordmark } from '../ui/chrome'
import { AgreeLine, LegalLinks } from '../ui/LegalLinks'
import { DELETED_NOTICE } from '../domain/accountDeletion'
import { takeDeletedFlag } from '../data/accountDeletion'

export function SignIn({
  onDone,
  embedded = false,
  startMode = 'in',
  initialMessage = '',
}: {
  onDone: () => void
  embedded?: boolean
  startMode?: 'in' | 'up' | 'forgot'
  initialMessage?: string
}) {
  const { reload, snap } = useBarn()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [optionalEmail, setOptionalEmail] = useState('')
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>(startMode)
  const [message, setMessage] = useState(initialMessage)
  const [busy, setBusy] = useState(false)
  const [tried, setTried] = useState(false)
  const [recoveryLogin, setRecoveryLogin] = useState<string | null>(null)
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('')
  const [nextPassword, setNextPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [issued, setIssued] = useState<{ code: string; purpose: 'signup' | 'reset' } | null>(() => {
    const held = readHeldRecoveryCode()
    return held ? { code: held, purpose: 'signup' } : null
  })
  const [resetMessage, setResetMessage] = useState('')
  const [resetOk, setResetOk] = useState(false)
  const afterSave = useRef<(() => Promise<void>) | null>(null)

  async function finishAuth() {
    setBusy(true)
    setMessage('')
    const barn = await connectBarn({ allowCreate: Boolean(snap?.settings.onboarded) })
    await reload()
    setBusy(false)
    if (!barn.ok) {
      setMessage(barn.message)
      if (!barn.missing) return
    }
    onDone()
  }

  async function submit() {
    setBusy(true)
    setMessage('')
    await runSubmit()
  }

  async function runSubmit() {
    let login = email.trim()
    if (mode === 'in' && login && !login.includes('@')) {
      const family = await resolveFamilyUsername(login)
      const owner = family ? null : await resolveOwnerUsername(login)
      login = family || owner || ownerUsernameEmail(login)
    }
    const auth =
      mode === 'up'
        ? await signUpOwner({ username: email, password, email: optionalEmail })
        : await signIn(login, password)
    if (!auth.ok) {
      setMessage(auth.message)
      setBusy(false)
      return
    }
    if (mode === 'up') trackEvent('signup_completed', sourceEventProps(readFirstTouch()))
    if (auth.recoveryCode) {
      holdRecoveryCode(auth.recoveryCode)
      afterSave.current = async () => {
        try {
          clearHeldRecoveryCode()
          const signed = await finishOwnerSignIn()
          if (!signed.ok) {
            setMessage(signed.message)
            return
          }
          await finishAuth()
        } catch {
          setBusy(false)
        }
      }
      setIssued({ code: auth.recoveryCode, purpose: 'signup' })
      setBusy(false)
      return
    }
    await finishAuth()
  }

  async function sendReset() {
    setBusy(true)
    setResetOk(false)
    setResetMessage('')
    const login = email.trim()
    const asked = await requestPasswordReset(login)
    if (asked === 'sent') {
      setBusy(false)
      setResetOk(true)
      setResetMessage(RESET_SENT)
      return
    }
    const family = login.includes('@') ? null : await resolveFamilyUsername(login)
    const owner = login.includes('@') || family ? null : await resolveOwnerUsername(login)
    const plan = forgotPasswordPlan({ login, familyEmail: family, ownerEmail: owner })
    if (plan.kind === 'recovery') {
      setRecoveryLogin(login)
      setResetOk(false)
      setResetMessage(login.includes('@') ? '' : RESET_NO_EMAIL)
      setBusy(false)
      return
    }
    if (plan.kind === 'message') {
      setResetMessage(plan.message)
      setBusy(false)
      return
    }
    const result = await resetPassword(plan.sendTo)
    setBusy(false)
    setResetOk(result.ok)
    setResetMessage(result.ok ? 'Check that email for a reset link.' : result.message)
  }

  async function submitRecovery() {
    if (nextPassword !== confirmPassword) {
      setResetOk(false)
      setResetMessage("Those passwords don't match.")
      return
    }
    setBusy(true)
    setResetOk(false)
    setResetMessage('')
    const result = await resetWithRecoveryCode({
      username: recoveryLogin ?? email.trim(),
      code: recoveryCodeInput,
      password: nextPassword,
    })
    setBusy(false)
    if (!result.ok) {
      setResetMessage(result.message)
      return
    }
    setIssued({ code: result.code, purpose: 'reset' })
  }

  if (issued) {
    return (
      <SaveRecoveryCode
        code={issued.code}
        purpose={issued.purpose}
        onSaved={() => {
          const next = afterSave.current
          if (issued.purpose === 'reset') {
            setIssued(null)
            setMode('in')
            setRecoveryLogin(null)
            setResetMessage('')
            setResetOk(false)
            return
          }
          if (next) {
            void next().finally(() => setIssued(null))
            return
          }
          clearHeldRecoveryCode()
          setIssued(null)
          setMode('in')
          setMessage('Sign in with your username to set up the barn.')
        }}
      />
    )
  }

  if (mode === 'forgot') {
    return (
      <ForgotPasswordView
        login={recoveryLogin ?? email}
        step={recoveryLogin ? 'code' : 'start'}
        message={resetMessage}
        ok={resetOk}
        busy={busy}
        code={recoveryCodeInput}
        password={nextPassword}
        confirm={confirmPassword}
        onLogin={setEmail}
        onCode={setRecoveryCodeInput}
        onPassword={setNextPassword}
        onConfirm={setConfirmPassword}
        onContinue={() => void sendReset()}
        onReset={() => void submitRecovery()}
        onBack={() => {
          setMode('in')
          setRecoveryLogin(null)
          setResetMessage('')
          setResetOk(false)
        }}
      />
    )
  }

  const usernameMessage = mode === 'up' ? usernameProblem(email, tried ? 'ask' : 'ignore') : null
  const ownerPasswordMessage = mode === 'up' ? passwordProblem(password, tried ? 'ask' : 'ignore') : null
  const emailMessage = mode === 'up' ? optionalEmailProblem(optionalEmail) : null
  const signInLoginMessage = mode === 'in' && tried && !email.trim() ? 'Enter your email or username.' : null
  const signInPasswordMessage = mode === 'in' && tried && !password ? 'Enter your password.' : null

  const form = (
    <form
      className="ob-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        setTried(true)
        if (mode === 'up') {
          if (usernameProblem(email, 'ask') || passwordProblem(password, 'ask') || optionalEmailProblem(optionalEmail)) {
            return
          }
        } else if (!email.trim() || !password) {
          return
        }
        void submit()
      }}
    >
      <div className={embedded ? 'ob-embed' : 'ob-scroll'}>
        <BackButton
          label="Back"
          onClick={() => {
            if (mode === 'up' && startMode !== 'up') {
              setMode('in')
              setTried(false)
              setMessage('')
              return
            }
            onDone()
          }}
        />
        <Wordmark large />
        <h1>{mode === 'up' ? 'Create the barn account' : 'Sign in'}</h1>
        <p className="hint">
          {mode === 'up' ? "Pick a username and password. You'll name the barn next. No card yet." : 'Welcome back.'}
        </p>
        <label className="field-wrap">
          <span>{mode === 'in' ? 'Email or username' : 'Username'}</span>
          <input
            className="field"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          {usernameMessage || signInLoginMessage ? (
            <p className="hint warn">{usernameMessage || signInLoginMessage}</p>
          ) : null}
        </label>
        {mode === 'up' ? (
          <label className="field-wrap">
            <span>Email (for password reset)</span>
            <input
              className="field"
              type="email"
              autoComplete="email"
              placeholder="Optional"
              value={optionalEmail}
              onChange={(event) => setOptionalEmail(event.target.value)}
            />
            {emailMessage ? <p className="hint warn">{emailMessage}</p> : (
              <p className="hint">Optional. Leave it blank and you'll get a recovery code to save. That code resets a forgotten password.</p>
            )}
          </label>
        ) : null}
        <label className="field-wrap">
          <span>Password</span>
          <input className="field" type="password" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} />
          {ownerPasswordMessage || signInPasswordMessage ? (
            <p className="hint warn">{ownerPasswordMessage || signInPasswordMessage}</p>
          ) : null}
        </label>
        {message ? <p className="hint warn">{message}</p> : null}
        <button type="submit" className="btn-red signin-submit" disabled={busy}>
          {mode === 'in' ? 'Sign in' : 'Create account'}
        </button>
        {mode === 'up' ? <AgreeLine /> : null}
        {mode === 'in' ? (
          <>
            <button type="button" className="btn-quiet" onClick={() => { setMode('forgot'); setTried(false); setMessage(''); setResetMessage(''); setResetOk(false); setRecoveryLogin(null) }}>
              Forgot password?
            </button>
            <button type="button" className="btn-quiet" onClick={() => { setMode('up'); setTried(false); setMessage('') }}>
              Need an account?
            </button>
            <button type="button" className="btn-quiet" onClick={onDone}>
              Not now
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn-quiet" onClick={() => { setMode('in'); setTried(false); setMessage('') }}>
              I already have an account
            </button>
            <button type="button" className="btn-quiet" onClick={onDone}>
              Not now
            </button>
          </>
        )}
        <LegalLinks />
      </div>
    </form>
  )
  if (embedded) return form
  return <main className="ob">{form}</main>
}

function allowWelcomeMotion(): boolean {
  if (typeof window === 'undefined') return false
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function Welcome() {
  const [deleted] = useState(() => takeDeletedFlag())
  const [notice, setNotice] = useState(() => (deleted ? DELETED_NOTICE : readOldInviteLink() ? OLD_INVITE_LINE : ''))
  const [heldCode, setHeldCode] = useState(() => readHeldRecoveryCode())
  const [mode, setMode] = useState<'pick' | 'in' | 'up' | 'forgot'>(() => {
    try {
      if (sessionStorage.getItem('dyf-open-forgot') === '1') {
        sessionStorage.removeItem('dyf-open-forgot')
        return 'forgot'
      }
    } catch {
      /* A locked-down browser still opens the welcome. */
    }
    return deleted || readOldInviteLink() ? 'in' : 'pick'
  })
  const [motion] = useState(allowWelcomeMotion)
  const videoRef = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const refresh = () => setHeldCode(readHeldRecoveryCode())
    window.addEventListener('dyf-recovery-hold', refresh)
    return () => window.removeEventListener('dyf-recovery-hold', refresh)
  }, [])

  useEffect(() => {
    if (mode !== 'pick') return
    document.documentElement.classList.add('welcome-open')
    return () => document.documentElement.classList.remove('welcome-open')
  }, [mode])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const play = video.play()
    if (play) void play.catch(() => undefined)
  }, [motion])

  if (heldCode) {
    return (
      <SaveRecoveryCode
        code={heldCode}
        purpose="signup"
        onSaved={() => {
          clearHeldRecoveryCode()
          setHeldCode(null)
          void finishOwnerSignIn()
        }}
      />
    )
  }

  if (mode === 'pick') {
    return (
      <main className="ob welcome">
        {motion ? (
          <video
            ref={videoRef}
            className="welcome-video"
            src="/welcome-horses.mp4?v=4"
            poster="/welcome-horses-poster.jpg?v=4"
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
          />
        ) : (
          <img className="welcome-video" src="/welcome-horses-poster.jpg?v=4" alt="" />
        )}
        <div className="welcome-top">
          <div className="welcome-mark">
            <Wordmark large />
          </div>
          <p className="lede">Everyone who helps, on the same page.</p>
          <p className="lede">See what each animal needs, what's already done, and who did it.</p>
        </div>
        <div className="welcome-actions">
          <button type="button" className="btn-red" onClick={() => setMode('up')}>
            Create account
          </button>
          <button type="button" className="btn-clay" onClick={() => setMode('in')}>
            I already have an account
          </button>
          <LegalLinks tone="light" />
        </div>
      </main>
    )
  }
  return (
    <SignIn
      startMode={mode === 'forgot' ? 'forgot' : mode}
      initialMessage={notice}
      onDone={() => {
        clearOldInviteLink()
        setNotice('')
        setMode('pick')
      }}
    />
  )
}

export function HelperInstall() {
  const [confirmSkip, setConfirmSkip] = useState(false)
  const installPrompt = useInstallPrompt()
  const platform = installPlatform(typeof navigator === 'undefined' ? '' : navigator.userAgent)
  const inApp = currentInAppBrowser()

  function finish(choice: 'added' | 'later') {
    saveInstallChoice(choice)
    if (choice === 'later') trackEvent('home_screen_skipped', { who: 'helper', in_app: inApp ?? 'none' })
    location.hash = '#/today'
  }

  useEffect(() => {
    if (runningInStoreApp()) location.hash = '#/today'
  }, [])
  if (runningInStoreApp()) return null

  return (
    <main className="ob">
      <div className="ob-scroll">
        <InstallGuide platform={platform} inApp={inApp} />
      </div>
      <div className="action-bar">
        {confirmSkip ? (
          <>
            <p className="hint">{installSkipNote(inApp)}</p>
            <button type="button" className="btn-red" onClick={() => finish('later')}>
              Skip for now
            </button>
            <BackButton label="Back" onClick={() => setConfirmSkip(false)} />
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn-red"
              onClick={() => {
                void (async () => {
                  if (installPrompt) {
                    await installPrompt.prompt()
                    const choice = await installPrompt.userChoice
                    if (choice.outcome !== 'accepted') return
                  }
                  finish('added')
                })()
              }}
            >
              {installPrompt ? 'Install app' : 'I added it'}
            </button>
            <button type="button" className="btn-quiet" onClick={() => setConfirmSkip(true)}>
              I'll do it later
            </button>
          </>
        )}
      </div>
    </main>
  )
}
