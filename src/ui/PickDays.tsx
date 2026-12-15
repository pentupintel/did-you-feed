import { useState } from 'react'
import { createPortal } from 'react-dom'
import { formatMonth, localDate, pad, WEEKDAY_LETTERS } from '../domain/dates'
import { BackButton } from './chrome'

function monthCells(year: number, month: number): Array<string | null> {
  const first = new Date(year, month, 1).getDay()
  const count = new Date(year, month + 1, 0).getDate()
  const cells: Array<string | null> = []
  for (let i = 0; i < first; i++) cells.push(null)
  for (let day = 1; day <= count; day++) cells.push(`${year}-${pad(month + 1)}-${pad(day)}`)
  return cells
}

/** Full-screen day picker. Back and Done both keep the days already tapped. */
export function PickDays({
  dates,
  onChange,
  onClose,
  onDone,
}: {
  dates: string[]
  onChange: (dates: string[]) => void
  onClose: () => void
  onDone?: () => void
}) {
  const today = localDate()
  const [cursor, setCursor] = useState(() => {
    const anchor = dates.find((day) => day >= today) ?? dates[0] ?? today
    const [year, month] = anchor.split('-').map(Number)
    return { year: year || new Date().getFullYear(), month: (month || 1) - 1 }
  })
  const picked = new Set(dates)
  const count = dates.length
  const cells = monthCells(cursor.year, cursor.month)

  function toggle(day: string) {
    if (day < today) return
    const next = picked.has(day) ? dates.filter((item) => item !== day) : [...dates, day].sort()
    onChange(next)
  }

  function shift(delta: number) {
    const next = new Date(cursor.year, cursor.month + delta, 1)
    setCursor({ year: next.getFullYear(), month: next.getMonth() })
  }

  return createPortal(
    <div className="low-feed-screen" role="dialog" aria-modal="true" aria-label="Pick days">
      <BackButton label="Back" onClick={onClose} />
      <h1>Pick days</h1>
      <p className="hint">{count === 1 ? '1 day picked' : `${count} days picked`}</p>
      <div className="cal-nav">
        <button type="button" className="icon-btn" onClick={() => shift(-1)} aria-label="Previous month">
          ‹
        </button>
        <strong>{formatMonth(cursor.year, cursor.month)}</strong>
        <button type="button" className="icon-btn" onClick={() => shift(1)} aria-label="Next month">
          ›
        </button>
      </div>
      <div className="cal-grid">
        {WEEKDAY_LETTERS.map((letter, index) => (
          <span key={`${letter}-${index}`} className="cal-dow">
            {letter}
          </span>
        ))}
        {cells.map((day, index) =>
          day ? (
            <button
              type="button"
              key={day}
              className={`cal-day${day === today ? ' is-today' : ''}${picked.has(day) ? ' is-picked' : ''}${day < today ? ' is-past' : ''}`}
              disabled={day < today}
              aria-pressed={picked.has(day)}
              onClick={() => toggle(day)}
            >
              {Number(day.slice(8))}
            </button>
          ) : (
            <span key={`blank-${index}`} className="cal-day blank" />
          ),
        )}
      </div>
      <button type="button" className="btn-red" onClick={onDone ?? onClose}>
        Done
      </button>
    </div>,
    document.body,
  )
}
