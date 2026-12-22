import { ArrowLeft, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useStore } from '@/store'
import type { SettingsSection } from '@/store/types'
import { matches } from './commands'
import { AboutSettings } from './settings-parts/About'
import { AccountsSettings } from './settings-parts/Accounts'
import { appearanceEntries } from './customize/AppearanceSettings'
import { AppearanceSettings } from './settings-parts/Appearance'
import { ExtrasSettings } from './settings-parts/Extras'
import { LabelSettings } from './settings-parts/LabelSettings'
import { NotificationSettings } from './settings-parts/Notifications'
import { PrivacySettings } from './settings-parts/Privacy'
import { ShortcutSettings } from './settings-parts/Shortcuts'
import { SystemSettings } from './settings-parts/System'
import { SyncSettings } from './sync'
import { WritingSettings } from './settings-parts/Writing'
import { SECTION_TITLES, type SettingEntry } from './settings-parts/kit'

const PAGES: Partial<Record<SettingsSection, () => ReactNode>> = {
  accounts: () => <AccountsSettings />,
  sync: () => <SyncSettings />,
  appearance: () => <AppearanceSettings />,
  privacy: () => <PrivacySettings />,
  notifications: () => <NotificationSettings />,
  writing: () => <WritingSettings />,
  labels: () => <LabelSettings />,
  shortcuts: () => <ShortcutSettings />,
  extras: () => <ExtrasSettings />,
  system: () => <SystemSettings />,
  about: () => <AboutSettings />,
}

const ORDER: SettingsSection[] = [
  'accounts',
  'sync',
  'appearance',
  'privacy',
  'notifications',
  'writing',
  'labels',
  'shortcuts',
  'extras',
  'system',
  'about',
]

const INDEX: SettingEntry[] = [
  {
    id: 'add-account',
    section: 'accounts',
    title: 'Add account',
    words: 'connect sign in whatsapp telegram network',
  },
  {
    id: 'move-accounts',
    section: 'accounts',
    title: 'Bring accounts over from another app',
    words: 'beeper import switch migrate transfer move texts',
  },
  {
    id: 'agents',
    section: 'accounts',
    title: 'Let AI agents manage accounts',
    words: 'mcp claude code codex assistant connect automate',
  },
  ...appearanceEntries,
  {
    id: 'sync',
    section: 'sync',
    title: 'Sign in to sync',
    words: 'account other computer settings labels recovery key backup',
  },
  {
    id: 'mirror',
    section: 'accounts',
    title: 'Repeat pin, mute and unread on the network',
    words: 'sync phone whatsapp pin mute',
  },
  {
    id: 'read-privately',
    section: 'privacy',
    title: 'Read privately by default',
    words: 'incognito private always every chat receipts typing',
  },
  {
    id: 'hide-receipts',
    section: 'privacy',
    title: 'Hide read receipts',
    words: 'seen blue ticks incognito private',
  },
  {
    id: 'hide-typing',
    section: 'privacy',
    title: 'Hide that I am typing',
    words: 'typing indicator incognito',
  },
  { id: 'hide-deleted', section: 'privacy', title: 'Hide deleted messages', words: 'removed' },
  {
    id: 'notify',
    section: 'notifications',
    title: 'Notify me about new messages',
    words: 'alerts desktop',
  },
  {
    id: 'preview',
    section: 'notifications',
    title: 'Show message text',
    words: 'preview notification hide',
  },
  { id: 'sound', section: 'notifications', title: 'Sound for new messages', words: 'tone ding' },
  {
    id: 'quiet',
    section: 'notifications',
    title: 'Pause notifications',
    words: 'pause quiet silence mute focus',
  },
  { id: 'undo-send', section: 'writing', title: 'Undo send', words: 'take back delay' },
  {
    id: 'snippets',
    section: 'writing',
    title: 'Snippets',
    words: 'canned replies templates text shortcuts slash',
  },
  { id: 'new-label', section: 'labels', title: 'Labels', words: 'tags order edit create' },
  {
    id: 'global-hotkey',
    section: 'shortcuts',
    title: 'Show Atrium from anywhere',
    words: 'global hotkey shortcut keyboard',
  },
  {
    id: 'ai-url',
    section: 'extras',
    title: 'AI service address',
    words: 'openai summary translate',
  },
  { id: 'ai-model', section: 'extras', title: 'AI model', words: 'gpt summarise' },
  {
    id: 'ai-transcribe',
    section: 'extras',
    title: 'Voice message model',
    words: 'transcribe whisper speech',
  },
  { id: 'ai-language', section: 'extras', title: 'AI language', words: 'translate summary' },
  { id: 'ai-key', section: 'extras', title: 'AI key', words: 'api secret token' },
  { id: 'giphy-key', section: 'extras', title: 'Giphy key', words: 'gif api' },
  { id: 'tray', section: 'system', title: 'Keep running in the tray', words: 'background close' },
  { id: 'login', section: 'system', title: 'Open at login', words: 'startup autostart boot' },
  { id: 'proxy', section: 'system', title: 'Proxy', words: 'network socks vpn' },
  {
    id: 'ui-language',
    section: 'system',
    title: 'Interface language',
    words: 'dutch nederlands english taal translation',
  },
  {
    id: 'backup',
    section: 'system',
    title: 'Make a backup',
    words: 'save copy encrypted password',
  },
  {
    id: 'restore',
    section: 'system',
    title: 'Restore a backup',
    words: 'import move new computer',
  },
  { id: 'storage', section: 'system', title: 'Storage', words: 'disk space media clean up' },
  { id: 'export', section: 'system', title: 'Export a chat', words: 'save backup download' },
  { id: 'update', section: 'about', title: 'Check for updates', words: 'version new release' },
  { id: 'auto-update', section: 'about', title: 'Update automatically', words: 'download version' },
  { id: 'beta-updates', section: 'about', title: 'Get betas', words: 'beta stable version early' },
  {
    id: 'whats-new',
    section: 'about',
    title: 'What’s new',
    words: 'changelog changes release notes',
  },
  { id: 'licence', section: 'about', title: 'Licence', words: 'agpl open source' },
  {
    id: 'notices',
    section: 'about',
    title: 'Open source notices',
    words: 'licences libraries credits',
  },
]

