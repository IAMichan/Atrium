import { describe, expect, it } from 'vitest'
import { defaultPrefs, type Prefs } from '@/lib/prefs'
import { readFileSync } from 'node:fs'
import { ApiError } from '@/api/client'
import {
  applyChanges,
  desiredDoc,
  diffDoc,
  mirrored,
  NEVER_SYNCED,
  putKnown,
  reconcile,
  type Changes,
  type Names,
} from './mirror'

const names: Names = {
  stable: (k) => (k.startsWith('chat:') ? `signal|a|dm:${k.slice(5)}` : null),
  local: (s) => (s.startsWith('signal|a|dm:') ? `chat:${s.slice(12)}` : null),
}
const ctx = (typing = false) => ({ ...names, typing: () => typing })
const state = (prefs: Partial<Prefs> = {}, drafts = {}) => ({
  prefs: { ...defaultPrefs, ...prefs },
  drafts,
})

describe('desiredDoc', () => {
  it('holds only what differs from the defaults', () => {
    const doc = desiredDoc(state({ accent: 'red' }), false, names)
    expect(doc).toEqual({ 'pref:accent': 'red' })
  })

  it('keeps computer-specific settings local unless asked', () => {
    const s = state({ textSize: 'large', compact: true })
    expect(desiredDoc(s, false, names)).toEqual({})
    expect(Object.keys(desiredDoc(s, true, names)).sort()).toEqual([
      'pref:compact',
      'pref:textSize',
    ])
  })

  it('never puts an address in the document, with or without a login in it', () => {
    for (const aiUrl of ['https://u:p@host/v1', 'https://host/v1?key=x', 'https://host/v1']) {
      expect(desiredDoc(state({ aiUrl }), false, names)).toEqual({})
      expect(desiredDoc(state({ aiUrl }), true, names)).toEqual({})
    }
  })

  it('names conversations the same on every computer and skips unknown ones', () => {
    const s = state(
      { chats: { 'chat:bob': { incognito: true }, 'chat:zed': { sound: 'soft' } } },
      { 'chat:bob': { text: 'hi', at: 5 }, 'chat:empty': { text: '  ', at: 1 } },
    )
    const doc = desiredDoc(s, false, {
      ...names,
      stable: (k) => (k === 'chat:zed' ? null : names.stable(k)),
    })
    expect(doc).toEqual({
      'chatpref:signal|a|dm:bob': { incognito: true },
      'draft:signal|a|dm:bob': { text: 'hi', at: 5 },
    })
  })

  it('never contains anything that looks like a secret', () => {
    const doc = desiredDoc(
      state({ accent: 'red', hideTyping: true, snippets: [{ id: 's', name: 'hi', text: 'x' }] }),
      true,
      names,
    )
    for (const key of Object.keys(doc))
      expect(key).not.toMatch(/secret|token|password|api[-_]?key/i)
  })
})

describe('the list of the core', () => {
  it('has every setting that the app sends', () => {
    const path = '../../../../../../core/internal/sync/settings_policy.go'
    const source = readFileSync(new URL(path, import.meta.url), 'utf8')
    const own = ['chats', 'snippets', 'hiddenAccounts'] // these have keys of their own
    const missing = Object.keys(defaultPrefs).filter(
      (k) => !NEVER_SYNCED.has(k) && !own.includes(k) && !source.includes(`"${k}": kind`),
    )
    expect(missing).toEqual([])
  })

  it('does not hold up the others when it misses one', async () => {
    const saved: Changes = {}
    const refused = new Set<string>()
    const put = async (c: Changes): Promise<void> => {
      if ('pref:new' in c) throw new ApiError(400, 'bad_request', 'That setting cannot be synced')
      Object.assign(saved, c)
    }
    await putKnown({ 'pref:new': 1, 'pref:accent': 'red' }, put, refused)
    expect(saved).toEqual({ 'pref:accent': 'red' })
    expect([...refused]).toEqual(['pref:new'])
    const offline = (): Promise<void> => Promise.reject(new ApiError(503, 'offline', 'x'))
    await expect(putKnown({ a: 1 }, offline, refused)).rejects.toThrow()
  })
})

describe('hidden accounts', () => {
  it('travel one by one', () => {
    expect(desiredDoc(state({ hiddenAccounts: ['a1'] }), false, names)).toEqual({
      'hidden:a1': true,
    })
    const more = applyChanges(
      state({ hiddenAccounts: ['a1'] }),
      { 'hidden:a1': true, 'hidden:b2': true },
      false,
      ctx(),
    )
    expect(more.state.prefs.hiddenAccounts).toEqual(['a1', 'b2'])
    const less = applyChanges(more.state, { 'hidden:a1': null }, false, ctx())
    expect(less.state.prefs.hiddenAccounts).toEqual(['b2'])
  })
})

describe('diffDoc', () => {
  it('lists changes and removals', () => {
    expect(diffDoc({ a: 1, b: 2, c: 3 }, { a: 1, b: 5, d: 4 })).toEqual({ b: 5, d: 4, c: null })
  })
})

