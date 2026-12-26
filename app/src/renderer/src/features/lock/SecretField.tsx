import { Eye, EyeOff } from 'lucide-react'
import { useState, type ReactNode, type RefObject } from 'react'
import { isTouch } from '@/lib/screen'
import { DigitField } from './DigitField'
import { Keypad } from './Keypad'

/** Where you type a passcode: boxes for digits, with keys on a touch screen, or a field for any text. */
export function SecretField({
  ref,
  digits,
  value,
  label,
  readable,
  wrong,
  busy,
  disabled,
  onChange,
  onFull,
  onBiometrics,
  children,
}: {
  ref: RefObject<HTMLInputElement | null>
  /** 0 for any text. */
  digits: number
  value: string
  label: string
  /** Not a secret to whoever looks along, such as a recovery code. */
  readable?: boolean
  wrong?: boolean
  busy?: boolean
  disabled?: boolean
  onChange: (value: string) => void
  /** The last digit is there. */
  onFull: (value: string) => void
  onBiometrics?: () => void
  /** What went wrong, right below the field. */
  children?: ReactNode
}) {
  const [shown, setShown] = useState(false)
  const keypad = digits > 0 && isTouch()
  const type = (next: string): void => {
    if (busy || disabled || next === value || next.length > digits) return
    onChange(next)
    if (next.length === digits) onFull(next)
  }
  return (
    <>
      <div className="lock-field" data-wrong={wrong || undefined}>
        {digits > 0 ? (
          <DigitField
            ref={ref}
            {...{ digits, value, label, busy, disabled, keypad }}
            invalid={wrong}
            onChange={type}
          />
        ) : (
          <>
            <input
              ref={ref}
              className="input"
              type={shown || readable ? 'text' : 'password'}
              value={value}
              disabled={busy || disabled}
              placeholder={label}
              aria-label={label}
              aria-invalid={wrong}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              onChange={(e) => onChange(e.target.value)}
            />
            {!readable && (
              <button
                type="button"
                className="icon-btn"
                aria-label={shown ? 'Hide the passcode' : 'Show the passcode'}
                onClick={() => {
                  setShown(!shown)
                  ref.current?.focus()
                }}
              >
                {shown ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            )}
          </>
        )}
      </div>
      <div className="lock-says">{children}</div>
      {keypad && (
        <Keypad
          disabled={busy || disabled}
          empty={!value}
          onKey={(digit) => type(value + digit)}
          onErase={() => type(value.slice(0, -1))}
          onBiometrics={onBiometrics}
        />
      )}
    </>
  )
}
