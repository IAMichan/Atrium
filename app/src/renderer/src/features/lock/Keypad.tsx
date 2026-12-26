import { Delete, ScanFace } from 'lucide-react'
import { biometricsName } from '@/lib/biometrics'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

/** The keys for a code of digits on a touch screen, with the face or finger of the person beside the 0. */
export function Keypad({
  disabled,
  empty,
  onKey,
  onErase,
  onBiometrics,
}: {
  disabled?: boolean
  /** Nothing to erase yet. */
  empty: boolean
  onKey: (digit: string) => void
  onErase: () => void
  onBiometrics?: () => void
}) {
  const key = (digit: string) => (
    <button key={digit} type="button" disabled={disabled} onClick={() => onKey(digit)}>
      {digit}
    </button>
  )
  return (
    // The field keeps the focus, so that a keyboard that is there works as well.
    <div className="keypad" onMouseDown={(e) => e.preventDefault()}>
      {KEYS.map(key)}
      {onBiometrics ? (
        <button
          type="button"
          className="bio"
          aria-label={`Unlock with ${biometricsName()}`}
          onClick={onBiometrics}
        >
          <ScanFace size={26} aria-hidden="true" />
        </button>
      ) : (
        <span />
      )}
      {key('0')}
      <button
        type="button"
        className="plain"
        aria-label="Erase the last digit"
        disabled={disabled || empty}
        onClick={onErase}
      >
        <Delete size={24} aria-hidden="true" />
      </button>
    </div>
  )
}
