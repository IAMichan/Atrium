import { keepStorageWithTheTab } from './session'

// Imported first by main.tsx, before anything reads the stored settings.
if (import.meta.env.VITE_ATRIUM_WEB === true) keepStorageWithTheTab()
