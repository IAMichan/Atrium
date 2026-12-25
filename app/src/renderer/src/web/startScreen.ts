/**
 * What a phone shows while it opens Atrium from the home screen, before there is a page. Android and
 * computers take the colour of the manifest, an iPhone or iPad a picture of exactly its own size.
 * The build makes both (vite.browser.config.mts).
 */

/** Screens of iPhones and iPads in pixels, upright. Zoomed displays have other sizes and get none. */
export const SCREENS = [
  // iPhone
  '750x1334',
  '828x1792',
  '1080x2340',
  '1125x2436',
  '1170x2532',
  '1179x2556',
  '1206x2622',
  '1242x2208',
  '1242x2688',
  '1260x2736',
  '1284x2778',
  '1290x2796',
  '1320x2868',
  '1398x2034',
  '1878x2670',
  // iPad
  '1488x2266',
  '1512x2316',
  '1536x2048',
  '1620x2160',
  '1640x2360',
  '1668x2224',
  '1668x2388',
  '1668x2420',
  '2048x2732',
  '2064x2752',
]

/** The colours of the pictures: the standard page, light and dark (styles/tokens.css). */
export const PICTURE = { light: '#ffffff', dark: '#0f1115' }

const turned = (size: string): string => size.split('x').reverse().join('x')

/** The sizes of the pictures for a screen. Only wide screens are used on their side from the start. */
export function sizesOf(screen: string): { portrait: string; landscape?: string } {
  const [w = 1, h = 1] = screen.split('x').map(Number)
  return { portrait: screen, ...(h / w < 1.6 && { landscape: turned(screen) }) }
}

/** The whole picture is in its name, so that needs no sum of its content. */
export const pictureFile = (scheme: 'light' | 'dark', size: string): string =>
  `assets/start-${PICTURE[scheme].slice(1)}-${size}.png`

/**
 * Points to the manifest with this colour. An installed Atrium takes over the colour later, by
 * itself. A colour without a manifest of its own gets the standard one of light or dark.
 */
export function followManifest(bg: string, scheme: 'light' | 'dark'): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
  const colours = link?.dataset.colours?.split(' ')
  if (!link || !colours) return // the page of the development server
  const wanted = [bg, PICTURE[scheme]].map((c) =>
    // The build shortens #000000 to #000.
    c
      .toLowerCase()
      .slice(1)
      .replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3'),
  )
  const colour = wanted.find((c) => colours.includes(c))
  const href = link.getAttribute('href') ?? ''
  const next = href.replace(/\w+(?=\.webmanifest$)/, colour ?? '$&')
  if (next !== href) link.setAttribute('href', next)
}

/** For "Add to Home Screen" on an iPhone or iPad, which keeps the picture of that moment. */
export function followPicture(scheme: 'light' | 'dark'): void {
  const pixels = [screen.width, screen.height].map((n) => Math.round(n * devicePixelRatio))
  const size = pixels.sort((a, b) => a - b).join('x')
  if (!SCREENS.includes(size)) return
  for (const [side, dimensions] of Object.entries(sizesOf(size))) {
    const media = `(orientation: ${side})`
    const known = [
      ...document.querySelectorAll<HTMLLinkElement>('link[rel="apple-touch-startup-image"]'),
    ]
    const link = known.find((l) => l.media === media) ?? document.createElement('link')
    link.rel = 'apple-touch-startup-image'
    link.media = media
    link.href = `/${pictureFile(scheme, dimensions)}`
    if (!link.isConnected) document.head.append(link)
  }
}
