import type { Ref } from 'react'

/** A field for a code of a few digits, with a box for each. A phone shows its keys with numbers. */
export function DigitField({
  ref,
  digits,
  value,
  label,
  invalid,
  disabled,
  onChange,
  onFull,
  first,
}: {
  ref?: Ref<HTMLInputElement>
  digits: number
  value: string
  label: string
  invalid?: boolean
  disabled?: boolean
  onChange: (value: string) => void
  /** The last digit is there. */
  onFull?: (value: string) => void
  /** A dialog starts here. */
  first?: boolean
}) {
  return (
    <span className="digits" data-disabled={disabled || undefined}>
      <input
        ref={ref}
        data-autofocus={first ? '' : undefined}
        type="password"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        aria-label={label}
        aria-invalid={invalid}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const next = e.target.value.replace(/\D/g, '').slice(0, digits)
          if (next === value) return
          onChange(next)
          if (next.length === digits) onFull?.(next)
        }}
      />
      {Array.from({ length: digits }, (_, i) => (
        <span
          key={i}
          className="digit"
          aria-hidden="true"
          data-filled={i < value.length || undefined}
          data-next={i === Math.min(value.length, digits - 1) || undefined}
        />
      ))}
    </span>
  )
}
