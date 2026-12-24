import { describe, expect, it } from 'vitest'
import { pickGif } from './giphy'

const at = (name: string): string => `https://media1.giphy.com/media/x/${name}`
const images = {
  original: { url: at('o.gif'), size: '900000', mp4: at('o.mp4'), mp4_size: '90000' },
  downsized: { url: at('d.gif'), size: '500000' },
  fixed_height: { url: at('h.gif'), size: '300000', mp4: at('h.mp4'), mp4_size: '30000' },
}
const huge = String(16 * 1024 * 1024)

describe('pickGif', () => {
  it('takes the original', () => {
    expect(pickGif(images, false)).toBe(at('o.gif'))
    expect(pickGif(images, true)).toBe(at('o.mp4'))
  })
  it('takes a smaller one when the original is huge', () => {
    const big = { ...images, original: { ...images.original, size: huge, mp4_size: huge } }
    expect(pickGif(big, false)).toBe(at('d.gif'))
    expect(pickGif(big, true)).toBe(at('h.mp4'))
  })
  it('has nothing without a version or from another host', () => {
    expect(pickGif(undefined, true)).toBeNull()
    expect(pickGif({ downsized: images.downsized }, true)).toBeNull()
    expect(pickGif({ original: { url: 'https://evil.example/o.gif' } }, false)).toBeNull()
  })
})
