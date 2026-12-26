import { X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import type { TalkStats, YearStats } from '@/api/types'
import { Avatar } from '@/components/Avatar'
import { displayName } from '@/lib/files'
import { trapTab } from '@/lib/focusTrap'
import { t } from '@/lib/i18n'
import {
  atNight,
  dayText,
  fastest,
  lengthText,
  longestStreak,
  num,
  replyText,
  share,
  topIndex,
} from '@/lib/stats'
import { HourBars, MonthBars } from './Charts'

interface Slide {
  id: string
  /** The small line on top, the big one, and what follows. */
  kicker: ReactNode
  big: ReactNode
  rest?: ReactNode
}

/** A paperback novel; long enough to picture. */
const BOOK_WORDS = 80_000

function build(s: YearStats): Slide[] {
  const { all, people, groups } = s
  const when = s.year === 0 ? t('In all these years') : t('In {0}', s.year)
  const out: Slide[] = [
    {
      id: 'total',
      kicker: when,
      big: num(all.total),
      rest: t(
        'messages went back and forth, with {0} people and in {1} groups.',
        num(s.people_count),
        num(s.group_count),
      ),
    },
  ]
  const books = all.my_words / BOOK_WORDS
  out.push({
    id: 'mine',
    kicker: t('You wrote'),
    big: num(all.my_words),
    rest: `${t('words in {0} messages.', num(all.mine))} ${
      books >= 1.5
        ? t('That is about {0} novels.', num(Math.round(books)))
        : books >= 0.7
          ? t('That is about one novel.')
          : ''
    }`,
  })
  const first = people[0]
  if (first) {
    out.push({
      id: 'first',
      kicker: t('Nobody more than'),
      big: <Person of={first} size={96} />,
      rest: t(
        '{0} messages. {1}% of them came from you.',
        num(first.total),
        share(first.mine, first.total),
      ),
    })
  }
  if (people.length >= 3)
    out.push({ id: 'top', kicker: t('Your top five'), big: <Top list={people} /> })
  if (groups.length >= 1) {
    out.push({
      id: 'groups',
      kicker: t('The loudest groups'),
      big: <Top list={groups} />,
    })
  }
  if (all.busiest.count > 0) {
    out.push({
      id: 'day',
      kicker: t('Your busiest day'),
      big: <span className="wr-day">{dayText(all.busiest.day)}</span>,
      rest: t('{0} messages on one day.', num(all.busiest.count)),
    })
  }
  const hour = topIndex(all.hours)
  if (hour >= 0) {
    const night = atNight(all)
    out.push({
      id: 'hour',
      kicker: t('Your hour'),
      big: `${hour}:00`,
      rest: (
        <>
          <HourBars hours={all.hours} />
          {night > 0 && <p>{t('And {0} messages between midnight and five.', num(night))}</p>}
        </>
      ),
    })
  }
  if (all.months.length >= 3) {
    out.push({ id: 'months', kicker: t('Month by month'), big: <MonthBars months={all.months} /> })
  }
  const streak = longestStreak(people)
  if (streak) {
    out.push({
      id: 'streak',
      kicker: t('Not a day without'),
      big: <Person of={streak} size={96} />,
      rest: t('{0} days in a row, from {1}.', num(streak.streak.count), dayText(streak.streak.day)),
    })
  }
  const quick = fastest(people)
  if (quick || all.my_reply > 0) {
    out.push({
      id: 'reply',
      kicker: t('You usually answer in'),
      big: replyText(all.my_reply) || '?',
      rest: quick
        ? t('{0} is the fastest: {1}.', displayName(quick.title), replyText(quick.their_reply))
        : undefined,
    })
  }
  if (all.my_emojis.length >= 3) {
    out.push({
      id: 'emoji',
      kicker: t('You in five emoji'),
      big: (
        <ol className="wr-emoji">
          {all.my_emojis.slice(0, 5).map((e) => (
            <li key={e.name}>
              <span>{e.name}</span>
              <small>{num(e.count)}</small>
            </li>
          ))}
        </ol>
      ),
    })
  }
  if (all.voice > 0 && all.voice_ms > 0) {
    out.push({
      id: 'voice',
      kicker: t('Listened or skipped'),
      big: lengthText(all.voice_ms),
      rest: t('in {0} voice messages.', num(all.voice)),
    })
  }
  out.push({
    id: 'end',
    kicker: s.year === 0 ? t('That was everything') : t('That was {0}', s.year),
    big: <Faces list={people} />,
    rest: t('All of this was counted on your own computer. Nobody else saw it.'),
  })
  return out
}

/** The year in full-window steps. Arrow keys, a click, or Space. */
export function Wrapped({ stats, onClose }: { stats: YearStats; onClose: () => void }) {
  const slides = useMemo(() => build(stats), [stats.year]) // eslint-disable-line react-hooks/exhaustive-deps -- the steps stay while an import adds messages
  const [at, setAt] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const go = useCallback(
    (delta: 1 | -1) => setAt((i) => Math.min(slides.length - 1, Math.max(0, i + delta))),
    [slides.length],
  )
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    root.current?.focus()
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true })
    }
  }, [])
  // Back on the first step cannot be used, and would take the focus and so the keys with it.
  useEffect(() => {
    if (at === 0) root.current?.focus()
  }, [at])
  const onKeyDown = (event: KeyboardEvent): void => {
    trapTab(event, root.current)
    const act = {
      ArrowRight: () => go(1),
      ArrowLeft: () => go(-1),
      ' ': () => go(1),
      Enter: () => go(1),
      Escape: onClose,
    }[event.key]
    if (!act || ((event.target as HTMLElement).tagName === 'BUTTON' && event.key.length <= 5)) {
      if (event.key !== 'Escape') return
    }
    event.preventDefault()
    act?.()
  }
  const slide = slides[at] as Slide
  return (
    <div
      ref={root}
      className="wrapped"
      data-step={at % 4}
      role="dialog"
      aria-modal="true"
      aria-label="Wrapped"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('button, li[data-tip]')) return
        go(event.clientX < window.innerWidth / 3 ? -1 : 1)
      }}
    >
      <div className="wr-steps" aria-hidden="true">
        {slides.map((s, i) => (
          <i key={s.id} data-on={i <= at} />
        ))}
      </div>
      <button type="button" className="icon-btn wr-close" aria-label="Close" onClick={onClose}>
        <X size={20} />
      </button>
      {/* Stays the same element, or a screen reader does not notice the next step. */}
      <div className="wr-stage" aria-live="polite">
        <section key={slide.id} className="wr-slide">
          <p className="wr-kicker">{slide.kicker}</p>
          <div className="wr-big">{slide.big}</div>
          {slide.rest && <div className="wr-rest">{slide.rest}</div>}
        </section>
      </div>
      <footer className="wr-foot">
        <button type="button" className="btn" disabled={at === 0} onClick={() => go(-1)}>
          Back
        </button>
        {at === slides.length - 1 ? (
          <button type="button" className="btn primary" onClick={onClose}>
            Done
          </button>
        ) : (
          <button type="button" className="btn primary" onClick={() => go(1)}>
            Next
          </button>
        )}
      </footer>
    </div>
  )
}

function Person({ of: p, size }: { of: TalkStats; size: number }) {
  return (
    <span className="wr-person">
      <Avatar name={p.title} seed={p.key} url={p.avatar_url} size={size} />
      <bdi>{displayName(p.title)}</bdi>
    </span>
  )
}

function Top({ list }: { list: TalkStats[] }) {
  return (
    <ol className="wr-top">
      {list.slice(0, 5).map((p, i) => (
        <li key={p.key}>
          <span>{i + 1}</span>
          <Avatar name={p.title} seed={p.key} url={p.avatar_url} size={44} />
          <bdi className="truncate">{displayName(p.title)}</bdi>
          <b>{num(p.total)}</b>
        </li>
      ))}
    </ol>
  )
}

function Faces({ list }: { list: TalkStats[] }) {
  return (
    <span className="wr-faces" aria-hidden="true">
      {list.slice(0, 12).map((p) => (
        <Avatar key={p.key} name={p.title} seed={p.key} url={p.avatar_url} size={64} />
      ))}
    </span>
  )
}
