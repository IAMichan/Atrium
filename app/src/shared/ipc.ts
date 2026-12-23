/** Contract between the main process, the preload bridge and the renderer. */

export interface CoreConnection {
  baseUrl: string
  token: string
  /** Opens media URLs only; the page puts this one in <img> and <video> addresses. */
  mediaToken?: string
  version: string
}

export type CoreStatus =
  | { state: 'starting' }
  | { state: 'ready'; connection: CoreConnection }
  | { state: 'restarting'; attempt: number; reason: string }
  | { state: 'failed'; message: string }

export interface CookieSource {
  type: 'cookie' | 'local_storage' | 'request_header' | 'request_body' | 'redirect_url' | 'special'
  name: string
  cookie_domain?: string
  request_url_regex?: string
}

export interface CookieField {
  id: string
  required: boolean
  sources: CookieSource[]
}

export interface LoginWindowParams {
  url: string
  userAgent?: string
  waitForUrlPattern?: string
  extractJs?: string
  fields: CookieField[]
}

export type LoginWindowResult =
  { ok: true; values: Record<string, string> } | { ok: false; cancelled: boolean; error?: string }

export interface NotifyPayload {
  title: string
  body: string
  chatId: string
}

/** Settings that belong to the computer instead of the window. */
export interface DesktopSettings {
  /** Keep running in the system tray when the window closes. */
  tray: boolean
  openAtLogin: boolean
  /** Electron accelerator that shows Atrium from anywhere; empty is off. */
  globalHotkey: string
  /** http, https or socks5 URL; empty follows the system. */
  proxy: string
  /** Check for updates by itself and download them in the background. */
  autoUpdate: boolean
  /** Also offer betas. Without it only stable versions, also to someone who runs a beta now. */
  betaUpdates: boolean
}

/** A conversation in T3 Code. */
export interface T3Thread {
  id: string
  environment: string
  title: string
  project: string
}

export type SecretName = 'ai' | 'giphy'

export interface AiChatParams {
  baseUrl: string
  model: string
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[]
}

export interface AiTranscribeParams {
  baseUrl: string
  model: string
  /** A media URL of the core. */
  mediaUrl: string
}

/** Something that was just said, to turn into text. */
export interface AiHearParams {
  baseUrl: string
  model: string
  audio: ArrayBuffer
  language: 'en' | 'nl'
}

export interface Gif {
  id: string
  title: string
  /** Small preview as a data URL. */
  preview: string
  width: number
  height: number
}

export interface BackupParams {
  password: string
  /** Photos, videos and files too. */
  media: boolean
}

export interface BackupResult {
  path: string
  bytes: number
}

/** Where updating stands. `auto` is the "Update automatically" switch. */
export type UpdateState = { auto: boolean } & (
  | { status: 'idle' | 'checking' | 'current' }
  | { status: 'downloading'; version: string; percent: number }
  | { status: 'ready' | 'installing'; version: string }
  /** This copy cannot replace itself: a person downloads the new one. */
  | {
      status: 'available'
      version: string
      reason: 'msi' | 'portable' | 'deb' | 'location' | 'development'
    }
  | { status: 'error'; message: string; version?: string }
)

export type ThemeMode = 'system' | 'light' | 'dark'

