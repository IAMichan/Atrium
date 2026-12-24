/**
 * Takes the parts out of a link that only tell a site who clicked it and where they came from.
 * What makes the link work stays as it was typed. Pure, no DOM.
 */

/** Names that follow people on any site. */
const EVERYWHERE = new Set([
  'fbclid',
  'gclid',
  'gclsrc',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'twclid',
  'ttclid',
  'yclid',
  'ysclid',
  'li_fat_id',
  'igshid',
  'igsh',
  'mibextid',
  'mc_cid',
  'mc_eid',
  'mkt_tok',
  '_hsenc',
  '_hsmi',
  '__hssc',
  '__hstc',
  '__hsfp',
  'hsctatracking',
  '_openstat',
  'oly_anon_id',
  'oly_enc_id',
  'vero_id',
  'vero_conv',
  'wickedid',
  'rb_clickid',
  's_cid',
  'srsltid',
  '_ga',
  '_gl',
  'ref_src',
  'ref_url',
])

const PREFIXES = ['utm_', 'pk_', 'mtm_']

/** Names that mean something else elsewhere, such as `t` for the moment in a video. */
const BY_SITE: [RegExp, string[]][] = [
  [/(^|\.)(youtube\.com|youtu\.be)$/, ['si', 'pp']],
  [/(^|\.)spotify\.com$/, ['si', 'nd']],
  [/(^|\.)(twitter\.com|x\.com)$/, ['s', 't']],
  [/(^|\.)linkedin\.com$/, ['trk', 'trackingid', 'refid', 'lipi']],
  [/(^|\.)tiktok\.com$/, ['_r', '_t', 'is_from_webapp', 'sender_device']],
  [
    /(^|\.)amazon\.[a-z.]+$/,
    ['ref_', 'pd_rd_i', 'pd_rd_r', 'pd_rd_w', 'pd_rd_wg', 'pf_rd_p', 'pf_rd_r'],
  ],
]

function follows(name: string, host: string): boolean {
  if (EVERYWHERE.has(name) || PREFIXES.some((p) => name.startsWith(p))) return true
  return BY_SITE.some(([site, names]) => site.test(host) && names.includes(name))
}

function nameOf(part: string): string {
  const raw = part.split('=')[0] ?? ''
  try {
    return decodeURIComponent(raw).toLowerCase()
  } catch {
    return raw.toLowerCase()
  }
}

/** The link without what follows people. A link with nothing of that comes back unchanged. */
export function cleanUrl(href: string): string {
  const at = href.indexOf('?')
  if (at < 0) return href
  const hashAt = href.indexOf('#')
  // A question mark after the # belongs to the page, not to the address.
  if (hashAt >= 0 && hashAt < at) return href
  let host: string
  try {
    const url = new URL(href)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return href
    host = url.hostname.toLowerCase()
  } catch {
    return href
  }
  const end = hashAt < 0 ? href.length : hashAt
  const parts = href.slice(at + 1, end).split('&')
  const kept = parts.filter((part) => !follows(nameOf(part), host))
  if (kept.length === parts.length) return href
  return href.slice(0, at) + (kept.length > 0 ? `?${kept.join('&')}` : '') + href.slice(end)
}

const LINK = /https?:\/\/[^\s<>"']+/gi
/** What ends a sentence, or closes brackets around a link, is not part of the link. */
const AFTER = /[.,;:!?)\]}]+$/

/** A text with every link in it cleaned. */
export function cleanLinks(text: string): string {
  return text.replace(LINK, (found) => {
    const after = AFTER.exec(found)?.[0] ?? ''
    const link = after ? found.slice(0, -after.length) : found
    return cleanUrl(link) + after
  })
}
