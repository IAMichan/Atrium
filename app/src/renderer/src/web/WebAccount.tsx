import { useEffect, useState } from 'react'
import { Group, Row } from '@/features/settings-parts/kit'
import { computers, type Computer } from './account'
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
          title={list.find((c) => c.id === current)?.name ?? 'Your computer'}
          hint="Your chats come from this computer. It has to be on, with Atrium running."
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
    </>
  )
}
