import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@': resolve(__dirname, 'src/renderer/src'),
    },
  },
  // A fixed zone keeps date formatting the same on every machine and in CI.
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'i18n/**/*.test.ts'],
    env: { TZ: 'Europe/Amsterdam' },
    // The first import of a test can take seconds on a busy computer: Vite still has to read the files.
    testTimeout: 20_000,
  },
})
