import { describe, expect, it } from 'vitest'
import { ApiError } from '@/api/client'
import { readProblem } from './readProblem'

describe('readProblem', () => {
  it('says that the other Atrium is older when it does not know the setting', () => {
    expect(readProblem(new ApiError(403, 'only_on_computer', 'No'))).toContain('older version')
    expect(readProblem(new ApiError(404, 'not_found', 'No'))).toContain('older version')
  })

  it('does not blame the version when something else went wrong', () => {
    expect(readProblem(new ApiError(503, 'offline', 'No'))).toBe('Could not read this setting.')
    expect(readProblem(new TypeError('fetch'))).toBe('Could not read this setting.')
  })
})
