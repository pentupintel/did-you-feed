import { useState } from 'react'
import { mailtoHref, smsHref, sitterEmail, sitterShareText } from '../domain/share'

type ReadyLink = { link: string; shareText: string; smsBody: string; emailSubject: string; emailBody: string }

export function SitterShare({ link, name }: { link: string; name: string }) {
  const text = sitterShareText(name, link)
  const mail = sitterEmail(name, link)
  return (
    <ShareActions
      shareLabel="Share link"
      onError={() => undefined}
      prepare={async () => ({ link, shareText: text, smsBody: text, emailSubject: mail.subject, emailBody: mail.body })}
    />
  )
}

function ShareActions({
  shareLabel,
  prepare,
  onError,
}: {
  shareLabel: string
  prepare: () => Promise<ReadyLink>
  onError: (message: string) => void
}) {
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  async function ready(): Promise<ReadyLink | null> {
    setBusy(true)
    try {
      return await prepare()
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not make that link.')
      return null
    } finally {
      setBusy(false)
    }
  }

  async function copyLink(link: string) {
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      const area = document.createElement('textarea')
      area.value = link
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      area.remove()
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="share-grid">
      <button
        type="button"
        className="btn-red span-2"
        disabled={busy}
        onClick={() => {
          void ready().then(async (made) => {
            if (!made) return
            if (!canShare) {
              await copyLink(made.link)
              return
            }
            try {
              await navigator.share({ text: made.shareText })
            } catch (error) {
              if (error instanceof Error && error.name === 'AbortError') return
              await copyLink(made.link)
            }
          })
        }}
      >
        {shareLabel}
      </button>
      <button
        type="button"
        className="btn-clay"
        disabled={busy}
        onClick={() => {
          void ready().then((made) => {
            if (made) void copyLink(made.link)
          })
        }}
      >
        Copy link
      </button>
      <button
        type="button"
        className="btn-clay"
        disabled={busy}
        onClick={() => {
          void ready().then((made) => {
            if (made) window.location.href = smsHref(made.smsBody)
          })
        }}
      >
        Text it
      </button>
      <button
        type="button"
        className="btn-clay span-2"
        disabled={busy}
        onClick={() => {
          void ready().then((made) => {
            if (made) window.location.href = mailtoHref(made.emailSubject, made.emailBody)
          })
        }}
      >
        Email it
      </button>
      {copied ? <p className="toast">Copied</p> : null}
    </div>
  )
}
