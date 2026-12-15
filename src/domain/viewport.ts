import { keyboardIsOpen } from './resume'

/** The bits of the window the keyboard can leave offset. */
export interface ViewportPin {
  scrollY: number
  scrollTo: (x: number, y: number) => void
  visualViewport: { offsetTop: number } | null
  document: {
    scrollingElement: { scrollTop: number } | null
    documentElement: { scrollTop: number }
    body: { scrollTop: number }
  }
}

/**
 * iOS standalone leaves the layout viewport scrolled after the keyboard closes.
 * A position:fixed bottom:0 bar then floats above the real bottom.
 * Snap the document back. Do not set a pixel height: visualViewport.height is
 * shorter than the screen in the home-screen app, and a short shell leaves cream
 * under the tab bar.
 */
export function pinViewport(view: ViewportPin): void {
  const offset = view.visualViewport?.offsetTop ?? 0
  if (view.scrollY !== 0 || offset !== 0) view.scrollTo(0, 0)
  const scrolling = view.document.scrollingElement
  if (scrolling) scrolling.scrollTop = 0
  view.document.documentElement.scrollTop = 0
  view.document.body.scrollTop = 0
}

/** Drop any inline scroll lock a sheet set, so CSS overflow:hidden is what remains. */
export function clearSheetBodyStyles(body: { style: { overflow: string; position: string; top: string; width: string } }): void {
  body.style.overflow = ''
  body.style.position = ''
  body.style.top = ''
  body.style.width = ''
}

/** Welcome and desktop setup scroll the document on purpose. The tabbed app does not. */
export function documentShouldLock(input: { welcomeOpen: boolean; position: string; overflowY: string }): boolean {
  if (input.welcomeOpen) return false
  if (input.position === 'static' && input.overflowY !== 'hidden') return false
  return true
}

function lockState(document: Document): { welcomeOpen: boolean; position: string; overflowY: string } {
  const style = getComputedStyle(document.body)
  return {
    welcomeOpen: document.documentElement.classList.contains('welcome-open'),
    position: style.position,
    overflowY: style.overflowY,
  }
}

export function watchViewport(view: Window = window): () => void {
  const run = () => {
    if (!documentShouldLock(lockState(view.document))) return
    const viewport = view.visualViewport
    const editing = keyboardIsOpen({
      activeTag: view.document.activeElement?.tagName ?? null,
      innerHeight: view.innerHeight,
      viewportHeight: viewport?.height ?? null,
    })
    if (editing) return
    pinViewport({
      scrollY: view.scrollY,
      scrollTo: (x, y) => view.scrollTo(x, y),
      visualViewport: viewport ? { offsetTop: viewport.offsetTop } : null,
      document: {
        scrollingElement: view.document.scrollingElement,
        documentElement: view.document.documentElement,
        body: view.document.body,
      },
    })
  }
  run()
  view.addEventListener('resize', run)
  view.addEventListener('focusout', run)
  view.visualViewport?.addEventListener('resize', run)
  view.visualViewport?.addEventListener('scroll', run)
  return () => {
    view.removeEventListener('resize', run)
    view.removeEventListener('focusout', run)
    view.visualViewport?.removeEventListener('resize', run)
    view.visualViewport?.removeEventListener('scroll', run)
  }
}
