import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import script from './inject.js?raw'
import { placeOf, SIGN_IN_URL, validSession, WEB_URL } from './urls'

const ME = '00000000-0000-4000-8000-000000000001'
const BOB = '00000000-0000-4000-8000-000000000002'
const CHAT = '00000000-0000-4000-8000-00000000000c'

interface Id {
  id: Uint8Array
  str?: string
}
interface Reaction {
  userId: Id
  reaction: { reactionContent: { intentionType: bigint } }
}
interface Message {
  descriptor: { messageId: bigint }
  metadata: { reactions: Reaction[] }
}
interface Handle {
  next(): Promise<Array<{ type: string; data: Record<string, unknown> }>>
  call(op: string, args?: unknown): Promise<Record<string, unknown> | null>
}

const bytes = (uuid: string): Id => ({
  id: Uint8Array.from(uuid.replaceAll('-', '').match(/../g) ?? [], (h) => parseInt(h, 16)),
})

/** A web client with the parts the script looks for, under names that mean nothing. */
function fakeWeb() {
  const did: unknown[][] = []
  const messages = [message(1n, BOB, 'Hi')]
  const find = (id: bigint) => messages.find((x) => x.descriptor.messageId === id)
  function message(id: bigint, sender: string, text: string) {
    return {
      descriptor: { messageId: id },
      senderId: bytes(sender),
      messageContent: {
        contentType: 2,
        content: new TextEncoder().encode(text),
        remoteMediaReferences: [] as unknown[],
      },
      metadata: {
        createdAt: 1000n + id,
        seenBy: [bytes(ME)],
        openedBy: [],
        savedBy: [],
        reactions: [] as Reaction[],
      },
      state: 2,
    }
  }
  const conversation = {
    participants: [{ participantId: bytes(ME) }, { participantId: bytes(BOB) }],
    conversationType: 0,
    retentionPolicy: { readRetentionTimeSeconds: 86400, infiniteMode: false },
  }
  const page = () => ({ conversation, messages: [...messages], hasMoreMessages: false })
  const manager = {
    fetchMessage: (id: bigint) => find(id),
    fetchConversationWithMessages: page,
    fetchConversationWithMessagesPaginated: (_id: Id, before: bigint) => {
      did.push(['older', before])
      return page()
    },
  }
  const listeners = new Set<() => void>()
  let state = {
    auth: { authState: 2, userId: '', me: undefined as unknown },
    user: {
      mutuallyConfirmedFriendIds: [bytes(BOB)],
      ensureUsers: async (ids: Id[]) =>
        ids.map((id) => ({
          user_id: id,
          display_name: 'Bob',
          mutable_username: 'bob',
          bitmoji_avatar_id: 'a/1',
        })),
    },
    messaging: {
      client: undefined as unknown,
      conversations: {} as Record<string, unknown>,
      feed: {} as Record<string, unknown>,
      fetchConversation: async (id: Id) => void did.push(['fetchConversation', id.str]),
      sendTextMessage: async (id: Id, text: string, quote?: { messageId: bigint }) => {
        did.push(['send', id.str, text, quote?.messageId])
      },
      updateMessage: async (_id: Id, messageId: bigint, update: number) => {
        did.push(['update', messageId, update])
        const m = find(messageId)
        if (m) m.messageContent.contentType = 7
      },
      reactToMessage: async (
        m: Message,
        reactionContent: Reaction['reaction']['reactionContent'],
      ) => {
        did.push(['react', m.descriptor.messageId, reactionContent.intentionType])
        m.metadata.reactions.push({ userId: bytes(ME), reaction: { reactionContent } })
      },
      removeReaction: async (m: Message) => {
        did.push(['unreact', m.descriptor.messageId])
        m.metadata.reactions = []
      },
      displayedMessages: async (_id: Id, messageId: bigint) => void did.push(['read', messageId]),
      sendTypingNotification: async (id: Id) => void did.push(['typing', id.str]),
      getOneOnOneConversationId: async () =>
        new Map([[bytes(BOB), { conversationId: bytes(CHAT) }]]),
    },
  }
  const store = {
    getState: () => state,
    subscribe: (fn: () => void) => void listeners.add(fn),
  }
  const modules: Record<string, () => Record<string, unknown>> = {
    11: () => ({ 'sendTextMessage:': 1, 'paginateMessages:': 1 }),
    22: () => ({ q: store, uses: String(11) }),
    33: () => ({
      a: async (client: typeof manager) => client.fetchConversationWithMessages(),
      b: async (client: typeof manager, id: Id, before: bigint) =>
        client.fetchConversationWithMessagesPaginated(id, before),
      m: async (client: typeof manager, _id: Id, message: bigint) => client.fetchMessage(message),
    }),
    // Function() keeps the names that the script looks for, whatever the build of the test does.
    55: () => ({
      p: Function(
        'e',
        "'Failed to parse message content proto'; return JSON.parse(new TextDecoder().decode(e.content))",
      ),
      i: Function(
        'e',
        "'snapdoc_media_missing_list_id'; return [{ mediaMetadata: e.meta, mediaReference: e.mediaReferences[0] }]",
      ),
      n: Function('e', 'return{zipped:e.zipped,type:e.type}'),
      r: Function('e', 'return{localCacheKey:e.mediaReferenceKey}'),
      l: Function(
        'e',
        "'media_resolve_missing_source'; return Promise.resolve([{ dataUrl: 'data:video/mp4;base64,' + e.mediaReference.localCacheKey }])",
      ),
      all: 'Failed to parse message content proto snapdoc_media_missing_list_id zipped:e.zipped,type: localCacheKey:e.mediaReferenceKey media_resolve_missing_source',
    }),
    44: () => ({
      c: (uuid: string) => {
        if (uuid.length !== 36) throw new Error(`uuidParse() failed on ${uuid}`)
        return { ...bytes(uuid), str: uuid }
      },
    }),
  }
  const require = Object.assign((id: string) => modules[id]!(), { m: modules })
  const chunk = { push: ([, , run]: [unknown, unknown, (r: unknown) => void]) => run(require) }
  const change = (fn: (s: typeof state) => void): void => {
    fn(state)
    state = { ...state }
    listeners.forEach((l) => l())
  }
  const signIn = (): void =>
    change((s) => {
      s.auth = {
        authState: 1,
        userId: ME,
        me: { mutableUsername: 'alice', bitmojiAvatarId: undefined },
      }
      s.messaging.client = manager
      s.messaging.feed[CHAT] = entry(1)
    })
  const entry = (at: number) => ({
    conversationType: 0,
    participants: [bytes(ME), bytes(BOB)],
    lastEventUpdateTimestamp: at,
  })
  return { chunk, did, change, signIn, messages, message, entry }
}

