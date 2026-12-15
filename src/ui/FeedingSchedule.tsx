import { useEffect, useState } from 'react'
import { FEED_DAY_LABELS, isScheduleFeeding, scheduleFromTasks, withDifferentDays, type FeedingSchedule } from '../data/feedingTimes'
import { formatTime } from '../domain/dates'
import type { Task } from '../domain/types'
import { repeatKey } from '../data/taskDedupe'

export function FeedingScheduleSection({
  tasks,
  canWrite,
  canDelete = false,
  onSave,
}: {
  tasks: Task[]
  canWrite: boolean
  canDelete?: boolean
  onSave: (next: FeedingSchedule) => Promise<void>
}) {
  const key = tasks
    .filter(isScheduleFeeding)
    .map((task) => `${task.id}|${task.time}|${repeatKey(task.repeat)}|${task.deletedAt ?? ''}`)
    .join(';')
  const [value, setValue] = useState(() => scheduleFromTasks(tasks))
  const [error, setError] = useState('')
  useEffect(() => {
    setValue(scheduleFromTasks(tasks))
  }, [key])
  return (
    <>
      {error ? <p className="hint warn">{error}</p> : null}
      <FeedingScheduleEditor
        value={value}
        canWrite={canWrite}
        canDelete={canDelete}
        onChange={(next) => {
          setValue(next)
          if (!canWrite) return
          setError('')
          void onSave(next).catch((caught: unknown) => {
            setError(caught instanceof Error ? caught.message : 'Could not save the feeding schedule.')
          })
        }}
      />
    </>
  )
}

export function FeedingScheduleEditor({
  value,
  onChange,
  canWrite,
  canDelete = false,
}: {
  value: FeedingSchedule
  onChange: (next: FeedingSchedule) => void
  canWrite: boolean
  canDelete?: boolean
}) {
  return (
    <div className="feed-schedule">
      <button
        type="button"
        className={value.differentDays ? 'switch on' : 'switch'}
        aria-pressed={value.differentDays}
        disabled={!canWrite}
        onClick={() => onChange(withDifferentDays(value, !value.differentDays))}
      >
        <span>
          <strong>Different on some days</strong>
          <small>{value.differentDays ? 'Each day has its own times' : 'Same times every day'}</small>
        </span>
        <i />
      </button>
      {value.differentDays ? (
        value.byDay.map((times, day) => (
          <DayTimes
            key={FEED_DAY_LABELS[day]}
            label={FEED_DAY_LABELS[day] ?? 'Day'}
            times={times}
            canWrite={canWrite}
            canDelete={canDelete}
            onChange={(next) => {
              const byDay = value.byDay.map((row) => row.slice())
              byDay[day] = next
              onChange({ ...value, byDay })
            }}
          />
        ))
      ) : (
        <DayTimes
          label="Every day"
          times={value.everyday}
          canWrite={canWrite}
          canDelete={canDelete}
          named={['Morning', 'Evening']}
          onChange={(everyday) => onChange({ ...value, everyday })}
        />
      )}
    </div>
  )
}

function DayTimes({
  label,
  times,
  canWrite,
  canDelete = false,
  named = [],
  onChange,
}: {
  label: string
  times: string[]
  canWrite: boolean
  canDelete?: boolean
  named?: string[]
  onChange: (next: string[]) => void
}) {
  const [confirm, setConfirm] = useState<number | null>(null)
  if (!canWrite) {
    return (
      <div className="feed-day">
        <p className="feed-day-label">{label}</p>
        <p>{times.length === 0 ? 'No feeding' : times.map((time) => formatTime(time)).join(', ')}</p>
      </div>
    )
  }
  return (
    <div className="feed-day">
      <p className="feed-day-label">{label}</p>
      {times.map((time, index) => (
        <label className="field-wrap" key={`${label}-${index}`}>
          <span>{named[index] ?? 'Feeding'}</span>
          <span className="pill-row">
            <input
              className="field"
              type="time"
              value={time}
              aria-label={`${label} ${named[index] ?? 'feeding'} ${index + 1}`}
              onChange={(event) => {
                const next = times.slice()
                next[index] = event.target.value
                onChange(next)
              }}
            />
            {canDelete ? (
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove ${label} time ${index + 1}`}
                onClick={() => setConfirm(index)}
              >
                ×
              </button>
            ) : null}
          </span>
          {canDelete && confirm === index ? (
            <span className="feed-card-actions">
              <button type="button" className="btn-quiet" onClick={() => setConfirm(null)}>
                Back
              </button>
              <button
                type="button"
                className="btn-quiet"
                onClick={() => {
                  onChange(times.filter((_, item) => item !== index))
                  setConfirm(null)
                }}
              >
                Remove
              </button>
            </span>
          ) : null}
        </label>
      ))}
      <button type="button" className="btn-quiet" onClick={() => onChange([...times, '12:00'])}>
        Add a whole-barn time
      </button>
    </div>
  )
}
