/**
 * True in the browser version (npm run build:web), where the chats come from the person's own
 * computer. A constant of the build, so the desktop app does not carry any of it.
 */
export const isWebVersion = import.meta.env.VITE_ATRIUM_WEB === true
