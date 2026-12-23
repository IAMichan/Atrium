import { useEffect, useState } from 'react'
import { Group, Row } from '@/features/settings-parts/kit'
import { CloudSettings } from '@/features/sync/Cloud'
import { cloudStatus, computers, setCloud, type Computer } from './account'
import { signOutOfBrowser } from './runtime'
import { chooseComputer, chosenComputer, loadSession } from './session'

/** The settings page "Account and sync" in the browser. The account itself is managed on a computer. */
export default function WebAccount() {
  const [session] = useState(loadSession)
  const [list, setList] = useState<Computer[]>([])
  const [busy, setBusy] = useState(false)
  const current = chosenComputer()
  useEffect(() => {
    if (session) computers(session).then(setList, () => undefined)
  }, [session])
  const mine = list.find((c) => c.id === current)
  const others = list.filter((c) => c.id !== current)
  return (
    <>
      <Group title="Account">
        <Row
          title={session?.name ?? 'Signed in'}
          hint="Passwords, recovery keys and signed-in devices are managed in the Atrium app on your computer."
        >
          <button
            className="btn"
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void signOutOfBrowser()
            }}
          >
            Sign out
          </button>
        </Row>
      </Group>
      <Group title="Computer">
        <Row
          title={mine?.name ?? 'Your computer'}
          hint={
            mine?.alwaysOn
              ? 'Your chats come from this always-on Atrium. You can connect networks to it from here.'
              : 'Your chats come from this computer. It has to be on, with Atrium running.'
          }
        >
          {others.length > 0 && (
            <button
              className="btn"
              type="button"
              onClick={() => {
                chooseComputer(null)
                location.reload()
              }}
            >
              Use another computer
            </button>
          )}
        </Row>
      </Group>
      {session && (
        <CloudSettings
          load={() => cloudStatus(session)}
          change={async (on) => {
            const was = on ? null : await cloudStatus(session)
            const now = await setCloud(session, on)
            if (was?.device_id && was.device_id === current) {
              chooseComputer(null) // the chats on the screen are gone
              location.reload()
            }
            return now
          }}
        />
      )}
    </>
  )
}
