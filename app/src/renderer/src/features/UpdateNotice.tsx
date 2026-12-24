import { useState } from 'react'
import { Logo } from '@/components/Logo'
import { useUpdate } from '@/hooks/useUpdate'
import { REPO_URL } from '@/lib/app'
import { formatBuild } from '@/lib/time'
import { noticeVersion, releaseUrl } from '@/lib/update'
import { isWebVersion } from '@/lib/web'
import { reloadPage, useWebUpdate } from '@/lib/webUpdate'

/** A small card when a new version waits. It never takes focus and can be put away. */
export const UpdateNotice = isWebVersion ? WebUpdateNotice : AppUpdateNotice

function AppUpdateNotice() {
  const state = useUpdate()
  const version = noticeVersion(state)
  const ready = state?.status === 'ready'
  return (
    <Notice
      id={version}
      title={ready ? 'A new version is ready' : 'There is a new version of Atrium'}
      detail={`Version ${version}`}
      news={releaseUrl(version ?? '')}
      action={ready ? 'Restart to update' : 'Download'}
      run={() =>
        void (ready ? window.atrium?.installUpdate() : window.atrium?.openUpdateDownload())?.catch(
          () => undefined,
        )
      }
    />
  )
}

/** The same for the browser version, which only has to start again. */
function WebUpdateNotice() {
  const next = useWebUpdate((s) => (s.quiet ? null : s.next))
  const [busy, setBusy] = useState(false)
  return (
    <Notice
      id={next?.id ?? null}
      title="There is a new version of Atrium"
      detail={next && `Version of ${formatBuild(next.at)}`}
      news={`${REPO_URL}/releases`}
      action="Update now"
      busy={busy}
      run={() => {
        setBusy(true)
        void reloadPage()
      }}
    />
  )
}

interface NoticeProps {
  /** The version it is about; null when there is none. */
  id: string | null
  title: string
  detail: string | null
  /** The page with what changed. */
  news: string
  action: string
  busy?: boolean
  run: () => void
}

function Notice({ id, title, detail, news, action, busy = false, run }: NoticeProps) {
  const [dismissed, setDismissed] = useState<string | null>(null)
  return (
    <div role="status" aria-live="polite">
      {id !== null && id !== dismissed && (
        <div className="update-notice">
          <div className="update-notice-head">
            <Logo size={36} />
            <div className="update-notice-text">
              <b>{title}</b>
              <span>{detail}</span>
              <a href={news} target="_blank" rel="noreferrer">
                What’s new
              </a>
            </div>
          </div>
          <div className="update-notice-actions">
            <button type="button" className="btn" disabled={busy} onClick={() => setDismissed(id)}>
              Later
            </button>
            <button type="button" className="btn primary" disabled={busy} onClick={run}>
              {busy && <span className="spinner" aria-hidden="true" />}
              {action}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
