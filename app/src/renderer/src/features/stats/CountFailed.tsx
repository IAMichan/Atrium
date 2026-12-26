/** In the place of the numbers when the core could not count them. */
export function CountFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="count-failed">
      <p role="alert">Could not count your messages.</p>
      <button type="button" className="btn" onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}
