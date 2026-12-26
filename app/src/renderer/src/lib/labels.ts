import type { Label } from '@/api/types'

/** The colours of labels and mailboxes. The name is what a screen reader says. */
const COLORS = [
  { hex: '#0EA5E9', label: 'Blue' },
  { hex: '#10B981', label: 'Green' },
  { hex: '#F59E0B', label: 'Amber' },
  { hex: '#EF4444', label: 'Red' },
  { hex: '#EC4899', label: 'Pink' },
  { hex: '#4F46E5', label: 'Indigo' },
  { hex: '#8B5CF6', label: 'Purple' },
  { hex: '#64748B', label: 'Grey' },
]

export const LABEL_COLORS = COLORS.map((c) => c.hex)

export const colorName = (hex: string): string =>
  COLORS.find((c) => c.hex === hex)?.label ?? 'Your own colour'

const minutes = (clock: string): number => {
  const [h = 0, m = 0] = clock.split(':').map(Number)
  return h * 60 + m
}

/** True while the chats of a label stay out of sight and make no noise. */
export function isLabelQuiet(label: Label, now: number): boolean {
  if ((label.snoozed_until ?? 0) > now) return true
  const hours = label.hours
  if (!hours) return false
  const date = new Date(now)
  const at = date.getHours() * 60 + date.getMinutes()
  const [from, to] = [minutes(hours.from), minutes(hours.to)]
  const day = date.getDay()
  if (from < to) return !(hours.days.includes(day) && at >= from && at < to)
  // Past midnight: the part after 00:00 belongs to the day before.
  const evening = hours.days.includes(day) && at >= from
  const night = hours.days.includes((day + 6) % 7) && at < to
  return !(evening || night)
}

export function labelsOf(ids: string[], labels: Record<string, Label>): Label[] {
  return ids
    .flatMap((id) => labels[id] ?? [])
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
}
