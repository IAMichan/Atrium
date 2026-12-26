import { describe, expect, it } from 'vitest'
import { STICKER_PACK, stickerSrc } from './stickerPack'

describe('sticker pack', () => {
  it('has sixteen stickers with their own ids and names', () => {
    expect(STICKER_PACK).toHaveLength(16)
    expect(new Set(STICKER_PACK.map((s) => s.id)).size).toBe(16)
    expect(STICKER_PACK.every((s) => s.label.trim() !== '')).toBe(true)
  })

  it('draws every sticker as a whole, self-contained SVG', () => {
    for (const s of STICKER_PACK) {
      expect(s.svg.trim()).toMatch(/^<svg [^>]*viewBox="0 0 512 512"[\s\S]*<\/svg>$/)
      expect(s.svg, s.id).not.toMatch(/undefined|NaN/)
      // Every group is closed.
      expect(s.svg.match(/<g[ >]/g)?.length ?? 0).toBe(s.svg.match(/<\/g>/g)?.length ?? 0)
      // Nothing is fetched: no links to other files or sites.
      expect(s.svg).not.toMatch(/href|url\((?!#)/)
      expect(stickerSrc(s)).toMatch(/^data:image\/svg\+xml/)
    }
  })
})