export function Settings() {
  const section = useStore((s) => s.settingsSection)
  const { openSettings, setView } = useStore.getState()
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<string | null>(null)
  const body = useRef<HTMLDivElement>(null)

  const results = useMemo(() => {
    const q = query.trim()
    if (!q) return []
    const words = (e: SettingEntry): string =>
      `${e.title} ${e.words ?? ''} ${SECTION_TITLES[e.section]}`
    return INDEX.filter(
      (e) => matches(q, words(e)) || words(e).toLowerCase().includes(q.toLowerCase()),
    )
  }, [query])

  // Scrolls to the setting that a search result pointed at, once its page is shown.
  useEffect(() => {
    if (!target) return
    const show = (el: HTMLElement): void => {
      el.scrollIntoView({ block: 'center' })
      el.classList.add('flash')
      setTimeout(() => el.classList.remove('flash'), 1600)
    }
    // Pages load some rows later, and rows under "More options" only exist once it is open.
    let tries = 0
    const find = (): void => {
      const el = document.getElementById(`s-${target}`)
      if (el) return show(el)
      const more = [
        ...document.querySelectorAll<HTMLButtonElement>('.settings button[aria-expanded="false"]'),
      ].find((b) => b.textContent?.includes('More options'))
      more?.click()
      if (++tries < 15) setTimeout(find, 100)
    }
    find()
    setTarget(null)
  }, [target, section])

  const go = (entry: SettingEntry): void => {
    setQuery('')
    openSettings(entry.section)
    setTarget(entry.id)
  }

  const page = PAGES[section] ?? PAGES.accounts
  return (
    <main className="settings">
      <nav aria-label="Settings">
        <button className="btn" type="button" onClick={() => setView('inbox')}>
          <ArrowLeft size={15} /> Inbox
        </button>
        <h1>Settings</h1>
        <label className="settings-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder="Search settings"
            aria-label="Search settings"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.stopPropagation()
                setQuery('')
              } else if (e.key === 'Enter' && results[0]) go(results[0])
            }}
          />
        </label>
        {ORDER.filter((id) => PAGES[id]).map((id) => (
          <button
            key={id}
            type="button"
            className="settings-tab"
            aria-current={!query && section === id ? 'page' : undefined}
            onClick={() => {
              setQuery('')
              openSettings(id)
              body.current?.scrollTo({ top: 0 })
            }}
          >
            {SECTION_TITLES[id]}
          </button>
        ))}
      </nav>
      <div className="settings-body scroll" ref={body}>
        <div>
          {query.trim() ? (
            <>
              <h2>Results</h2>
              {results.length === 0 ? (
                <p className="fine">No setting matches “{query.trim()}”.</p>
              ) : (
                <ul className="search-results">
                  {results.map((e) => (
                    <li key={e.id}>
                      <button type="button" onClick={() => go(e)}>
                        <b>{e.title}</b>
                        <span>{SECTION_TITLES[e.section]}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <>
              <h2>{SECTION_TITLES[section]}</h2>
              {page?.()}
            </>
          )}
        </div>
      </div>
    </main>
  )
}
