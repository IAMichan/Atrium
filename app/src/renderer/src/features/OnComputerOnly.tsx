import { Laptop } from 'lucide-react'
import { useStore } from '@/store'

/** In the browser, instead of the pages that connect a network. */
export function OnComputerOnly() {
  return (
    <main className="stage">
      <Laptop size={40} aria-hidden="true" />
      <h1>Add accounts on your computer</h1>
      <p>
        The connection with a network lives on your computer. Add it in the Atrium app there, and
        its chats show up here as well.
      </p>
      <button className="btn" type="button" onClick={() => useStore.getState().setView('inbox')}>
        Back to your chats
      </button>
    </main>
  )
}
