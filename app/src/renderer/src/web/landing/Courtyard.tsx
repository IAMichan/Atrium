import { useEffect, useRef } from 'react'
import { draw } from './scene'

/** The view behind the arches by itself. It only moves while somebody can see it. */
export function Courtyard() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current
    const g = el?.getContext('2d', { alpha: false })
    if (!el || !g) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let frame = 0
    let seen = false
    const paint = (at: number): void => {
      const [width, height] = [el.clientWidth, el.clientHeight]
      const sharp = Math.min(window.devicePixelRatio || 1, 1.75)
      const [w, h] = [Math.round(width * sharp), Math.round(height * sharp)]
      if (el.width !== w || el.height !== h) [el.width, el.height] = [w, h]
      g.setTransform(sharp, 0, 0, sharp, 0, 0)
      const night = document.documentElement.dataset.theme === 'dark'
      draw(g, { width, height, walked: 1, time: at / 1000, lookX: 0, lookY: 0, night })
      if (seen && !still) frame = requestAnimationFrame(paint)
    }
    const again = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(paint)
    }
    const watch = new IntersectionObserver(([entry]) => {
      seen = !!entry?.isIntersecting
      if (seen) again()
    })
    watch.observe(el)
    const size = new ResizeObserver(again)
    size.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
      size.disconnect()
    }
  }, [])
  return <canvas ref={canvas} aria-hidden="true" />
}
