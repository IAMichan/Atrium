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

export interface Gif {
  id: string
  title: string
  /** Small preview as a data URL. */
  preview: string
  width: number
  height: number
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
  /** Trending GIFs for an empty query. */
  searchGifs(query: string): Promise<Gif[]>
  downloadGif(id: string): Promise<ArrayBuffer>
  /** Asks for a folder and saves core media there. Returns how many files were saved, or null when cancelled. */
  saveMedia(files: { url: string; name: string }[]): Promise<number | null>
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
  notify: 'atrium:notify',
  notificationClick: 'atrium:notification-click',
  openChatWindow: 'atrium:open-chat-window',
  getDesktopSettings: 'atrium:get-desktop-settings',
  setDesktopSettings: 'atrium:set-desktop-settings',
  hasSecret: 'atrium:has-secret',
  setSecret: 'atrium:set-secret',
  aiChat: 'atrium:ai-chat',
  aiTranscribe: 'atrium:ai-transcribe',
  searchGifs: 'atrium:search-gifs',
  downloadGif: 'atrium:download-gif',
  saveMedia: 'atrium:save-media',
  getUpdateState: 'atrium:get-update-state',
  updateState: 'atrium:update-state',
  checkForUpdate: 'atrium:check-for-update',
  installUpdate: 'atrium:install-update',
  openUpdateDownload: 'atrium:open-update-download',
} as const
