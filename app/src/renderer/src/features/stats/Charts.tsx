import type { Stats } from '@/api/types'
import { t } from '@/lib/i18n'
import { allMonths, monthText, num, share } from '@/lib/stats'

/** Your part and that of the others, as one bar with both numbers beside it. */
export function SplitBar({ mine, total, other }: { mine: number; total: number; other: string }) {
  return (
    <div className="split">
      <div className="split-bar" aria-hidden="true">
        <i className="me" style={{ flexGrow: mine }} />
        <i className="them" style={{ flexGrow: total - mine }} />
      </div>
      <div className="split-words">
        <span className="key-me">
          You <b>{num(mine)}</b> ({share(mine, total)}%)
        </span>
        <span className="key-them">
          <span className="truncate">{other}</span> <b>{num(total - mine)}</b>
        </span>
      </div>
    </div>
  )
}

/** Messages per month. At most the last 24, so each stays wide enough to point at. */
export function MonthBars({ months }: { months: Stats['months'] }) {
  const list = allMonths(months).slice(-24)
  const most = Math.max(1, ...list.map((m) => m.total))
  const peak = list.findIndex((m) => m.total === most)
  if (list.length < 2) return null
  return (
    <figure className="bars">
      <figcaption>Messages per month</figcaption>
      <ol>
        {list.map((m, i) => (
          <li
            key={m.month}
            data-tip={`${monthText(m.month)} ${m.month.slice(0, 4)}: ${num(m.total)}`}
            tabIndex={0}
            aria-label={`${monthText(m.month)} ${m.month.slice(0, 4)}: ${num(m.total)}`}
          >
            <i
              className={i === peak ? 'peak' : undefined}
              style={{ height: `${(m.total / most) * 100}%` }}
            />
          </li>
        ))}
      </ol>
      <div className="bars-ends" aria-hidden="true">
        <span>{`${monthText(list[0]!.month)} ${list[0]!.month.slice(0, 4)}`}</span>
        <span>{`${monthText(list.at(-1)!.month)} ${list.at(-1)!.month.slice(0, 4)}`}</span>
      </div>
    </figure>
  )
}

export function HourBars({ hours }: { hours: number[] }) {
  const most = Math.max(1, ...hours)
  const peak = hours.indexOf(most)
  return (
    <figure className="bars">
      <figcaption>Hour of the day</figcaption>
      <ol>
        {hours.map((n, hour) => (
          <li
            key={hour}
            data-tip={`${hour}:00: ${num(n)}`}
            tabIndex={0}
            aria-label={`${hour}:00: ${num(n)}`}
          >
            <i
              className={hour === peak ? 'peak' : undefined}
              style={{ height: `${(n / most) * 100}%` }}
            />
          </li>
        ))}
      </ol>
      <div className="bars-ends" aria-hidden="true">
        <span>0:00</span>
        <span>{t('{0}:00 is the top', peak)}</span>
        <span>23:00</span>
      </div>
    </figure>
  )
}
