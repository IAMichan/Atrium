import { ChevronLeft, ChevronRight, File as FileIcon, Play, Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { render } from './edits'
import { OnceMark } from './OnceMark'
import type { PendingFile } from './pendingFile'

const THUMB_PX = 112

/** The small picture of a changed photo; null as long as there is nothing changed. */
function useChanged({ file, edits }: PendingFile): string | null {
  const { now } = edits
  const [made, setMade] = useState<{ of: typeof now; url: string } | null>(null)
  useEffect(() => {
    if (now.length === 0) return
    let alive = true
    createImageBitmap(file).then(
      (photo) => {
        if (alive) {
          const full = render(photo, now)
          const scale = Math.min(1, THUMB_PX / Math.min(full.width, full.height))
          const small = document.createElement('canvas')
          small.width = Math.max(1, Math.round(full.width * scale))
          small.height = Math.max(1, Math.round(full.height * scale))
          small.getContext('2d')?.drawImage(full, 0, 0, small.width, small.height)
          setMade({ of: now, url: small.toDataURL() })
        }
        photo.close()
      },
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [file, now])
  // The one before stays until the next is there.
  return now.length > 0 ? (made?.url ?? null) : null
}

function Thumb(props: {
  item: PendingFile
  active: boolean
  onPick: () => void
  onRemove: () => void
}) {
  const { item, active, onPick, onRemove } = props
  const [broken, setBroken] = useState(false)
  const changed = useChanged(item)
  const { name, type } = item.file
  return (
    <li className="strip-file">
      <button
        type="button"
        className="strip-thumb"
        aria-label={name}
        title={name}
        aria-current={active || undefined}
        onClick={onPick}
      >
        {!item.preview || broken ? (
          <FileIcon size={18} aria-hidden="true" />
        ) : type.startsWith('video/') ? (
          <>
            <video src={item.preview} muted preload="metadata" onError={() => setBroken(true)} />
            <Play size={16} fill="currentColor" aria-hidden="true" />
          </>
        ) : (
          <img src={changed ?? item.preview} alt="" onError={() => setBroken(true)} />
        )}
        {item.once && <OnceMark />}
      </button>
      <button
        type="button"
        className="strip-remove"
        aria-label={`Remove ${name}`}
        title="Remove"
        onClick={onRemove}
      >
        <X size={12} />
      </button>
    </li>
  )
}

/** The files that go out, in their order, with room for more. The field is the caption of one. */
export function Strip(props: {
  files: PendingFile[]
  active: PendingFile
  onPick: (file: PendingFile) => void
  onRemove: (file: PendingFile) => void
  onMove: (file: PendingFile, delta: -1 | 1) => void
  /** Without it there is a button for more files elsewhere. */
  onAdd?: () => void
}) {
  const { files, active, onPick, onRemove, onMove, onAdd } = props
  const at = files.indexOf(active)
  return (
    <div className="strip-files">
      {files.length > 1 && (
        <button
          type="button"
          className="mini-btn"
          disabled={at === 0}
          aria-label={`Move ${active.file.name} earlier`}
          title="Move earlier"
          onClick={() => onMove(active, -1)}
        >
          <ChevronLeft size={16} />
        </button>
      )}
      <ul aria-label="Files to send">
        {files.map((item) => (
          <Thumb
            key={item.id}
            item={item}
            active={item === active}
            onPick={() => onPick(item)}
            onRemove={() => onRemove(item)}
          />
        ))}
        {onAdd && (
          <li>
            <button
              type="button"
              className="strip-thumb strip-add"
              aria-label="Add files"
              title="Add files"
              onClick={onAdd}
            >
              <Plus size={18} />
            </button>
          </li>
        )}
      </ul>
      {files.length > 1 && (
        <button
          type="button"
          className="mini-btn"
          disabled={at === files.length - 1}
          aria-label={`Move ${active.file.name} later`}
          title="Move later"
          onClick={() => onMove(active, 1)}
        >
          <ChevronRight size={16} />
        </button>
      )}
    </div>
  )
}
