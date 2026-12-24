import { useEffect } from 'react'
import { openShared } from '@/lib/sharedIn'

/** Takes what a person shares from other programs of this computer. Only in the main window. */
export function SharedIn(): null {
  useEffect(
    () =>
      window.atrium?.onShared?.(({ files, problem }) =>
        openShared({
          files: files.map((f) => new File([f.data], f.name, { type: f.type })),
          problem,
        }),
      ),
    [],
  )
  return null
}