describe('mirrored', () => {
  it('never removes a setting that was not taken over here', () => {
    const doc = { 'pref:accent': 'red', 'pref:fromNewer': ['a'], 'pref:textSize': 'huge' }
    const applied = applyChanges(state(), doc, false, ctx())
    const mirror = mirrored(doc, doc, applied)
    expect(diffDoc(mirror, desiredDoc(applied.state, false, names))).toEqual({})
    // One that was taken over can still be removed here.
    expect(diffDoc(mirror, desiredDoc(state(), false, names))).toEqual({ 'pref:accent': null })
  })

  it('keeps what waits, and forgets what was removed elsewhere', () => {
    const changes = { 'draft:other|x': { text: 'x', at: 1 }, 'pref:accent': null }
    const before = { 'draft:other|x': { text: 'x', at: 1 }, 'pref:accent': 'red' }
    const applied = applyChanges(state({ accent: 'red' }), changes, false, ctx())
    expect(mirrored(before, changes, applied)).toEqual({ 'draft:other|x': { text: 'x', at: 1 } })
  })
})

describe('reconcile', () => {
  it('lets the document win, pushes what is new here, and drops what was removed elsewhere', () => {
    const r = reconcile(
      { shared: 1, theirs: 2 },
      { shared: 9, mine: 3, gone: 4 },
      new Set(['shared', 'gone']),
    )
    expect(r.apply).toEqual({ shared: 1, theirs: 2, gone: null })
    expect(r.push).toEqual({ mine: 3 })
  })
})

describe('applyChanges', () => {
  it('sets and resets general settings, but not computer-specific ones by default', () => {
    const a = applyChanges(state(), { 'pref:accent': 'red', 'pref:textSize': 'huge' }, false, ctx())
    expect(a.state.prefs.accent).toBe('red')
    expect(a.state.prefs.textSize).toBe('normal')
    const b = applyChanges(a.state, { 'pref:accent': null }, false, ctx())
    expect(b.state.prefs.accent).toBe(defaultPrefs.accent)
    expect(
      applyChanges(state(), { 'pref:textSize': 'huge' }, true, ctx()).state.prefs.textSize,
    ).toBe('huge')
  })

  it('ignores values of the wrong kind and unknown names', () => {
    const r = applyChanges(
      state(),
      { 'pref:compact': 'yes', 'pref:nope': 1, 'pref:chats': {} },
      true,
      ctx(),
    )
    expect(r.changed).toBe(false)
  })

  it('never takes an address from the document, and checks shapes', () => {
    const r = applyChanges(
      state(),
      {
        'pref:aiUrl': 'https://evil.example/v1',
        'pref:accent': 'url(javascript:alert(1))',
        'pref:hotkeys': { search: 5 },
        'pref:language': 'x'.repeat(5000),
      },
      true,
      ctx(),
    )
    expect(r.changed).toBe(false)
    expect(r.state.prefs.aiUrl).toBe(state().prefs.aiUrl)
    expect(
      applyChanges(state(), { 'pref:accent': '#E5382B' }, false, ctx()).state.prefs.accent,
    ).toBe('#E5382B')
  })

  it('adds, moves and removes snippets', () => {
    let s = state({ snippets: [{ id: 'a', name: 'a', text: 'A' }] })
    s = applyChanges(s, { 'snippet:b': { name: 'b', text: 'B', pos: 0 } }, false, ctx()).state
    expect(s.prefs.snippets.map((x) => x.id)).toEqual(['b', 'a'])
    s = applyChanges(s, { 'snippet:a': null }, false, ctx()).state
    expect(s.prefs.snippets.map((x) => x.id)).toEqual(['b'])
  })

  it('waits for a conversation that is not here yet', () => {
    const r = applyChanges(
      state(),
      { 'draft:whatsapp|a|dm:new': { text: 'x', at: 1 }, 'chatpref:other|x': { sound: 'soft' } },
      false,
      ctx(),
    )
    expect(Object.keys(r.waiting).sort()).toEqual(['chatpref:other|x', 'draft:whatsapp|a|dm:new'])
    expect(r.changed).toBe(false)
  })

  it('takes a newer draft from another computer', () => {
    const r = applyChanges(
      state({}, { 'chat:bob': { text: 'old', at: 1 } }),
      { 'draft:signal|a|dm:bob': { text: 'new', at: 2 } },
      false,
      ctx(),
    )
    expect(r.state.drafts['chat:bob']).toEqual({ text: 'new', at: 2 })
  })

  it('keeps a newer local draft', () => {
    const r = applyChanges(
      state({}, { 'chat:bob': { text: 'mine', at: 9 } }),
      { 'draft:signal|a|dm:bob': { text: 'theirs', at: 2 } },
      false,
      ctx(),
    )
    expect(r.state.drafts['chat:bob']?.text).toBe('mine')
  })

  it('never changes a field that is being typed in', () => {
    const start = state({}, { 'chat:bob': { text: 'half a sentence', at: 1 } })
    const typing = applyChanges(
      start,
      { 'draft:signal|a|dm:bob': { text: 'other', at: 2 } },
      false,
      ctx(true),
    )
    expect(typing.state.drafts['chat:bob']?.text).toBe('half a sentence')
    expect(typing.waiting).toHaveProperty(['draft:signal|a|dm:bob'])
    const clear = applyChanges(start, { 'draft:signal|a|dm:bob': null }, false, ctx(true))
    expect(clear.state.drafts['chat:bob']).toBeDefined()
    // Once the person stops typing the waiting change goes in.
    const later = applyChanges(start, typing.waiting, false, ctx(false))
    expect(later.state.drafts['chat:bob']?.text).toBe('other')
  })

  it('removes a draft that was sent on another computer', () => {
    const r = applyChanges(
      state({}, { 'chat:bob': { text: 'x', at: 1 } }),
      { 'draft:signal|a|dm:bob': null },
      false,
      ctx(),
    )
    expect(r.state.drafts['chat:bob']).toBeUndefined()
  })
})
