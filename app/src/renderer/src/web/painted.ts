/** Longer than a frame of a slow phone. A page that nobody sees gets no frames at all. */
const AT_MOST = 200

/**
 * Resolves once the browser has drawn what is on the page now. Reading the app keeps a phone busy for
 * long, and until that is done nothing is drawn, also not what was there before it.
 */
export const painted = (): Promise<void> =>
  new Promise((resolve) => {
    if (document.visibilityState !== 'visible') return resolve()
    const timer = setTimeout(resolve, AT_MOST)
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(timer)
        resolve()
      }),
    )
  })
