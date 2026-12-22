import { getClient } from '@/api/session'
import { privacyOf, saveDrafts, savePrefs, withChatPref, withIncognito } from '@/lib/prefs'
import { applyTheme, resolveTheme } from '@/lib/theme'
import { conversationByKey, visibleConversations } from './selectors'
import type { Get, Set } from './slice'
import type { Actions } from './types'

type UiActions = Pick<
  Actions,
  | 'setView'
  | 'signIn'
  | 'openSettings'
  | 'setTab'
  | 'setNetworkFilter'
  | 'setPanelOpen'
  | 'setPaletteOpen'
  | 'setLabelFilter'
  | 'openDialog'
  | 'closeDialog'
  | 'setSide'
  | 'goBack'
  | 'goForward'
  | 'openNextUnread'
  | 'setChatPref'
  | 'toggleIncognito'
  | 'setPrivateByDefault'
  | 'setDraft'
  | 'setLightbox'
  | 'setReplyTo'
  | 'setEditing'
  | 'setCursor'
  | 'showToast'
  | 'dismissToast'
  | 'moveCursor'
  | 'openCursor'
  | 'closeOverlays'
  | 'setTheme'
  | 'toggleTheme'
  | 'setPref'
>

let toastId = 0

export function createUiActions(set: Set, get: Get): UiActions {
  return {
    setView: (view) => set({ view, signInTo: null }),
    signIn: (network) => set({ view: 'add-account', signInTo: network }),
    openSettings: (section) =>
      set((s) => ({ view: 'settings', settingsSection: section ?? s.settingsSection })),
    setTab(tab) {
      set({ tab, view: 'inbox' })
      if (tab !== 'archived') return
      void getClient()
        .chats({ filter: 'archived', limit: 200 })
        .then((page) => get().adoptChats(page.chats))
        .catch(() => get().showToast('Could not load archived chats', { tone: 'error' }))
    },
    setNetworkFilter: (networkFilter, account) =>
      set({
        networkFilter,
        accountFilter: networkFilter ? (account ?? null) : null,
        view: 'inbox',
      }),
    setLabelFilter: (labelFilter) => set({ labelFilter, view: 'inbox' }),
    setPanelOpen: (panelOpen) => {
      set({ panelOpen, side: null })
      get().setPref('panelOpen', panelOpen)
    },
    setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
    openDialog: (dialog) => set({ dialog, paletteOpen: false }),
    closeDialog: () => set({ dialog: null }),
    setSide: (side) => set({ side }),
    setLightbox: (lightbox) => set({ lightbox }),
    setReplyTo: (replyTo) => set({ replyTo, editing: null }),
    setEditing: (editing) => set({ editing, replyTo: null }),
    setCursor: (cursorKey) => set({ cursorKey }),
    showToast: (text, options) =>
      set({ toast: { ...options, id: ++toastId, text, tone: options?.tone ?? 'info' } }),
    dismissToast: () => set({ toast: null }),

    moveCursor(delta) {
      const state = get()
      const list = visibleConversations(state, Date.now())
      if (list.length === 0) return
      const current = list.findIndex((c) => c.key === (state.cursorKey ?? state.activeKey))
      const next = current < 0 ? 0 : Math.min(list.length - 1, Math.max(0, current + delta))
      set({ cursorKey: list[next]?.key ?? null })
    },

    openCursor() {
      const key = get().cursorKey
      if (key) get().openConversation(key)
    },

    goBack() {
      const { back, ahead, activeKey } = get()
      const key = back.at(-1)
      if (!key) return
      set({ back: back.slice(0, -1), ahead: activeKey ? [activeKey, ...ahead] : ahead })
      get().openConversation(key, 'history')
    },

    goForward() {
      const { back, ahead, activeKey } = get()
      const key = ahead[0]
      if (!key) return
      set({ ahead: ahead.slice(1), back: activeKey ? [...back, activeKey] : back })
      get().openConversation(key, 'history')
    },

    openNextUnread() {
      const list = visibleConversations(get(), Date.now())
      const at = list.findIndex((c) => c.key === get().activeKey)
      const next = [...list.slice(at + 1), ...list.slice(0, Math.max(0, at))].find(
        (c) => c.unread > 0 && !c.muted,
      )
      if (next) get().openConversation(next.key)
      else get().showToast('Nothing unread. You are up to date.')
    },

    /** Closes the topmost overlay. Returns false when nothing was open. */
    closeOverlays() {
      const s = get()
      if (s.lightbox) set({ lightbox: null })
      else if (s.paletteOpen) set({ paletteOpen: false })
      else if (s.dialog) set({ dialog: null })
      else if (s.replyTo || s.editing) set({ replyTo: null, editing: null })
      else if (s.side) set({ side: null })
      else if (s.view !== 'inbox') set({ view: 'inbox' })
      else return false
      return true
    },

    setTheme(mode) {
      applyTheme(mode)
      window.atrium?.setTheme(mode)
      get().setPref('theme', mode)
    },

    toggleTheme() {
      const next = resolveTheme(get().prefs.theme) === 'dark' ? 'light' : 'dark'
      get().setTheme(next)
    },

    setPref(key, value) {
      const prefs = { ...get().prefs, [key]: value }
      set({ prefs })
      savePrefs(prefs)
    },

    setChatPref(key, patch) {
      get().setPref('chats', withChatPref(get().prefs, key, patch))
    },

    toggleIncognito(key) {
      const target = key ?? get().activeKey
      const conversation = target ? conversationByKey(get(), target, Date.now()) : null
      if (!target || !conversation) return
      const hidden = !privacyOf(get().prefs, target).receipts
      get().setPref('chats', withIncognito(get().prefs, target, !hidden))
      get().showToast(
        hidden
          ? `${conversation.title} can see when you read and type`
          : `Reading ${conversation.title} privately: no read receipts, no typing`,
      )
    },

    setPrivateByDefault(on) {
      get().setPref('hideReceipts', on)
      get().setPref('hideTyping', on)
    },

    setDraft(key, text) {
      const drafts = { ...get().drafts }
      if (text.trim()) drafts[key] = { text, at: Date.now() }
      else if (key in drafts) delete drafts[key]
      else return
      set({ drafts })
      saveDrafts(drafts)
    },
  }
}
