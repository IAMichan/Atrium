import { useState } from 'react'
import { useUpdate } from '@/hooks/useUpdate'
import { noticeVersion, releaseUrl } from '@/lib/update'

/** A small card when a new version waits. It never takes focus and can be put away. */
export function UpdateNotice() {
  const state = useUpdate()
  const [dismissed, setDismissed] = useState<string | null>(null)
  const version = noticeVersion(state)
  const show = version !== null && version !== dismissed
  const ready = state?.status === 'ready'
  return (
    <div role="status" aria-live="polite">
      {show && (
        <div className="update-notice">
          <b>
            Version {version} is {ready ? 'ready' : 'available'}
          </b>
          <a href={releaseUrl(version)} target="_blank" rel="noreferrer">
            What’s new
          </a>
          <div className="update-notice-actions">
            <button type="button" className="btn" onClick={() => setDismissed(version)}>
              Later
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() =>
                void (
                  ready ? window.atrium?.installUpdate() : window.atrium?.openUpdateDownload()
                )?.catch(() => undefined)
              }
            >
              {ready ? 'Restart to update' : 'Download'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
