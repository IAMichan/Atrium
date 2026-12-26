import { ArrowDown } from 'lucide-react'
import { Logo } from '@/components/Logo'
import { Courtyard } from './Courtyard'
import { Face } from './Face'
import { Inbox } from './Inbox'
import { Mark } from './Mark'

const SYSTEMS = [
  ['mac', 'Mac', 'macOS 13 or newer'],
  ['windows', 'Windows', 'Windows 10 or newer'],
  ['linux', 'Linux', 'AppImage or .deb'],
] as const

/** The app for the computer: its window on a desktop, and where to get it. */
export function Desktop({ releases }: { releases: string }) {
  return (
    <section className="land-desk land-wide" id="desktop-app">
      <div className="land-desk-head">
        <h2>At home on your desktop.</h2>
        <p>
          Atrium is an app for your computer first. Your chats live there, you hear about new ones
          right away, and you need no account to start.
        </p>
      </div>
      <div className="land-screen" aria-hidden="true" inert>
        <Courtyard />
        <div className="land-window">
          <div className="land-bar">
            <i />
            <i />
            <i />
            <span>Atrium</span>
          </div>
          <Inbox />
        </div>
        <div className="land-toast">
          <span className="land-portrait">
            <Face who="emma" />
          </span>
          <span>
            <b>Emma Clarke</b>
            <small>Train gets in at ten past six</small>
          </span>
        </div>
        <div className="land-dock">
          <i />
          <i />
          <span>
            <Logo size={40} />
            <b>7</b>
          </span>
          <i />
        </div>
      </div>
      <ul className="land-systems">
        {SYSTEMS.map(([id, name, needs]) => (
          <li key={id}>
            <a href={releases} target="_blank" rel="noreferrer">
              <Mark of={id} size={30} />
              <span>
                <b>{name}</b>
                <small>{needs}</small>
              </span>
              <ArrowDown size={20} aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
