export const INSTALL_APP_URL = 'https://app.didyoufeed.com'
export const INSTALL_CHOICE_KEY = 'dyf-home-screen'

export type InstallPlatform = 'ios-safari' | 'ios-other' | 'android' | 'desktop'
export type InstallChoice = 'added' | 'later'

export function isStandalone(input: { displayMode?: string | null; navigatorStandalone?: boolean }): boolean {
  return input.displayMode === 'standalone' || input.displayMode === 'fullscreen' || input.navigatorStandalone === true
}

export function installPlatform(userAgent: string): InstallPlatform {
  const ios = /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && /Mobile/.test(userAgent))
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS/.test(userAgent) ? 'ios-other' : 'ios-safari'
  if (/Android/i.test(userAgent)) return 'android'
  return 'desktop'
}

/** Facebook and Instagram open links in their own browser, which cannot add apps to the home screen. */
export type InAppBrowser = 'facebook' | 'instagram'

export function inAppBrowser(userAgent: string): InAppBrowser | null {
  if (/Instagram/i.test(userAgent)) return 'instagram'
  if (/FBAN|FBAV|FBIOS|FB_IAB|FBSS|\[FB/.test(userAgent)) return 'facebook'
  return null
}

export function inAppTitle(app: InAppBrowser): string {
  return app === 'instagram' ? 'In the Instagram app?' : 'In the Facebook app?'
}

/** Leave the in-app browser first. Accounts live in each browser, so they sign in again there. */
export function inAppSteps(app: InAppBrowser, platform: InstallPlatform): InstallLine[] {
  const android = platform === 'android'
  return [
    { lead: 'Tap ', strong: '•••', tail: ' (top right)' },
    { lead: 'Tap ', strong: android ? 'Open in browser' : 'Open in Safari', tail: app === 'instagram' || android ? '' : ' (or Open in external browser)' },
    { lead: 'Sign in there with the same ', strong: 'username and password' },
    { lead: 'Then add it to your home screen with the steps below' },
  ]
}

/** Gentle skip. Reminders still need the home-screen app, so say so plainly. */
export function installSkipNote(app: InAppBrowser | null): string {
  const where = app ? 'Open it in ' + (app === 'instagram' ? 'your browser' : 'Safari or Chrome') + ' later and add it then. ' : 'You can add it any time. '
  return "That's okay. " + where + 'WHO FED?? reminders only come through the home-screen app.'
}

export function readInstallChoice(storage: { getItem: (key: string) => string | null } | null): InstallChoice | null {
  try {
    const value = storage?.getItem(INSTALL_CHOICE_KEY)
    return value === 'added' || value === 'later' ? value : null
  } catch {
    return null
  }
}

export function shouldShowInstallStep(input: { standalone: boolean; choice: InstallChoice | null }): boolean {
  if (input.standalone || input.choice) return false
  return true
}

export function shouldShowInstallBanner(input: { standalone: boolean; choice: InstallChoice | null }): boolean {
  return !input.standalone && input.choice === 'later'
}

export type InstallColumnId = 'iphone' | 'android'

export interface InstallLine {
  lead: string
  strong?: string
  /** Draw the Safari share icon after the bold word. */
  shareIcon?: boolean
  mid?: string
  strong2?: string
  tail?: string
}

const IPHONE_STEPS: InstallLine[] = [
  { lead: 'Open ', strong: 'app.didyoufeed.com', tail: ' in Safari' },
  { lead: 'Tap ', strong: 'Share', shareIcon: true },
  { lead: 'Tap ', strong: 'Add to Home Screen' },
  { lead: 'Tap ', strong: 'Add' },
]

const ANDROID_STEPS: InstallLine[] = [
  { lead: 'Open ', strong: 'app.didyoufeed.com', tail: ' in Chrome' },
  { lead: 'Tap the ', strong: '⋮', tail: ' menu' },
  { lead: 'Tap ', strong: 'Add to Home screen', mid: ' or ', strong2: 'Install app' },
  { lead: 'Tap ', strong: 'Install' },
]

export interface InstallColumn {
  id: InstallColumnId
  title: string
  highlight: boolean
  steps: InstallLine[]
}

/** The phone they are holding comes first and is marked. A computer shows iPhone, then Android, with neither marked. */
export function installColumns(platform: InstallPlatform): InstallColumn[] {
  const iphone: InstallColumn = { id: 'iphone', title: 'iPhone (Safari)', highlight: false, steps: IPHONE_STEPS }
  const android: InstallColumn = { id: 'android', title: 'Android (Chrome)', highlight: false, steps: ANDROID_STEPS }
  if (platform === 'android') return [{ ...android, highlight: true }, iphone]
  if (platform === 'ios-safari' || platform === 'ios-other') return [{ ...iphone, highlight: true }, android]
  return [iphone, android]
}

/**
 * Same numbers in Safari and the installed app.
 * Adding the app is step 1 of 6 even when this device skips that screen.
 */
export function setupStepLabel(setupStep: number, _includesInstall?: boolean): string {
  return `${setupStep + 1} of 6`
}

/** Signed-in people in a phone browser, every time they open the app. Closed only for this visit. Never in the installed app, never on a computer. */
export function shouldShowHomePopup(input: { signedIn: boolean; standalone: boolean; closed: boolean; platform: InstallPlatform }): boolean {
  if (!input.signedIn || input.standalone || input.closed) return false
  return input.platform !== 'desktop'
}

export interface HomePopupLine {
  lead: string
  strong?: string
  shareIcon?: boolean
  mid?: string
  strong2?: string
  tail?: string
}

/** One line that fits the phone in hand. With the browser's own install prompt, the button replaces the line. */
export function homePopupLine(platform: InstallPlatform, canInstall: boolean, inApp: InAppBrowser | null = null): HomePopupLine | null {
  if (inApp) {
    return { lead: 'Tap ', strong: '•••', mid: ', then ', strong2: platform === 'android' ? 'Open in browser' : 'Open in Safari', tail: ' first.' }
  }
  if (platform === 'android') {
    if (canInstall) return null
    return { lead: 'Tap the ', strong: '⋮', mid: ' menu, then ', strong2: 'Add to Home screen', tail: ' or Install app.' }
  }
  return { lead: 'Tap ', strong: 'Share', shareIcon: true, mid: ', then ', strong2: 'Add to Home Screen', tail: '.' }
}
