import type { Ref } from 'react'

/** A field for a code of a few digits, with a box for each that shows a dot. */
export function DigitField({
  ref,
  digits,
  value,
  label,
  invalid,
  busy,
  disabled,
  keypad,
  onChange,
}: {
  ref?: Ref<HTMLInputElement>
  digits: number
  value: string
  label: string
  invalid?: boolean
  /** The code is being checked. */
  busy?: boolean
  disabled?: boolean
  /** The page has keys of its own, so a phone does not have to show its keyboard. */
  keypad?: boolean
  onChange: (value: string) => void
}) {
  return (
    <div className="auth-code">
      <input
        ref={ref}
        type="password"
        inputMode={keypad ? 'none' : 'numeric'}
        pattern="[0-9]*"
        autoComplete="off"
        aria-label={label}
        aria-invalid={invalid}
        value={value}
        readOnly={busy}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, digits))}
        // The boxes show no caret of their own, so typing always goes on at the end.
        onSelect={(e) => {
          const end = e.currentTarget.value.length
          if (e.currentTarget.selectionStart !== end) e.currentTarget.setSelectionRange(end, end)
        }}
      />
      {Array.from({ length: digits }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={i === value.length ? 'next' : i < value.length ? 'full' : undefined}
        />
      ))}
    </div>
  )
}
