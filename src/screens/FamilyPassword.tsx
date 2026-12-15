import { useState } from 'react'
import { chooseFamilyPassword, settleFamilyPassword } from '../data/familyLogin'
import { rememberPasswordSkip } from '../domain/familyPassword'
import { BackButton, Wordmark } from '../ui/chrome'

export function FamilyPassword({ onDone, userId = null }: { onDone: () => void; userId?: string | null }) {
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  function skip() {
    if (userId) rememberPasswordSkip(localStorage, userId)
    onDone()
    void settleFamilyPassword().catch(() => undefined)
  }

  async function save() {
    if (password.length < 8) {
      setMessage('Use at least 8 characters.')
      return
    }
    setBusy(true)
    setMessage('')
    const result = await chooseFamilyPassword(password)
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    onDone()
  }

  return (
    <main className="ob">
      <form
        className="ob-form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
      <div className="ob-scroll">
        <BackButton label="Back" onClick={skip} />
        <Wordmark large />
        <h1>Choose your own password</h1>
        <p>The barn owner set the first one. Pick a new password, or keep using theirs.</p>
        <label className="field-wrap">
          <span>New password</span>
          <input
            className="field"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {password.length > 0 && password.length < 8 ? <p className="hint warn">Use at least 8 characters.</p> : null}
          {message && !(password.length > 0 && password.length < 8) ? <p className="hint warn">{message}</p> : null}
        </label>
        <button type="submit" className="btn-red signin-submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save password'}
        </button>
        <button type="button" className="btn-quiet" onClick={skip}>
          Skip for now
        </button>
      </div>
      </form>
    </main>
  )
}