function run(web: ReturnType<typeof fakeWeb>): Handle {
  const context: Record<string, unknown> = {
    webpackChunk_snapchat_web_calling_app: web.chunk,
    setTimeout,
    btoa,
    TextDecoder,
    fetch,
    URL,
  }
  context.globalThis = context
  expect(runInNewContext(script, context)).toBe(true)
  return runInNewContext("globalThis[Symbol.for('atrium.snapchat')]", context) as Handle
}

/** Events until one of this type. */
async function until(page: Handle, type: string) {
  for (let i = 0; i < 10; i++) {
    const found = (await page.next()).find((e) => e.type === type)
    if (found) return found.data
  }
  throw new Error(`no ${type}`)
}

describe('the script in Snapchat for Web', () => {
  it('reports who is signed in and passes on changes', async () => {
    const web = fakeWeb()
    const page = run(web)
    expect(await until(page, 'state')).toMatchObject({ status: 'connecting' })
    web.signIn()
    expect(await until(page, 'state')).toMatchObject({
      status: 'ready',
      user: { id: ME, username: 'alice', avatar: '' },
    })
    const first = await until(page, 'chat')
    expect(first).toMatchObject({
      chat: { id: CHAT, group: false, members: [ME, BOB], updated: 1, retention: 86400 },
      messages: [{ id: '1', sender: BOB, kind: 2, content: 'SGk=', created: 1001, seenBy: [ME] }],
      users: [{ id: ME }, { id: BOB, name: 'Bob', username: 'bob' }],
    })
    expect((first.users as Array<{ avatar: string }>)[1]?.avatar).toBe(
      'https://sdk.bitmoji.com/render/panel/10226437-a%2F1-v1.webp?transparent=1',
    )

    web.messages.push(web.message(2n, ME, 'Yo'))
    web.change((s) => void (s.messaging.feed[CHAT] = web.entry(2)))
    expect((await until(page, 'chat')).messages).toHaveLength(2)
  })

  it('sends a feed that loads as one list', async () => {
    const web = fakeWeb()
    const page = run(web)
    web.change((s) => {
      for (let i = 10; i < 20; i++) s.messaging.feed[CHAT.slice(0, -2) + String(i)] = web.entry(i)
    })
    web.signIn()
    expect((await until(page, 'chats')).chats).toHaveLength(11)
  })

  it('does what the core asks', async () => {
    const web = fakeWeb()
    const page = run(web)
    web.signIn()
    await until(page, 'state')
    await page.call('messages', { chat: CHAT, before: '9' })
    await page.call('send', { chat: CHAT, text: 'Hey', replyTo: '1' })
    await page.call('read', { chat: CHAT, id: '1' })
    await page.call('typing', { chat: CHAT })
    await page.call('erase', { chat: CHAT, id: '1' })
    expect(web.did.filter(([what]) => what !== 'fetchConversation')).toEqual([
      ['older', 9n],
      ['send', CHAT, 'Hey', 1n],
      ['read', 1n],
      ['typing', CHAT],
      ['update', 1n, 5],
    ])
    expect(await page.call('friends')).toMatchObject({ users: [{ id: BOB, name: 'Bob' }] })
    expect(await page.call('dm', { user: BOB })).toMatchObject({ chat: { id: CHAT } })
    await expect(page.call('constructor')).rejects.toThrow()
  })

  it('shows reactions and sets them', async () => {
    const web = fakeWeb()
    const page = run(web)
    web.signIn()
    await until(page, 'chat')
    await page.call('react', { chat: CHAT, id: '1', type: 3, on: true })
    expect(await page.call('messages', { chat: CHAT })).toMatchObject({
      messages: [{ reactions: [{ user: ME, type: 3, emoji: '' }] }],
    })
    await page.call('react', { chat: CHAT, id: '1', type: 3, on: false })
    expect(web.did.filter(([what]) => String(what).endsWith('react'))).toEqual([
      ['react', 1n, 3n],
      ['unreact', 1n],
    ])
  })

  it('looks again at a loaded chat when only its messages changed', async () => {
    const web = fakeWeb()
    const page = run(web)
    web.signIn()
    await until(page, 'chat')
    web.change((s) => void (s.messaging.conversations[CHAT] = { messages: new Map() }))
    expect((await until(page, 'chat')).chat).toMatchObject({ id: CHAT })
  })

  it('lists files and loads them, but leaves a Snap alone', async () => {
    const web = fakeWeb()
    const page = run(web)
    const [m] = web.messages
    const store = (kind: number, content: unknown): void => {
      m!.messageContent = {
        contentType: kind,
        content: new TextEncoder().encode(JSON.stringify({ content })),
        remoteMediaReferences: [{ mediaReferences: [{ mediaReferenceKey: 'SGk=' }] }],
      }
    }
    const photo = {
      $case: 'externalMedia',
      externalMedia: {
        snapdoc: [{ meta: { type: 'Image', dimensions: { width: 3, height: 4 } } }],
      },
    }
    store(3, photo)
    web.signIn()
    expect(await until(page, 'chat')).toMatchObject({
      messages: [{ files: [{ type: 'image', width: 3, height: 4 }] }],
    })
    store(5, {
      $case: 'note',
      note: { note: { $case: 'audio', audio: { note: { type: 'Audio' } } } },
    })
    expect(await page.call('messages', { chat: CHAT })).toMatchObject({
      messages: [{ files: [{ type: 'audio' }] }],
    })
    expect(await page.call('file', { chat: CHAT, id: '1', index: 0 })).toEqual({
      type: 'audio/mp4',
      data: 'SGk=',
    })
    expect(await page.call('file', { chat: CHAT, id: '1', index: 1 })).toBeNull()
    store(1, photo)
    expect(await page.call('messages', { chat: CHAT })).toMatchObject({ messages: [{ files: [] }] })
    expect(await page.call('file', { chat: CHAT, id: '1', index: 0 })).toBeNull()
  })

  it('says so when the session ended, and repeats itself when asked', async () => {
    const web = fakeWeb()
    const page = run(web)
    web.signIn()
    await until(page, 'chat')
    await page.call('refresh')
    expect(await until(page, 'state')).toMatchObject({ status: 'ready' })
    web.change((s) => void (s.auth = { ...s.auth, authState: 0 }))
    expect(await until(page, 'state')).toMatchObject({ status: 'signed_out' })
  })
})

describe('addresses', () => {
  it('knows the web client from the pages around it', () => {
    expect(placeOf(WEB_URL)).toBe('web')
    expect(placeOf('https://www.snapchat.com/web')).toBe('web')
    expect(placeOf('https://www.snapchat.com/web/00000000-0000')).toBe('web')
    expect(placeOf('https://www.snapchat.com/?original_referrer=none')).toBe('home')
    expect(placeOf('https://www.snapchat.com/website')).toBe('other')
    expect(placeOf(SIGN_IN_URL)).toBe('other')
    expect(placeOf('http://www.snapchat.com/web')).toBe('other')
    expect(placeOf('https://www.snapchat.com.example.org/web')).toBe('other')
    expect(placeOf('')).toBe('other')
  })
  it('only takes session keys made by the core', () => {
    expect(validSession('0123456789abcdef0123456789abcdef')).toBe(true)
    for (const key of ['', '../x', '0123456789ABCDEF0123456789ABCDEF']) {
      expect(validSession(key)).toBe(false)
    }
  })
})
