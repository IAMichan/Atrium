/// <reference types="vite/client" />
import type { AtriumBridge } from '@shared/ipc'

declare global {
  interface ImportMetaEnv {
    /** Set by vite.browser.config.mts, for the browser version. */
    readonly VITE_ATRIUM_WEB?: boolean
  }

  interface Window {
    /** Absent when the renderer runs in a plain browser (npm run dev:web). */
    atrium?: AtriumBridge
  }
}
