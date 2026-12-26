import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { expect, it } from 'vitest'
import { hideWithTheLock, pageLocked } from './beside'

class Win extends EventEmitter {
  visible = true
  isVisible = (): boolean => this.visible
  hide = (): void => void (this.visible = false)
  showInactive = (): void => {
    this.visible = true
    this.emit('show')
  }
}
const open = (): Win => {
  const win = new Win()
  hideWithTheLock(win as unknown as BrowserWindow)
  return win
}

it('has documents out of sight for as long as Atrium is locked', () => {
  const [document, closed] = [open(), open()]
  // A new chat window that is not sure yet does not lock the rest.
  pageLocked(2, true, [1, 2])
  expect(document.visible).toBe(true)

  pageLocked(1, true, [1, 2])
  expect(document.visible).toBe(false)
  const later = open()
  expect(later.visible).toBe(false)
  document.showInactive() // whatever else brings it back
  expect(document.visible).toBe(false)
  closed.emit('closed')

  pageLocked(1, false, [1, 2])
  expect([document.visible, later.visible, closed.visible]).toEqual([true, true, false])
})
