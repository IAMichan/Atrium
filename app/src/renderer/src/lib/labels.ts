import type { Label } from '@/api/types'

export const LABEL_COLORS = [
  '#0EA5E9',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#EC4899',
  '#4F46E5',
  '#8B5CF6',
  '#64748B',
]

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
