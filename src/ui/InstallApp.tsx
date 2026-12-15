import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  INSTALL_CHOICE_KEY,
  homePopupLine,
  inAppBrowser,
  inAppSteps,
  inAppTitle,
  type InAppBrowser,
  shouldShowHomePopup,
  installColumns,
  installPlatform,
  isStandalone,
  readInstallChoice,
  shouldShowInstallBanner,
  type InstallChoice,
  type InstallLine,
  type InstallPlatform,
} from '../domain/install'
import { offerHomeScreenInstall } from '../native/shell'
import { runningInStoreApp } from '../native/runtime'
import { Sheet } from './chrome'

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

export function runningStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  const mode = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
  return isStandalone({ displayMode: mode ? 'standalone' : 'browser', navigatorStandalone: standalone })
}

export function browserInstallChoice(): InstallChoice | null {
  if (typeof localStorage === 'undefined') return null
  return readInstallChoice(localStorage)
}

export function saveInstallChoice(choice: InstallChoice): void {
  try {
    localStorage.setItem(INSTALL_CHOICE_KEY, choice)
  } catch {
    /* private mode */
  }
}

export function useInstallPrompt(): InstallPrompt | null {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null)
  useEffect(() => {
    if (runningInStoreApp()) return
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setPrompt(event as InstallPrompt)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])
  return prompt
}

export function currentInAppBrowser(): InAppBrowser | null {
  return inAppBrowser(typeof navigator === 'undefined' ? '' : navigator.userAgent)
}

export function InstallGuide({ platform, inApp = null }: { platform: InstallPlatform; inApp?: InAppBrowser | null }) {
  if (runningInStoreApp()) return null
  const all = installColumns(platform)
  // Inside Facebook or Instagram, only the phone in hand is shown under the in-app steps, so the buttons stay close.
  const columns = inApp && platform !== 'desktop' ? all.filter((column) => column.highlight) : all
  return (
    <section className="ob-step">
      <p className="kicker">Add the app</p>
      <h1>Add Did You Feed? to your home screen</h1>
      <p className="install-why">
        WHO FED?? reminders only work from the home-screen app. Add it and it opens in one tap, like a real app.
      </p>
      <div className="install-table">
        {inApp ? (
          <section className="install-col on install-inapp">
            <h2>{inAppTitle(inApp)}</h2>
            <p className="install-inapp-why">Its built-in browser can't add apps to your home screen. Open Did You Feed? in your phone's browser first.</p>
            <ol className="install-steps">
              {inAppSteps(inApp, platform).map((step, index) => (
                <li key={index}>
                  <span className="install-num">{index + 1}</span>
                  <InstallLineText line={step} />
                </li>
              ))}
            </ol>
          </section>
        ) : null}
        {columns.map((column) => (
          <section key={column.id} className={column.highlight && !inApp ? 'install-col on' : 'install-col'}>
            <h2>{column.title}</h2>
            <ol className="install-steps">
              {column.steps.map((step, index) => (
                <li key={index}>
                  <span className="install-num">{index + 1}</span>
                  <InstallLineText line={step} />
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </section>
  )
}

function InstallLineText({ line }: { line: InstallLine }) {
  return (
    <span>
      {line.lead}
      {line.strong ? <strong>{line.strong}</strong> : null}
      {line.shareIcon ? <ShareIcon /> : null}
      {line.mid}
      {line.strong2 ? <strong>{line.strong2}</strong> : null}
      {line.tail}
    </span>
  )
}

export function InstallBanner({ onShow }: { onShow: () => void }) {
  const [show, setShow] = useState(() =>
    shouldShowInstallBanner({ standalone: runningStandaloneNow(), choice: browserInstallChoice() }),
  )
  // choice null + not standalone is the "would we offer install" case. A saved
  // "later" still shows this banner on the website. The store app never does.
  if (!offerHomeScreenInstall({ nativePlatform: runningInStoreApp(), standalone: false, choice: null })) return null
  if (!show) return null
  return (
    <p className="install-banner">
      Add Did You Feed? to your home screen to get WHO FED?? alerts.
      <button type="button" onClick={onShow}>How to add it</button>
      <button type="button" className="install-dismiss" onClick={() => setShow(false)} aria-label="Hide reminder">×</button>
    </p>
  )
}

function runningStandaloneNow(): boolean {
  return runningStandalone()
}

function ShareIcon() {
  return (
    <svg className="share-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3v10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M8 7l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6 11h-1a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  )
}

export function InstallHelp({ onClose }: { onClose: () => void }) {
  if (runningInStoreApp()) return null
  const platform = installPlatform(navigator.userAgent)
  return (
    <Sheet title="Add to home screen" onClose={onClose}>
      <InstallGuide platform={platform} inApp={currentInAppBrowser()} />
    </Sheet>
  )
}

/** Closed for this visit only. It lives in memory, so a new page load brings the popup back. */
let homePopupClosedThisVisit = false

/** A small, closable nudge for signed-in people in a phone browser. Not a screen, not a step. */
export function HomeScreenPopup({ signedIn }: { signedIn: boolean }) {
  const prompt = useInstallPrompt()
  const platform = installPlatform(navigator.userAgent)
  const [closed, setClosed] = useState(homePopupClosedThisVisit)
  if (runningInStoreApp()) return null
  if (!shouldShowHomePopup({ signedIn, standalone: runningStandalone(), closed, platform })) return null
  const line = homePopupLine(platform, prompt !== null, currentInAppBrowser())

  function close() {
    homePopupClosedThisVisit = true
    setClosed(true)
  }

  async function install() {
    if (!prompt) return
    try {
      await prompt.prompt()
      await prompt.userChoice
    } catch {
      /* the browser cancelled */
    }
    close()
  }

  return createPortal(
    <aside className="home-popup" role="note" aria-label="Add to Home Screen">
      <div className="home-popup-copy">
        <strong>Add Did You Feed? to your Home Screen</strong>
        {line ? (
          <span>
            {line.lead}
            {line.strong ? <b>{line.strong}</b> : null}
            {line.shareIcon ? <ShareIcon /> : null}
            {line.mid}
            {line.strong2 ? <b>{line.strong2}</b> : null}
            {line.tail}
          </span>
        ) : (
          <button type="button" className="home-popup-install" onClick={() => void install()}>Install</button>
        )}
      </div>
      <button type="button" className="home-popup-x" onClick={close} aria-label="Close">
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" fill="none" />
        </svg>
      </button>
    </aside>,
    document.body,
  )
}
