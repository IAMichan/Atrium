import { posix, win32 } from 'node:path'

/** Why a copy cannot replace itself. */
export type ManualReason = 'msi' | 'portable' | 'deb' | 'location' | 'development'

export type Install =
  | { kind: 'nsis'; installOnQuit: boolean }
  | { kind: 'appimage'; installOnQuit: boolean }
  | { kind: 'mac'; installOnQuit: boolean; bundle: string }
  /** `file` is the release file a person downloads instead. */
  | { kind: 'manual'; reason: ManualReason; file: string }

export interface InstallFacts {
  platform: string
  arch: string
  packaged: boolean
  execPath: string
  env: Record<string, string | undefined>
  exists(path: string): boolean
  /** Whether files can really be created in this folder. */
  writable(folder: string): boolean
}

function downloadName(platform: string, arch: string): string {
  if (platform === 'darwin') return `Atrium-mac-${arch === 'arm64' ? 'arm64' : 'x64'}.dmg`
  if (platform === 'win32') return 'Atrium-win-x64.exe'
  return 'Atrium-linux-x64.AppImage'
}

export function detectInstall(facts: InstallFacts): Install {
  const { platform, arch, execPath, env } = facts
  const manual = (reason: ManualReason, file = downloadName(platform, arch)): Install => ({
    kind: 'manual',
    reason,
    file,
  })
  if (!facts.packaged) return manual('development')

  if (platform === 'win32') {
    if (env.PORTABLE_EXECUTABLE_FILE) return manual('portable', 'Atrium-win-x64-portable.exe')
    const folder = win32.dirname(execPath)
    // Only the .exe installer leaves an uninstaller next to the app. Never put an installer
    // copy beside an .msi install.
    if (!facts.exists(win32.join(folder, `Uninstall ${win32.basename(execPath)}`))) {
      return manual('msi', 'Atrium-win-x64.msi')
    }
    // An install for all users asks for permission, which must not pop up while quitting.
    return { kind: 'nsis', installOnQuit: facts.writable(folder) }
  }

  if (platform === 'darwin') {
    // <bundle>.app/Contents/MacOS/<name>
    const bundle = posix.dirname(posix.dirname(posix.dirname(execPath)))
    const movable =
      bundle.endsWith('.app') &&
      // Gatekeeper runs a fresh download from a read-only copy; a disk image is under /Volumes.
      !bundle.includes('/AppTranslocation/') &&
      !bundle.startsWith('/Volumes/') &&
      facts.writable(posix.dirname(bundle)) &&
      facts.writable(bundle)
    return movable ? { kind: 'mac', installOnQuit: true, bundle } : manual('location')
  }

  const image = env.APPIMAGE
  if (image) {
    return posix.isAbsolute(image) && facts.writable(posix.dirname(image))
      ? { kind: 'appimage', installOnQuit: true }
      : manual('location')
  }
  return manual('deb', 'Atrium-linux-x64.deb')
}
