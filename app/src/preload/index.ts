import { contextBridge, ipcRenderer, webFrame, type IpcRendererEvent } from 'electron'
import {
  IPC,
  type AtriumBridge,
  type CoreStatus,
  type LoginWindowParams,
  type NotifyPayload,
  type ThemeMode,
  type UpdateState,
} from '../shared/ipc'

function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, value: T): void => listener(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const bridge: AtriumBridge = {
  platform: process.platform,
  getAppVersion: () => ipcRenderer.invoke(IPC.getAppVersion),
  getConnection: () => ipcRenderer.invoke(IPC.getConnection),
  restartCore: () => ipcRenderer.invoke(IPC.restartCore),
  onCoreStatus: (listener) => subscribe<CoreStatus>(IPC.coreStatus, listener),
  openLoginWindow: (params: LoginWindowParams) => ipcRenderer.invoke(IPC.openLoginWindow, params),
  setBadgeCount: (count: number) => ipcRenderer.send(IPC.setBadgeCount, count),
  setTheme: (mode: ThemeMode) => ipcRenderer.send(IPC.setTheme, mode),
  setLanguage: (language: 'en' | 'nl') => ipcRenderer.send(IPC.setLanguage, language),
  notify: (payload: NotifyPayload) => ipcRenderer.send(IPC.notify, payload),
  onNotificationClick: (listener) => subscribe<string>(IPC.notificationClick, listener),
  setZoom: (factor) => webFrame.setZoomFactor(factor),
  openChatWindow: (key) => ipcRenderer.send(IPC.openChatWindow, key),
  getDesktopSettings: () => ipcRenderer.invoke(IPC.getDesktopSettings),
  setDesktopSettings: (patch) => ipcRenderer.invoke(IPC.setDesktopSettings, patch),
  hasSecret: (name) => ipcRenderer.invoke(IPC.hasSecret, name),
  setSecret: (name, value, address) => ipcRenderer.invoke(IPC.setSecret, name, value, address),
  aiChat: (params) => ipcRenderer.invoke(IPC.aiChat, params),
  aiTranscribe: (params) => ipcRenderer.invoke(IPC.aiTranscribe, params),
  aiHear: (params) => ipcRenderer.invoke(IPC.aiHear, params),
  setHandsfree: (on) => ipcRenderer.invoke(IPC.setHandsfree, on),
  onTalk: (listener) => subscribe<void>(IPC.talk, listener),
  searchGifs: (query) => ipcRenderer.invoke(IPC.searchGifs, query),
  downloadGif: (id) => ipcRenderer.invoke(IPC.downloadGif, id),
  saveMedia: (files) => ipcRenderer.invoke(IPC.saveMedia, files),
  openPdf: (file) => ipcRenderer.invoke(IPC.openPdf, file),
  t3Installed: () => ipcRenderer.invoke(IPC.t3Installed),
  t3Threads: () => ipcRenderer.invoke(IPC.t3Threads),
  t3Files: (files) => ipcRenderer.invoke(IPC.t3Files, files),
  t3Open: (prompt, thread) => ipcRenderer.invoke(IPC.t3Open, prompt, thread),
  makeBackup: (params) => ipcRenderer.invoke(IPC.makeBackup, params),
  restoreBackup: (password) => ipcRenderer.invoke(IPC.restoreBackup, password),
  getUpdateState: () => ipcRenderer.invoke(IPC.getUpdateState),
  onUpdateState: (listener) => subscribe<UpdateState>(IPC.updateState, listener),
  checkForUpdate: () => ipcRenderer.invoke(IPC.checkForUpdate),
  installUpdate: () => ipcRenderer.invoke(IPC.installUpdate),
  openUpdateDownload: () => ipcRenderer.invoke(IPC.openUpdateDownload),
}

contextBridge.exposeInMainWorld('atrium', bridge)
