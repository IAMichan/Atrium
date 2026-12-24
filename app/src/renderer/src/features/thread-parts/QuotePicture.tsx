import { useState } from 'react'
import type { Attachment } from '@/api/types'
import { isPicture, srcOf } from './save'
import { VideoPoster } from './VideoPoster'

const WIDTH = 44

/** The photo, video or sticker that an answer is about, small. Nothing when it is not here. */
export function QuotePicture({ attachment: a }: { attachment: Attachment }) {
  const [broken, setBroken] = useState(false)
  if (broken || a.state || !a.url) return null
  const fail = (): void => setBroken(true)
  if (a.kind === 'video')
    return <VideoPoster attachment={a} width={WIDTH} className="quote-pic" onError={fail} />
  if (!isPicture(a)) return null
  return (
    <img
      className="quote-pic"
      src={srcOf(a, WIDTH)}
      alt=""
      loading="lazy"
      draggable={false}
      onError={fail}
    />
  )
}
