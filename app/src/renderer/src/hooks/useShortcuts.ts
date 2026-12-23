import { useEffect } from 'react'
import { hotkeyActions } from '@/features/commands'
import { mailBack, onMailKey } from '@/features/mail/keys'
import { comboOf, findHotkey } from '@/lib/hotkeys'
import { NARROW_QUERY } from '@/hooks/useNarrow'
import { hasMod, isTypingTarget } from '@/lib/keys'
import { visibleConversations } from '@/store/selectors'
import { useStore } from '@/store'

/** Keys that work while an overlay is open: they close or switch it, never act behind it. */
const ALWAYS = new Set(['palette', 'theme', 'settings', 'zoomIn', 'zoomOut', 'zoomReset'])

/** Only a held modifier makes a shortcut safe to use while typing. */
const hasModifier = (combo: string): boolean => /(^|\+)(mod|ctrl|alt)\+/.test(combo)

function onKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.isComposing) return
  const s = useStore.getState()
  if (s.coreStatus !== 'ready') return
  const done = (): void => event.preventDefault()

  if (event.key === 'Escape') {
    const open = s.lightbox || s.paletteOpen || s.dialog
    if (s.view === 'mail' && !open) {
      // Mail is a place of its own: Esc goes back in it, never out of it.
      if (!event.repeat) mailBack()
      done()
    } else if (s.closeOverlays()) done()
    else if (s.panelOpen && s.activeKey && window.matchMedia(NARROW_QUERY).matches) {
      // The details are a sheet in a narrow window; closing it does not change the saved choice.
      useStore.setState({ panelOpen: false })
      done()
    } else if (!event.repeat && !document.querySelector('[data-unsent]')) {
      // Text stays as a draft, but files and a recording would be gone with the chat.
      if (s.closeConversation()) done()
    }
    return
  }
  const raw = comboOf(event)
  if (!raw) return
  // Ctrl and plus can arrive as =, + or shift+plus depending on the layout.
  const combo = /^mod\+(shift\+)?(plus|=)$/.test(raw) ? 'mod+=' : raw
  const overlay = s.paletteOpen || !!s.dialog || !!s.lightbox
  const typing = isTypingTarget(event.target)

  if (s.view === 'mail' && !overlay && (!typing || hasModifier(combo))) {
    if (onMailKey(combo, event.target)) return done()
  }
  const id = findHotkey(combo, s.prefs.hotkeys)
  if (id) {
    if (typing && !hasModifier(combo)) return
    if (overlay && !ALWAYS.has(id)) return
    if (!ALWAYS.has(id) && id !== 'mail' && s.view !== 'inbox') return
    done()
    hotkeyActions[id](s)
    return
  }

  if (hasMod(event) && /^[1-9]$/.test(event.key) && !overlay) {
    const target = visibleConversations(s, Date.now())[Number(event.key) - 1]
    if (!target) return
    done()
    s.openConversation(target.key)
    return
  }
  if (event.altKey || hasMod(event) || overlay || typing) return
  if (event.key === '?') {
    done()
    s.openSettings('shortcuts')
  } else if (event.key === '/') {
    done()
    s.setPaletteOpen(true)
  } else if (s.view === 'inbox') {
    // Arrows move through the list, but only from the list or from nowhere; the timeline scrolls.
    const target = event.target instanceof HTMLElement ? event.target : null
    const inList = !target || target === document.body || !!target.closest('.inbox')
    const onButton = !!target?.closest('button, a')
    if (event.key === 'ArrowDown' && inList) {
      done()
      s.moveCursor(1)
    } else if (event.key === 'ArrowUp' && inList) {
      done()
      s.moveCursor(-1)
    } else if (event.key === 'Enter' && !onButton) {
      done()
      s.openCursor()
    }
  }
}

export function useShortcuts(): void {
  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
