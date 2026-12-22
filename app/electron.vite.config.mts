import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import type { Plugin } from 'vite'
import { i18n } from './i18n/plugin.mts'
import { buildCsp } from './src/shared/csp'

const alias = {
  '@shared': resolve(__dirname, 'src/shared'),
  '@': resolve(__dirname, 'src/renderer/src'),
}

/** Second line of defence: the strict CSP is also a header on atrium:// responses. */
function cspMeta(): Plugin {
  return {
    name: 'atrium-csp-meta',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace(
        '<!--csp-->',
        `<meta http-equiv="Content-Security-Policy" content="${buildCsp(false)}" />`,
      ),
  }
}

export default defineConfig({
  // No node_modules are packaged: what the main process needs at run time is bundled into it.
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['electron-updater'] })],
    resolve: { alias },
  },
  preload: { plugins: [externalizeDepsPlugin()], resolve: { alias } },
  renderer: {
    build: { minify: true },
    // Leaves the browser version (vite.browser.config.mts) out of the app.
    define: { 'import.meta.env.VITE_ATRIUM_WEB': 'false' },
    plugins: [i18n(), react(), cspMeta()],
    resolve: { alias },
  },
})
