import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { i18n } from './i18n/plugin.mts'

/**
 * Atrium in the browser: the renderer, started by src/web instead of by the desktop app. The
 * sync server serves the result (ATRIUM_SYNC_WEB) with its own content security policy. It only
 * serves "/", "/sw.js" and "/assets/*", so nothing else may come out of this.
 */
export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  publicDir: resolve(__dirname, 'src/renderer/web-public'),
  plugins: [
    i18n(),
    react(),
    {
      name: 'atrium-web-head',
      transformIndexHtml: {
        order: 'pre',
        handler: (html) =>
          html.replace(
            '<!--csp-->',
            '<meta name="robots" content="noindex" />\n    <link rel="icon" type="image/svg+xml" href="/src/components/atrium.svg" />',
          ),
      },
    },
  ],
  define: { 'import.meta.env.VITE_ATRIUM_WEB': 'true' },
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@': resolve(__dirname, 'src/renderer/src'),
    },
  },
  build: { outDir: resolve(__dirname, 'out-web'), emptyOutDir: true, target: 'es2022' },
})
