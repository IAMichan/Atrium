import { useEffect, useState } from 'react'
import { getClient } from '@/api/session'
import type { Attachment } from '@/api/types'
import { readerName } from '@/lib/files'
import { stageOf } from '../viewer/kind'
import { isHeic } from './fileType'
import { srcOf } from './save'
import { VideoPoster } from './VideoPoster'

/** How wide the card of a file is, see .file in thread.css. */
const WIDTH = 300
/** The core takes no larger poster. */
const POSTER_BYTES = 1_000_000

/** Files without a picture after all, such as a PDF with a password: not tried again. */
const without = new Set<string>()

/** What a file can show of itself in its card. */
export function previewOf(a: Attachment): 'image' | 'video' | 'pdf' | null {
  if (a.state || a.kind !== 'file' || isHeic(a) || without.has(a.url)) return null
  const stage = stageOf(a)
  if (stage === 'image' || stage === 'video') return stage
  return stage === 'document' && /\.pdf$/i.test(readerName(a.name, a.name, a.mime) ?? '')
    ? 'pdf'
    : null
}

/** The first page of a PDF, or the photo or video that was sent as a file, on top of its card. */
export function FilePreview({
  attachment: a,
  kind,
  onNone,
}: {
  attachment: Attachment
  kind: 'image' | 'video' | 'pdf'
  /** There is no picture: the card goes on without it. */
  onNone: () => void
}) {
  const none = (): void => {
    without.add(a.url)
    onNone()
  }
  return (
    <span className="file-preview" data-kind={kind} aria-hidden="true">
      {kind === 'video' ? (
        <VideoPoster attachment={a} width={WIDTH} onError={none} />
      ) : kind === 'pdf' ? (
        <PdfPage key={a.url} attachment={a} onNone={none} />
      ) : (
        <img src={srcOf(a, WIDTH)} alt="" loading="lazy" draggable={false} onError={none} />
      )}
    </span>
  )
}

/** The page that was kept by the core, and else it is drawn here and handed to the core. */
function PdfPage({ attachment: a, onNone }: { attachment: Attachment; onNone: () => void }) {
  const local = a.url.startsWith('blob:')
  const [draw, setDraw] = useState(local)
  const [drawn, setDrawn] = useState('')
  useEffect(() => {
    if (!draw) return
    let live = true
    let shown = ''
    import('@/lib/pdfPage')
      .then(({ firstPage }) => firstPage(srcOf(a)))
      .then(
        (jpeg) => {
          // Without it the next time draws the page again, which is all that goes wrong.
          if (!local && jpeg.size <= POSTER_BYTES)
            getClient()
              .setPoster(a.id, jpeg)
              .catch(() => undefined)
          if (live) setDrawn((shown = URL.createObjectURL(jpeg)))
        },
        () => live && onNone(),
      )
    return () => {
      live = false
      if (shown) URL.revokeObjectURL(shown)
    }
    // Once for each file; the card is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draw])
  if (drawn) return <img src={drawn} alt="" draggable={false} />
  if (draw) return null
  return (
    <img
      src={srcOf(a, WIDTH)}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setDraw(true)}
    />
  )
}
