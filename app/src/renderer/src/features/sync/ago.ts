import { dateLocale } from '@/lib/i18n'

export const MINUTE = 60_000

/** "just now", "5 minutes ago", "2 hours ago", or the date. */
export function ago(ts: number, now: number): string {
  const d = now - ts
  if (d < MINUTE) return 'just now'
  if (d < 60 * MINUTE) return `${Math.floor(d / MINUTE)} min ago`
  if (d < 24 * 60 * MINUTE) return `${Math.floor(d / (60 * MINUTE))} h ago`
  return new Date(ts).toLocaleDateString(dateLocale)
}
