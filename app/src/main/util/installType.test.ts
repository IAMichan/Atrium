import { describe, expect, it } from 'vitest'
import { detectInstall, type InstallFacts } from './installType'

const facts = (over: Partial<InstallFacts>): InstallFacts => ({
  platform: 'win32',
  arch: 'x64',
  packaged: true,
  execPath: 'C:\\Apps\\Atrium\\Atrium.exe',
  env: {},
  exists: () => false,
  writable: () => true,
  ...over,
})
const nsis = (path: string): boolean => path === 'C:\\Apps\\Atrium\\Uninstall Atrium.exe'
const mac = (execPath: string, writable = true): InstallFacts =>
  facts({ platform: 'darwin', arch: 'arm64', execPath, writable: () => writable })

describe('detectInstall', () => {
  it('tells the three Windows kinds apart', () => {
    expect(detectInstall(facts({ exists: nsis }))).toEqual({ kind: 'nsis', installOnQuit: true })
    expect(detectInstall(facts({}))).toEqual({
      kind: 'manual',
      reason: 'msi',
      file: 'Atrium-win-x64.msi',
    })
    expect(
      detectInstall(facts({ exists: nsis, env: { PORTABLE_EXECUTABLE_FILE: 'D:\\a.exe' } })),
    ).toMatchObject({ reason: 'portable', file: 'Atrium-win-x64-portable.exe' })
  })

  it('does not ask for permission while quitting', () => {
    expect(detectInstall(facts({ exists: nsis, writable: () => false }))).toEqual({
      kind: 'nsis',
      installOnQuit: false,
    })
  })

  it('swaps a Mac app only where it can', () => {
    expect(detectInstall(mac('/Applications/Atrium.app/Contents/MacOS/Atrium'))).toEqual({
      kind: 'mac',
      installOnQuit: true,
      bundle: '/Applications/Atrium.app',
    })
    const manual = { kind: 'manual', reason: 'location', file: 'Atrium-mac-arm64.dmg' }
    expect(detectInstall(mac('/Volumes/Atrium/Atrium.app/Contents/MacOS/Atrium'))).toEqual(manual)
    expect(
      detectInstall(
        mac('/private/var/folders/x/AppTranslocation/1/d/Atrium.app/Contents/MacOS/Atrium'),
      ),
    ).toEqual(manual)
    expect(detectInstall(mac('/Applications/Atrium.app/Contents/MacOS/Atrium', false))).toEqual(
      manual,
    )
  })

  it('updates an AppImage and leaves a .deb to the system', () => {
    const linux = (env: Record<string, string>, writable = true): InstallFacts =>
      facts({
        platform: 'linux',
        execPath: '/opt/Atrium/atrium-app',
        env,
        writable: () => writable,
      })
    const env = { APPIMAGE: '/home/a/Atrium-linux-x64.AppImage' }
    expect(detectInstall(linux(env))).toEqual({ kind: 'appimage', installOnQuit: true })
    expect(detectInstall(linux(env, false))).toMatchObject({ reason: 'location' })
    expect(detectInstall(linux({}))).toEqual({
      kind: 'manual',
      reason: 'deb',
      file: 'Atrium-linux-x64.deb',
    })
  })

  it('leaves a development build alone', () => {
    expect(detectInstall(facts({ packaged: false, exists: nsis }))).toMatchObject({
      reason: 'development',
    })
  })
})
