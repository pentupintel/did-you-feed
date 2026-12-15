import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { animalLabel, animalType, HORSE_COLOR_HEX, type Horse } from '../domain/types'
import { clearSheetBodyStyles, documentShouldLock, pinViewport } from '../domain/viewport'
import { isTextEntry, scrollToShow, sheetViewport } from '../domain/sheetKeyboard'
import { activeHorses, horsePhrase, type OpenItem } from '../domain/schedule'
import { formatTime, relativeDay } from '../domain/dates'

export function HorseMark({ className = '' }: { className?: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M8 20v-7c0-3 1.5-6 5-6 1.6 0 2.4.8 2.6 1.6 1.2-.8 2.8-.6 3.4.8.6 1.6-.2 3.2-1.4 3.8V20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </svg>
    )
  }
  return <img className={className} src="/brand/horse-mark.png" alt="" onError={() => setFailed(true)} />
}

export function Bucket({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 72 72" aria-hidden="true">
      <path
        d="M16 26h40l-4 32a8 8 0 0 1-8 6H28a8 8 0 0 1-8-6L16 26z"
        fill="currentColor"
      />
      <path d="M14 26h44" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <path
        d="M26 26c1-10 19-10 20 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function PhotoField({
  photo,
  onChange,
}: {
  photo: string | null
  onChange: (value: string | null) => void
}) {
  return (
    <div className="photo-field">
      {photo ? <img className="photo-preview" src={photo} alt="" /> : null}
      <label className="btn-clay slim photo-add">
        {photo ? 'Change photo' : 'Add photo'}
        <input
          type="file"
          accept="image/*"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (!file) return
            const reader = new FileReader()
            reader.onload = () => onChange(String(reader.result))
            reader.readAsDataURL(file)
          }}
        />
      </label>
    </div>
  )
}

export function Wordmark({ large = false }: { large?: boolean }) {
  return (
    <img
      className={large ? 'brand lg' : 'brand'}
      src={large ? '/brand/wordmark.png' : '/brand/wordmark-header.png'}
      alt="Did You Feed?"
    />
  )
}

/**
 * Keeps the sheet above the iPhone keyboard. The backdrop is moved to the visible part of
 * the screen (visualViewport), and the focused field is scrolled into view inside the sheet.
 */
function useSheetKeyboard(backdrop: RefObject<HTMLDivElement | null>, sheet: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const vv = window.visualViewport
    const back = backdrop.current
    const panel = sheet.current
    if (!vv || !back || !panel) return
    let frame = 0
    const reveal = () => {
      const active = document.activeElement as HTMLElement | null
      if (!active || !panel.contains(active) || !isTextEntry(active)) return
      const body = active.closest('.sheet-body') as HTMLElement | null
      if (!body) return
      const view = body.getBoundingClientRect()
      const field = active.getBoundingClientRect()
      // The next button after the field (often Save) should stay visible too when it fits.
      const buttons = [...body.querySelectorAll('button')]
      const next = buttons.find((button) => active.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING)
      const extraBottom = next ? next.getBoundingClientRect().bottom : null
      body.scrollTop = scrollToShow({
        scrollTop: body.scrollTop,
        viewTop: view.top,
        viewBottom: view.bottom,
        fieldTop: field.top,
        fieldBottom: field.bottom,
        extraBottom,
      })
    }
    const apply = () => {
      const area = sheetViewport({
        innerHeight: window.innerHeight,
        viewportHeight: vv.height,
        viewportOffsetTop: vv.offsetTop,
        scale: vv.scale,
      })
      if (!area || (area.bottom >= window.innerHeight - 1 && area.height >= window.innerHeight - 1)) {
        back.style.top = ''
        back.style.height = ''
        back.style.bottom = ''
        panel.classList.remove('kb-open')
      } else {
        back.style.top = `${area.bottom - area.height}px`
        back.style.height = `${area.height}px`
        back.style.bottom = 'auto'
        panel.classList.add('kb-open')
      }
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(reveal)
    }
    const onFocus = () => {
      apply()
      window.setTimeout(apply, 350)
    }
    apply()
    vv.addEventListener('resize', apply)
    vv.addEventListener('scroll', apply)
    window.addEventListener('resize', apply)
    panel.addEventListener('focusin', onFocus)
    return () => {
      cancelAnimationFrame(frame)
      vv.removeEventListener('resize', apply)
      vv.removeEventListener('scroll', apply)
      window.removeEventListener('resize', apply)
      panel.removeEventListener('focusin', onFocus)
    }
  }, [backdrop, sheet])
}

