import { describe, expect, it } from 'vitest'
import {
  RetryBudget,
  crashNeedsRecovery,
  failurePage,
  loadFailureNeedsRecovery,
} from './retryBudget'

describe('RetryBudget', () => {
  it('allows a few retries per window and then stops', () => {
    let t = 0
    const b = new RetryBudget(3, 60_000, () => t)
    expect([b.take(), b.take(), b.take(), b.take()]).toEqual([true, true, true, false])
    t = 59_999
    expect(b.take()).toBe(false)
    t = 60_001
    expect(b.take()).toBe(true)
  })
})

describe('recovery rules', () => {
  it('ignores aborted loads and sub frames', () => {
    expect(loadFailureNeedsRecovery(-3, true)).toBe(false)
    expect(loadFailureNeedsRecovery(-2, false)).toBe(false)
    expect(loadFailureNeedsRecovery(-6, true)).toBe(true)
  })
  it('recovers from crashes but not from a clean exit', () => {
    expect(crashNeedsRecovery('crashed')).toBe(true)
    expect(crashNeedsRecovery('oom')).toBe(true)
    expect(crashNeedsRecovery('clean-exit')).toBe(false)
  })
  it('builds a failure page that links back to the app', () => {
    const page = decodeURIComponent(failurePage('atrium://app/index.html?chat=a&b'))
    expect(page).toContain('href="atrium://app/index.html?chat=a&amp;b"')
    expect(page).toContain('Try again')
    expect(page).not.toContain('\u2014')
  })
})
