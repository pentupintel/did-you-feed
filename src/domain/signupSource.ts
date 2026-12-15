/**
 * First-touch source for a new barn (build 126).
 * Captured once on the first load of the app in this browser, kept in localStorage,
 * and saved with the owner's barn when it is created. The raw fbclid value is never kept,
 * only whether one was present.
 */
export const SIGNUP_SOURCE_KEY = 'dyf-first-touch'

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const
type UtmKey = (typeof UTM_KEYS)[number]

export interface SignupSource {
  v: 1
  utm_source?: string
  utm_medium?: string
  utm_campaign?: string
  utm_content?: string
  utm_term?: string
  /** True when the first link carried an fbclid. The value itself is not stored. */
  fbclid: boolean
  /** Which site button sent them, e.g. home_hero. Set by didyoufeed.com. */
  src_btn?: string
  /** Outside site that sent them to didyoufeed.com, e.g. m.facebook.com. Set by didyoufeed.com. */
  src_ref?: string
  /** Origin of the page before the app, e.g. https://didyoufeed.com. Never a full URL. */
  referrer?: string
  landing_path: string
  landed_at: string
}

export function cleanSourceText(value: string | null | undefined, max = 100): string | undefined {
  if (!value) return undefined
  const text = value
    .trim()
    .replace(/[^A-Za-z0-9 ._:\-/+@|()]/g, '')
    .slice(0, max)
    .trim()
  return text || undefined
}

function referrerOrigin(referrer: string, selfOrigin: string): string | undefined {
  if (!referrer) return undefined
  try {
    const origin = new URL(referrer).origin
    if (!origin || origin === 'null' || origin === selfOrigin) return undefined
    return origin.slice(0, 100)
  } catch {
    return undefined
  }
}

export function sourceFromLanding(input: { search: string; referrer: string; pathname: string; selfOrigin: string; now: Date }): SignupSource {
  let query: URLSearchParams
  try {
    query = new URLSearchParams(input.search)
  } catch {
    query = new URLSearchParams()
  }
  const source: SignupSource = {
    v: 1,
    fbclid: Boolean(query.get('fbclid')?.trim()),
    landing_path: cleanSourceText(input.pathname, 60) ?? '/',
    landed_at: input.now.toISOString(),
  }
  for (const key of UTM_KEYS) {
    const value = cleanSourceText(query.get(key))
    if (value) source[key as UtmKey] = value
  }
  const btn = cleanSourceText(query.get('src_btn'), 60)
  if (btn) source.src_btn = btn
  const ref = cleanSourceText(query.get('src_ref'), 100)
  if (ref) source.src_ref = ref
  const origin = referrerOrigin(input.referrer, input.selfOrigin)
  if (origin) source.referrer = origin
  return source
}

export function parseStoredSource(raw: string | null | undefined): SignupSource | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<SignupSource> | null
    if (!value || typeof value !== 'object' || value.v !== 1 || typeof value.landed_at !== 'string') return null
    const out: SignupSource = {
      v: 1,
      fbclid: value.fbclid === true,
      landing_path: cleanSourceText(value.landing_path, 60) ?? '/',
      landed_at: value.landed_at.slice(0, 40),
    }
    for (const key of UTM_KEYS) {
      const text = cleanSourceText(value[key])
      if (text) out[key] = text
    }
    const btn = cleanSourceText(value.src_btn, 60)
    if (btn) out.src_btn = btn
    const ref = cleanSourceText(value.src_ref, 100)
    if (ref) out.src_ref = ref
    if (typeof value.referrer === 'string' && /^https?:\/\/[^/\s]+$/.test(value.referrer)) out.referrer = value.referrer.slice(0, 100)
    return out
  } catch {
    return null
  }
}

/** First touch wins: an existing stored source is kept. */
export function firstTouch(stored: SignupSource | null, landing: SignupSource): SignupSource {
  return stored ?? landing
}

/**
 * Two flat properties for an analytics event (Vercel Pro allows 2 per custom event).
 * source: utm_source, else the outside site that sent them, else the referrer host, else direct.
 * The full detail is saved with the barn, not sent to analytics. No fbclid value, no full URLs.
 */
export function sourceEventProps(source: SignupSource | null): { source: string; src_btn: string } {
  if (!source) return { source: 'unknown', src_btn: 'none' }
  const host = source.referrer ? source.referrer.replace(/^https?:\/\//, '') : ''
  const from = source.utm_source || source.src_ref || host || 'direct'
  return { source: source.fbclid && !source.utm_source ? from + ' (fbclid)' : from, src_btn: source.src_btn || 'none' }
}

/** PostgREST says this when the barns.signup_source column is not there yet (migration not applied). */
export function isMissingSourceColumn(message: string | null | undefined): boolean {
  return /signup_source/i.test(message ?? '')
}