export interface AtriumBridge {
  platform: string
  getAppVersion(): Promise<string>
  getConnection(): Promise<CoreConnection>
  restartCore(): Promise<void>
  onCoreStatus(listener: (status: CoreStatus) => void): () => void
  openLoginWindow(params: LoginWindowParams): Promise<LoginWindowResult>
  setBadgeCount(count: number): void
  setTheme(mode: ThemeMode): void
  /** The language of the tray, the Mac menu and native dialogs. */
  setLanguage(language: 'en' | 'nl'): void
  notify(payload: NotifyPayload): void
  /** Scales the whole window; 1 is normal. */
  setZoom(factor: number): void
  /** Shows one conversation in its own window. */
  openChatWindow(key: string): void
  getDesktopSettings(): Promise<DesktopSettings>
  /** Applies the change and returns the settings as they are now. Rejects with a readable reason. */
  setDesktopSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>
  hasSecret(name: SecretName): Promise<boolean>
  /**
   * Stores a key encrypted by the operating system; an empty value removes it. An AI key is bound
   * to the origin of `address` and is refused for any other address.
   */
  setSecret(name: SecretName, value: string, address?: string): Promise<void>
  aiChat(params: AiChatParams): Promise<string>
  aiTranscribe(params: AiTranscribeParams): Promise<string>
  /** Turns something that was said into text. */
  aiHear(params: AiHearParams): Promise<string>
  /** Keeps this window awake for hands-free. False when another app has the key to talk. */
  setHandsfree(on: boolean): Promise<boolean>
  /** The key to talk was pressed, in any app. */
  onTalk(listener: () => void): () => void
  /** Trending GIFs for an empty query. */
  searchGifs(query: string): Promise<Gif[]>
  downloadGif(id: string): Promise<ArrayBuffer>
  /** Asks for a folder and saves core media there. Returns how many files were saved, or null when cancelled. */
  saveMedia(files: { url: string; name: string }[]): Promise<number | null>
  /** Shows a PDF from core media in a window of its own. */
  openPdf(file: { url: string; name: string }): Promise<void>
  /** Whether T3 Code is on this computer. */
  t3Installed(): Promise<boolean>
  /** The threads of T3 Code on this computer, last opened first. */
  t3Threads(): Promise<T3Thread[]>
  /** Puts a copy of core media where T3 Code can read it and gives the paths. */
  t3Files(files: { url: string; name: string }[]): Promise<string[]>
  /** Opens T3 Code with this text in the message box of a thread, or of a new one. Sends nothing. */
  t3Open(prompt: string, thread: T3Thread | null): Promise<void>
  /** Asks where to save an encrypted backup and makes it; null when cancelled. */
  makeBackup(params: BackupParams): Promise<BackupResult | null>
  /** Asks for a backup file, checks it and asks to confirm. True when it takes the place of everything. */
  restoreBackup(password: string): Promise<boolean>
  getUpdateState(): Promise<UpdateState>
  onUpdateState(listener: (state: UpdateState) => void): () => void
  /** Looks for a newer version now and downloads it when this copy can install it. */
  checkForUpdate(): Promise<void>
  /** Restarts into the downloaded version. */
  installUpdate(): Promise<void>
  /** Opens the download of the newer version in the browser. */
  openUpdateDownload(): Promise<void>
  onNotificationClick(listener: (chatId: string) => void): () => void
}

export const IPC = {
  getConnection: 'atrium:get-connection',
  getAppVersion: 'atrium:get-app-version',
  restartCore: 'atrium:restart-core',
  coreStatus: 'atrium:core-status',
  openLoginWindow: 'atrium:open-login-window',
  setBadgeCount: 'atrium:set-badge-count',
  setTheme: 'atrium:set-theme',
  setLanguage: 'atrium:set-language',
  notify: 'atrium:notify',
  notificationClick: 'atrium:notification-click',
  openChatWindow: 'atrium:open-chat-window',
  getDesktopSettings: 'atrium:get-desktop-settings',
  setDesktopSettings: 'atrium:set-desktop-settings',
  hasSecret: 'atrium:has-secret',
  setSecret: 'atrium:set-secret',
  aiChat: 'atrium:ai-chat',
  aiTranscribe: 'atrium:ai-transcribe',
  aiHear: 'atrium:ai-hear',
  setHandsfree: 'atrium:set-handsfree',
  talk: 'atrium:talk',
  searchGifs: 'atrium:search-gifs',
  downloadGif: 'atrium:download-gif',
  saveMedia: 'atrium:save-media',
  openPdf: 'atrium:open-pdf',
  t3Installed: 'atrium:t3-installed',
  t3Threads: 'atrium:t3-threads',
  t3Files: 'atrium:t3-files',
  t3Open: 'atrium:t3-open',
  makeBackup: 'atrium:make-backup',
  restoreBackup: 'atrium:restore-backup',
  getUpdateState: 'atrium:get-update-state',
  updateState: 'atrium:update-state',
  checkForUpdate: 'atrium:check-for-update',
  installUpdate: 'atrium:install-update',
  openUpdateDownload: 'atrium:open-update-download',
} as const
