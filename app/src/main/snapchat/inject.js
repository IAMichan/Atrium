/**
 * Runs inside Snapchat for Web and connects it to the core. The web client has no public interface,
 * so this finds its store and a few functions by what they contain, because their names change with
 * every release. Everything Snapchat has to do for itself (signing in, keys, the connection) stays
 * its own work.
 *
 * It is plain JavaScript without imports: the main process injects the text of this file.
 * core/internal/snapchat/page.go has the other side of every object made here.
 */
;(() => {
  const KEY = Symbol.for('atrium.snapchat')
  if (globalThis[KEY]) return true

  const CHUNK = 'webpackChunk_snapchat_web_calling_app'
  const AUTH = { signedOut: 0, signedIn: 1, moreChallenges: 3 }
  const ERASE = 5
  const STATUS = 7
  /** Content with a file that stays in the chat. A Snap is not one: opening it is up to the user. */
  const WITH_FILES = [3, 5]
  const MAX_FILE = 64 * 1024 * 1024
  /** What the web client says about a reaction from its own menu, for the statistics of Snapchat. */
  const FROM_MENU = { metricsMessageType: 5, metricsMessageMediaType: 0, reactionSource: 2 }
  /** The web client needs a moment to start. Longer than this means that it changed. */
  const FIND_MS = 45_000
  const POLL_MS = 20_000
  /** More changes than this at once is a feed that loads, not people who chat. */
  const FEW = 5

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  // --- events ------------------------------------------------------------------

  let queue = []
  let wake = null
  function emit(type, data) {
    queue.push({ type, data })
    wake?.()
  }

  /** The events since the last call; waits for one, but not for ever. */
  async function next() {
    if (!queue.length) {
      await Promise.race([new Promise((resolve) => (wake = resolve)), sleep(POLL_MS)])
      wake = null
    }
    const events = queue
    queue = []
    return events
  }

  // --- finding the web client -----------------------------------------------------

  const source = (fn) => Function.prototype.toString.call(fn)

  function find() {
    const chunk = globalThis[CHUNK]
    if (!chunk) return null
    let require = null
    chunk.push([[Symbol('atrium')], {}, (r) => (require = r)])
    if (!require?.m) return null
    const modules = Object.keys(require.m).map((id) => [id, source(require.m[id])])
    const having = (...texts) =>
      modules.filter(([, text]) => texts.every((t) => text.includes(t))).map(([id]) => id)
    const load = (id) => {
      try {
        return Object.values(require(id))
      } catch {
        return []
      }
    }
    const fnWith = (text) => {
      for (const id of having(text)) {
        const fn = load(id).find((v) => typeof v === 'function' && source(v).includes(text))
        if (fn) return fn
      }
      return null
    }

    const slices = having('sendTextMessage:', 'paginateMessages:')
    if (!slices.length) return null
    let store = null
    for (const [id, text] of modules) {
      if (!slices.some((s) => text.includes(`(${s})`))) continue
      store = load(id).find((v) => {
        if (typeof v?.getState !== 'function') return false
        const state = v.getState()
        return !!state?.auth && !!state.messaging
      })
      if (store) break
    }
    const latest = fnWith('.fetchConversationWithMessages(')
    const older = fnWith('.fetchConversationWithMessagesPaginated(')
    const one = fnWith('.fetchMessage(')
    const toId = fnWith('uuidParse() failed on')
    if (!store || !latest || !older || !one || !toId) return null
    const files = {
      parse: fnWith('Failed to parse message content proto'),
      ofMedia: fnWith('snapdoc_media_missing_list_id'),
      ofNote: fnWith('zipped:e.zipped,type:'),
      reference: fnWith('localCacheKey:e.mediaReferenceKey'),
      load: fnWith('media_resolve_missing_source'),
    }
    // Without these the chats still work, with a line in place of a photo.
    const complete = Object.values(files).every(Boolean)
    return { store, latest, older, one, toId, files: complete ? files : null }
  }

  let web = null
  const state = () => web.store.getState()

  // --- turning its objects into plain ones ------------------------------------------

  /** An id is 16 bytes, usually with the text form next to it. */
  function text(id) {
    if (!id) return ''
    if (typeof id === 'string') return id
    if (id.str) return id.str
    const hex = Array.from(id.id ?? [], (b) => b.toString(16).padStart(2, '0')).join('')
    return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
  }

  function base64(bytes) {
    const all = Uint8Array.from(bytes ?? [])
    let out = ''
    for (let i = 0; i < all.length; i += 0x8000) {
      out += String.fromCharCode(...all.subarray(i, i + 0x8000))
    }
    return btoa(out)
  }

  const list = (values) => Array.from(values ?? [], text)

  function user(u) {
    const id = text(u.user_id)
    const avatar = u.bitmoji_avatar_id
    return {
      id,
      name: u.display || u.display_name || '',
      username: u.mutable_username || u.username || '',
      avatar: avatar
        ? `https://sdk.bitmoji.com/render/panel/${encodeURIComponent(u.bitmoji_selfie_id || '10226437')}-${encodeURIComponent(avatar)}-v1.webp?transparent=1`
        : '',
    }
  }

  function me() {
    const { userId, me } = state().auth
    return user({
      user_id: userId,
      display_name: me?.displayName,
      mutable_username: me?.mutableUsername,
      username: me?.username,
      bitmoji_avatar_id: me?.bitmojiAvatarId,
      bitmoji_selfie_id: me?.bitmojiSelfieId,
    })
  }

  async function users(ids) {
    const mine = text(state().auth.userId)
    const wanted = [...new Set(ids)].filter((id) => id && id !== mine)
    let found = []
    try {
      if (wanted.length) found = await state().user.ensureUsers(wanted.map((id) => web.toId(id)))
    } catch {
      // A name that is missing must not keep the messages away.
    }
    return [me(), ...found.filter(Boolean).map(user)]
  }

  /** A chat from the feed, from the conversation itself, or both. */
  function chat(id, entry, conversation) {
    const retention = conversation?.retentionPolicy
    const seconds = retention?.infiniteMode ? -1 : Number(retention?.readRetentionTimeSeconds)
    const members = conversation?.participants
      ? conversation.participants.map((p) => text(p.participantId))
      : list(entry?.participants)
    const type = entry?.conversationType ?? conversation?.conversationType
    return {
      id,
      group: type === undefined ? members.length > 2 : type !== 0,
      title: conversation?.title || entry?.conversationTitle || '',
      members,
      updated: Number(entry?.lastEventUpdateTimestamp ?? 0),
      retention: retention && Number.isFinite(seconds) ? seconds : null,
    }
  }

  /** The files of a message, the way the web client wants them for loading. */
  function files(content) {
    if (!web.files || !WITH_FILES.includes(content?.contentType)) return []
    try {
      const { parse, ofMedia, ofNote, reference } = web.files
      const body = parse(content)?.content
      const stored = Array.from(content.remoteMediaReferences ?? [], (r) =>
        Array.from(r.mediaReferences ?? [], (m) => reference(m)),
      )
      let found = []
      if (body?.$case === 'externalMedia') {
        found = body.externalMedia.snapdoc.flatMap((doc, i) =>
          ofMedia({ ...doc, mediaReferences: stored[i] ?? [] }),
        )
      } else if (body?.$case === 'note' && body.note.note?.$case === 'audio') {
        const { note } = body.note.note.audio
        found = [{ mediaMetadata: ofNote(note), mediaReference: stored[0]?.[0] }]
      }
      return found.filter((f) => f.mediaReference)
    } catch {
      return []
    }
  }

  function reactions(m) {
    return Array.from(m.metadata?.reactions ?? [], ({ userId, reaction }) => ({
      user: text(userId),
      type: Number(reaction?.reactionContent?.intentionType ?? 0),
      emoji: reaction?.reactionContent?.emoji || '',
    }))
  }

  function message(m) {
    const { descriptor, messageContent: content, metadata } = m
    const quoted = content?.quotedMessage?.content?.messageId
    return {
      id: String(descriptor.messageId),
      sender: text(m.senderId),
      kind: content?.contentType ?? 0,
      content: base64(content?.content),
      created: Number(metadata?.createdAt ?? 0),
      state: m.state ?? 0,
      seenBy: [...list(metadata?.seenBy), ...list(metadata?.openedBy)],
      saved: (metadata?.savedBy?.length ?? 0) > 0,
      replyTo: quoted === undefined || quoted === null ? '' : String(quoted),
      files: files(content).map(({ mediaMetadata: { type, dimensions } }) => ({
        type: String(type).toLowerCase(),
        width: dimensions?.width ?? 0,
        height: dimensions?.height ?? 0,
      })),
      reactions: reactions(m),
    }
  }

  // --- what the core can ask --------------------------------------------------------

  function client() {
    const { client } = state().messaging
    if (!client) throw new Error('Snapchat is still starting')
    return client
  }

  async function history(id, before) {
    const key = web.toId(id)
    const page = before
      ? await web.older(client(), key, BigInt(before))
      : await web.latest(client(), key)
    const out = chat(id, state().messaging.feed?.[id], page.conversation)
    const messages = Array.from(page.messages ?? [], message)
    return {
      chat: out,
      messages,
      more: !!page.hasMoreMessages,
      users: await users([...out.members, ...messages.map((m) => m.sender)]),
    }
  }

  /** Some actions quietly do nothing for a chat that the web client has not loaded. */
  async function loaded(id) {
    const key = web.toId(id)
    const { conversations, fetchConversation } = state().messaging
    if (!conversations?.[id]) await fetchConversation(key)
    return key
  }

  const one = (key, id) => web.one(client(), key, BigInt(id))

  /** Waits until a message is what it should be: the actions do not say whether they worked. */
  async function until(key, id, done, problem) {
    for (let i = 0; i < 6; i++) {
      if (done(await one(key, id))) return
      await sleep(500)
    }
    throw new Error(problem)
  }

  /** Text and drawings on a photo are a picture of their own. */
  async function flatten(photo, drawing) {
    const [below, above] = await Promise.all([photo, drawing].map((b) => createImageBitmap(b)))
    const canvas = new OffscreenCanvas(below.width, below.height)
    const pen = canvas.getContext('2d')
    pen.drawImage(below, 0, 0)
    pen.drawImage(above, 0, 0, below.width, below.height)
    return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
  }

  async function fetchLayer({ dataUrl }) {
    try {
      return await (await fetch(dataUrl)).blob()
    } finally {
      URL.revokeObjectURL(dataUrl)
    }
  }

  const calls = {
    messages: ({ chat, before }) => history(chat, before),
    async send({ chat, text, replyTo }) {
      const key = await loaded(chat)
      const quote = replyTo ? { messageId: BigInt(replyTo) } : undefined
      await state().messaging.sendTextMessage(key, text, quote)
    },
    async erase({ chat, id }) {
      const key = await loaded(chat)
      await state().messaging.updateMessage(key, BigInt(id), ERASE)
      const gone = (m) => !m || m.messageContent?.contentType === STATUS
      await until(key, id, gone, 'Snapchat did not delete the message')
    },
    async react({ chat, id, type, on }) {
      const key = await loaded(chat)
      const m = await one(key, id)
      if (!m) throw new Error('This message is no longer in Snapchat')
      const { reactToMessage, removeReaction } = state().messaging
      const reaction = { intentionType: BigInt(type) }
      await (on ? reactToMessage(m, reaction, FROM_MENU) : removeReaction(m, reaction))
      const mine = text(state().auth.userId)
      const has = (now) => !!now && reactions(now).some((r) => r.user === mine && r.type === type)
      await until(key, id, (now) => has(now) === on, 'Snapchat did not take the reaction')
    },
    /** One file of a message, or nothing when it is gone. Loading it tells the sender nothing. */
    async file({ chat, id, index }) {
      const m = await one(web.toId(chat), id)
      const found = m && files(m.messageContent)[index]
      if (!found) return null
      const layers = await Promise.all((await web.files.load(found, 'chat_media')).map(fetchLayer))
      let [blob] = layers
      if (layers.length > 1 && blob.type.startsWith('image/')) blob = await flatten(...layers)
      if (blob.size > MAX_FILE) throw new Error('This file is too large')
      const audio = found.mediaMetadata.type === 'Audio'
      return {
        type: audio ? blob.type.replace(/^video\//, 'audio/') : blob.type,
        data: base64(new Uint8Array(await blob.arrayBuffer())),
      }
    },
    async read({ chat, id }) {
      await state().messaging.displayedMessages(await loaded(chat), BigInt(id))
    },
    async typing({ chat }) {
      await state().messaging.sendTypingNotification(web.toId(chat))
    },
    async users({ ids }) {
      return { users: await users(ids) }
    },
    async friends() {
      const [, ...friends] = await users(list(state().user.mutuallyConfirmedFriendIds))
      return { users: friends }
    },
    async dm({ user }) {
      const pair = [web.toId(text(state().auth.userId)), web.toId(user)]
      const found = await state().messaging.getOneOnOneConversationId(pair)
      const match = [...found].find(([key]) => text(key) === user)
      const id = text(match?.[1]?.conversationId)
      if (!id) throw new Error('Snapchat did not open a chat with this person')
      return history(id)
    },
    refresh() {
      known.clear()
      status = ''
      changed()
    },
  }

  async function call(op, args) {
    if (!web || !Object.hasOwn(calls, op)) throw new Error('Snapchat is still starting')
    return (await calls[op](args ?? {})) ?? null
  }

  // --- watching -----------------------------------------------------------------------

  let status = ''
  function report(value, extra) {
    if (value === status) return
    status = value
    emit('state', { status: value, ...extra })
  }

  /**
   * Every chat in the feed, with what it looked like when it was passed on. A reaction may not touch
   * the feed, but it does make new messages of a chat that the web client has loaded.
   */
  const known = new Map()
  const waiting = new Set()
  let working = false

  const look = (entry) =>
    [
      entry.lastEventUpdateTimestamp,
      entry.conversationTitle,
      entry.participants?.length,
      entry.displayInfo?.viewed,
    ].join('|')

  async function passOn() {
    if (working) return
    working = true
    // The web client changes its store in small steps, so take them together.
    await sleep(200)
    while (waiting.size) {
      const { feed } = state().messaging
      const ids = [...waiting].filter((id) => feed?.[id])
      waiting.clear()
      if (ids.length > FEW) {
        const chats = ids.map((id) => chat(id, feed[id]))
        emit('chats', { chats, users: await users(chats.flatMap((c) => c.members)) })
        continue
      }
      for (const id of ids) {
        try {
          emit('chat', await history(id))
        } catch {
          // The next change tries again, and so does the core when it starts.
          known.delete(id)
        }
      }
    }
    working = false
  }

  function changed() {
    const { auth, messaging } = state()
    if (auth.authState === AUTH.signedOut || auth.authState === AUTH.moreChallenges) {
      report('signed_out')
      return
    }
    if (auth.authState !== AUTH.signedIn || !messaging.client || !text(auth.userId)) {
      report('connecting')
      return
    }
    report('ready', { user: me() })
    for (const [id, entry] of Object.entries(messaging.feed ?? {})) {
      const now = { look: look(entry), messages: messaging.conversations?.[id]?.messages }
      const before = known.get(id)
      if (before?.look === now.look && before.messages === now.messages) continue
      known.set(id, now)
      waiting.add(id)
    }
    if (waiting.size) void passOn()
  }

  async function start() {
    const until = Date.now() + FIND_MS
    while (!web) {
      web = find()
      if (web) break
      if (Date.now() > until) {
        report('error', { error: 'Snapchat for Web changed. Look for an update of Atrium.' })
        return
      }
      await sleep(100)
    }
    web.store.subscribe(changed)
    changed()
  }

  Object.defineProperty(globalThis, KEY, { value: { next, call } })
  void start()
  return true
})()