export function Sheet({
  title,
  onClose,
  children,
  footer,
  extra,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  extra?: ReactNode
}) {
  const backdropRef = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  useSheetKeyboard(backdropRef, sheetRef)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      clearSheetBodyStyles(document.body)
      const style = getComputedStyle(document.body)
      if (
        !documentShouldLock({
          welcomeOpen: document.documentElement.classList.contains('welcome-open'),
          position: style.position,
          overflowY: style.overflowY,
        })
      ) {
        return
      }
      pinViewport({
        scrollY: window.scrollY,
        scrollTo: (x, y) => window.scrollTo(x, y),
        visualViewport: window.visualViewport ? { offsetTop: window.visualViewport.offsetTop } : null,
        document: {
          scrollingElement: document.scrollingElement,
          documentElement: document.documentElement,
          body: document.body,
        },
      })
    }
  }, [onClose])

  return createPortal(
    <div className="backdrop" ref={backdropRef} onClick={onClose} role="presentation">
      <div
        ref={sheetRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="grab" />
        <div className="sheet-top">
          <BackButton label="Back" onClick={onClose} />
        </div>
        <div className="sheet-head">
          <h2>{title}</h2>
          <div className="sheet-actions">
            {extra}
          </div>
        </div>
        <div className="sheet-body">{children}</div>
        {footer ? <div className="sheet-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}

export function HorsePicker({
  horses,
  selected,
  onChange,
}: {
  horses: Horse[]
  selected: string[]
  onChange: (ids: string[]) => void
}) {
  const active = activeHorses(horses)
  if (active.length === 0) {
    return <p className="hint">No animals yet. This stays a whole-barn chore.</p>
  }
  const allOn = active.every((horse) => selected.includes(horse.id))
  return (
    <div className="chips">
      <button
        type="button"
        className={allOn ? 'chip on' : 'chip'}
        onClick={() => onChange(allOn ? [] : active.map((horse) => horse.id))}
      >
        All
      </button>
      {active.map((horse) => {
        const on = selected.includes(horse.id)
        return (
          <button
            type="button"
            key={horse.id}
            className={on ? 'chip on' : 'chip'}
            onClick={() =>
              onChange(on ? selected.filter((id) => id !== horse.id) : [...selected, horse.id])
            }
          >
            <i className="mini" style={{ background: HORSE_COLOR_HEX[horse.color] }} />
            {horse.name}
            {animalType(horse) === 'horse' ? '' : ` · ${animalLabel(horse)}`}
          </button>
        )
      })}
    </div>
  )
}

export function SwitchRow({
  label,
  hint,
  on,
  onChange,
}: {
  label: string
  hint?: string
  on: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <button type="button" className={on ? 'switch on' : 'switch'} aria-pressed={on} onClick={() => onChange(!on)}>
      <span>
        <strong>{label}</strong>
        {hint ? <small>{hint}</small> : null}
      </span>
      <i />
    </button>
  )
}

export function TaskButton({
  item,
  today,
  horses,
  onClick,
}: {
  item: OpenItem
  today: string
  horses: Horse[]
  onClick: () => void
}) {
  const phrase = horsePhrase(item.openHorseIds, horses, item.task.horseIds.length === 0)
  const tag =
    item.when === 'overdue'
      ? 'Overdue'
      : item.when === 'within24h'
        ? 'Within 24 hours'
        : item.when === 'pinned'
          ? 'Added to Today'
          : null
  return (
    <button
      type="button"
      className={`task clay ${item.when === 'overdue' ? 'overdue' : ''} ${item.task.kind === 'extra' ? 'extra' : ''}`}
      onClick={onClick}
    >
      <div className="task-time">
        <strong>{formatTime(item.task.time)}</strong>
        <span>{relativeDay(item.date, today)}</span>
      </div>
      <div className="task-copy">
        <h3>{item.task.title}</h3>
        <p>
          {phrase}
          {item.med ? ` · Day ${item.med.day} of ${item.med.total}` : ''}
          {item.task.kind === 'med' && item.task.dose ? ` · ${item.task.dose}` : ''}
        </p>
        {tag ? <span className={item.when === 'overdue' ? 'tag red' : 'tag'}>{tag}</span> : null}
      </div>
    </button>
  )
}

export function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="back" onClick={onClick}>
      <span aria-hidden="true">‹</span>
      {label}
    </button>
  )
}

/** A full-screen photo. Back closes it and does not change the picture. */
export function PhotoViewer({ src, onClose }: { src: string; onClose: () => void }) {
  return createPortal(
    <div className="note-full" role="dialog" aria-modal="true" aria-label="Photo">
      <BackButton label="Back" onClick={onClose} />
      <img src={src} alt="" />
    </div>,
    document.body,
  )
}
