import type { PastureFilter } from '../domain/pastures'

/** All, each pasture, and "No pasture". Wraps to a second line instead of scrolling sideways. */
export function PastureFilterBar({
  choices,
  value,
  onChange,
}: {
  choices: { key: PastureFilter; label: string }[]
  value: PastureFilter
  onChange: (next: PastureFilter) => void
}) {
  return (
    <div className="pasture-filter" role="group" aria-label="Show one pasture">
      {choices.map((choice) => (
        <button
          type="button"
          key={choice.key}
          className={value === choice.key ? 'chip on' : 'chip'}
          aria-pressed={value === choice.key}
          onClick={() => onChange(choice.key)}
        >
          {choice.label}
        </button>
      ))}
    </div>
  )
}
