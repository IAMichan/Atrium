import { Tick } from '@/components/Tick'
import { useEffect, useRef } from 'react'
import { applyFilter, FILTERS, filterOf, withFilter, type Edit, type Filter } from './edits'

const THUMB_PX = 128

/** The middle of the photo with one filter over it. */
function Sample({ photo, filter }: { photo: ImageBitmap; filter: Filter | null }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const side = Math.min(photo.width, photo.height)
    const small = document.createElement('canvas')
    small.width = small.height = THUMB_PX
    small
      .getContext('2d')
      ?.drawImage(
        photo,
        (photo.width - side) / 2,
        (photo.height - side) / 2,
        side,
        side,
        0,
        0,
        THUMB_PX,
        THUMB_PX,
      )
    ctx.clearRect(0, 0, THUMB_PX, THUMB_PX)
    ctx.drawImage(small, 0, 0)
    if (filter) applyFilter(ctx, filter, small)
  }, [photo, filter])
  return <canvas ref={canvas} width={THUMB_PX} height={THUMB_PX} aria-hidden="true" />
}

/** The filters for a photo, each shown on the photo itself. */
export function Filters(props: {
  photo: ImageBitmap
  edits: Edit[]
  onChange: (edits: Edit[]) => void
}) {
  const { photo, edits, onChange } = props
  const now = filterOf(edits)
  return (
    <div className="stage-filters" role="group" aria-label="Filters">
      {[{ id: null, label: 'None' }, ...FILTERS].map(({ id, label }) => (
        <button
          key={label}
          type="button"
          aria-pressed={now === id}
          onClick={() => now !== id && onChange(withFilter(edits, id))}
        >
          <Sample photo={photo} filter={id} />
          {label}
          <Tick />
        </button>
      ))}
    </div>
  )
}
